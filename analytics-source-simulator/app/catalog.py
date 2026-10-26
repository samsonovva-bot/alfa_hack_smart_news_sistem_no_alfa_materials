"""Каталог на время жизни процесса. Файлы открываются относительно дескриптора корня.

O_NOFOLLOW на каждом компоненте исключает выход через симлинки, в том числе
подменённые после сканирования. JSON никогда не задаёт путь выдаваемого файла.
"""

import hashlib
import json
import logging
import os
import stat
from dataclasses import dataclass
from datetime import date
from pathlib import Path, PurePosixPath
from typing import BinaryIO

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .config import Settings

logger = logging.getLogger(__name__)


class Metadata(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, min_length=1)
    published_at: date | None = None
    category: str | None = Field(default=None, min_length=1)
    description: str | None = None


class Report(BaseModel):
    id: str
    title: str
    filename: str
    published_at: date | None
    category: str | None
    description: str | None
    size_bytes: int
    sha256: str
    view_url: str
    download_url: str


class ReportPage(BaseModel):
    items: list[Report]
    total: int
    limit: int
    offset: int


class DocumentUnavailable(Exception):
    pass


def fingerprint(info: os.stat_result) -> tuple[int, ...]:
    return (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns)


@dataclass(frozen=True)
class Entry:
    report: Report
    relative_path: str
    fingerprint: tuple[int, ...]


class Catalog:
    def __init__(self, settings: Settings):
        self.root_fd: int | None = None
        self.entries: dict[str, Entry] = {}
        self.skipped = 0
        self.root = settings.pdf_source_dir.resolve()
        try:
            self.root_fd = os.open(self.root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
            metadata = self._metadata(settings.metadata_file)
            self._scan(self.root_fd, "", metadata)
            unknown = set(metadata) - {entry.relative_path for entry in self.entries.values()}
            for key in sorted(unknown):
                logger.warning("METADATA_FILE: нет PDF для ключа %r", key)
            self.ordered = sorted(
                self.entries.values(),
                key=lambda entry: (
                    entry.report.title.casefold(), entry.relative_path.casefold(), entry.report.id
                ),
            )
        except OSError as exc:
            self.close()
            raise RuntimeError(
                f"PDF_SOURCE_DIR: невозможно прочитать папку {self.root}: {exc.strerror or str(exc)}. "
                "Проверьте путь и права доступа в .env или переменной окружения."
            ) from exc
        except Exception:
            self.close()
            raise

    @staticmethod
    def _metadata(path: Path) -> dict[str, Metadata]:
        if not path.exists():
            return {}
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            if not isinstance(raw, dict):
                raise ValueError("ожидается JSON-объект с относительными путями в ключах")
            result = {}
            for key, value in raw.items():
                parts = PurePosixPath(key)
                if parts.is_absolute() or ".." in parts.parts or str(parts) != key:
                    raise ValueError(f"недопустимый относительный путь: {key!r}")
                result[key] = Metadata.model_validate(value)
            return result
        except (OSError, ValueError, ValidationError) as exc:
            raise RuntimeError(f"METADATA_FILE: ошибка в {path}: {exc}") from exc

    def _scan(self, directory_fd: int, prefix: str, metadata: dict[str, Metadata]) -> None:
        with os.scandir(directory_fd) as iterator:
            names = sorted(entry.name for entry in iterator)
        for name in names:
            relative = f"{prefix}/{name}" if prefix else name
            try:
                info = os.stat(name, dir_fd=directory_fd, follow_symlinks=False)
                if stat.S_ISLNK(info.st_mode):
                    self.skipped += 1
                    logger.warning("Пропущена символическая ссылка: %s", relative)
                elif stat.S_ISDIR(info.st_mode):
                    child_fd = os.open(
                        name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=directory_fd
                    )
                    try:
                        self._scan(child_fd, relative, metadata)
                    finally:
                        os.close(child_fd)
                elif stat.S_ISREG(info.st_mode) and Path(name).suffix.casefold() == ".pdf":
                    with self._open(relative) as source:
                        before = os.fstat(source.fileno())
                        if source.read(5) != b"%PDF-":
                            self.skipped += 1
                            logger.warning("Пропущен файл без заголовка PDF: %s", relative)
                            continue
                        source.seek(0)
                        digest = hashlib.file_digest(source, "sha256").hexdigest()
                        if fingerprint(before) != fingerprint(os.fstat(source.fileno())):
                            raise OSError(f"Файл изменился при сканировании: {relative}")
                    document_id = hashlib.sha256(relative.encode("utf-8")).hexdigest()
                    extra = metadata.get(relative, Metadata())
                    report = Report(
                        id=document_id, title=extra.title or Path(name).stem, filename=name,
                        published_at=extra.published_at, category=extra.category,
                        description=extra.description, size_bytes=before.st_size, sha256=digest,
                        view_url=f"/api/v1/reports/{document_id}/view",
                        download_url=f"/api/v1/reports/{document_id}/download",
                    )
                    self.entries[document_id] = Entry(report, relative, fingerprint(before))
            except FileNotFoundError as exc:
                raise OSError(f"Каталог изменился при сканировании: {relative}") from exc

    def _open(self, relative: str) -> BinaryIO:
        """Открыть только обычный файл под корнем, без следования симлинкам."""
        if self.root_fd is None:
            raise OSError("Каталог закрыт")
        parts = PurePosixPath(relative).parts
        if not parts or ".." in parts or PurePosixPath(relative).is_absolute():
            raise OSError("Недопустимый путь")
        directory_fd = os.dup(self.root_fd)
        try:
            for part in parts[:-1]:
                next_fd = os.open(
                    part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=directory_fd
                )
                os.close(directory_fd)
                directory_fd = next_fd
            file_fd = os.open(
                parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory_fd
            )
            try:
                if not stat.S_ISREG(os.fstat(file_fd).st_mode):
                    raise OSError("Не обычный файл")
                return os.fdopen(file_fd, "rb")
            except Exception:
                os.close(file_fd)
                raise
        finally:
            os.close(directory_fd)

    def get(self, document_id: str) -> Entry:
        entry = self.entries.get(document_id)
        if entry is None:
            raise DocumentUnavailable
        return entry

    def open_entry(self, entry: Entry) -> BinaryIO:
        try:
            source = self._open(entry.relative_path)
            if fingerprint(os.fstat(source.fileno())) != entry.fingerprint:
                source.close()
                raise DocumentUnavailable
            return source
        except OSError as exc:
            raise DocumentUnavailable from exc

    def close(self) -> None:
        if self.root_fd is not None:
            os.close(self.root_fd)
            self.root_fd = None

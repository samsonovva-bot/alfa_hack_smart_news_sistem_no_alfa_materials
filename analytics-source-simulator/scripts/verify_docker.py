"""Полная проверка Docker Compose. Запуск из проекта: python -m scripts.verify_docker.

Собирает/запускает сервис, проверяет HTTP и монтирования, затем пересоздаёт
контейнер. Исходники и JSON не меняет. После успеха оставляет сервис запущенным.
Нужны Docker Engine и Compose v2 с поддержкой up --wait.
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

from app.config import PROJECT_DIR, Settings
from scripts.download_reports import fetch_catalog
from scripts.verify_http import verify

SERVICE = "analytics-source"


def command(*args: str, capture: bool = True) -> str:
    result = subprocess.run(
        args, cwd=PROJECT_DIR, check=True, text=True,
        stdout=subprocess.PIPE if capture else None,
    )
    return result.stdout.strip() if capture else ""


def compose(*args: str, capture: bool = True) -> str:
    return command("docker", "compose", *args, capture=capture)


def checksum(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def inspect_service() -> dict:
    container_id = compose("ps", "-q", SERVICE)
    if not container_id:
        raise RuntimeError("Контейнер сервиса не найден")
    return json.loads(command("docker", "inspect", container_id))[0]


def main() -> int:
    if not shutil.which("docker"):
        print("Docker недоступен: установите и запустите Docker с Compose v2. Контейнер не проверен.", file=sys.stderr)
        return 1
    # Тот же .env, что у приложения. Compose сам читает .env из папки проекта.
    Settings.from_env()
    host_value = os.environ.get("PDF_HOST_DIR", "")
    host = Path(host_value)
    if not host_value or not host.is_absolute() or not host.is_dir():
        print("PDF_HOST_DIR должен быть абсолютным путём существующей папки в .env.", file=sys.stderr)
        return 1
    host = host.resolve()
    metadata = PROJECT_DIR / "data/metadata.json"
    metadata_before = checksum(metadata)
    before_snapshot = PROJECT_DIR / "tmp/docker-before.json"
    try:
        compose("version", capture=False)
        configuration = json.loads(compose("config", "--format", "json"))
        service = configuration["services"][SERVICE]
        mounts = {mount["target"]: mount for mount in service["volumes"]}
        if not mounts["/data/pdfs"]["read_only"]:
            raise RuntimeError("PDF bind mount должен быть read_only")
        if Path(mounts["/data/pdfs"]["source"]).resolve() != host:
            raise RuntimeError("PDF_HOST_DIR не совпадает с источником bind mount")
        if Path(mounts["/data/metadata"]["source"]).resolve() != metadata.parent:
            raise RuntimeError("Существующие метаданные не подключены к контейнеру")
        port = service["ports"][0]["published"]
        base_url = f"http://localhost:{port}"
        # verify_http должен сравнивать с теми же исходниками, что смонтированы.
        os.environ["PDF_SOURCE_DIR"] = str(host)
        os.environ["METADATA_FILE"] = str(metadata)
        compose("up", "--build", "-d", "--wait", "--wait-timeout", "180", SERVICE, capture=False)
        first = inspect_service()
        if first["State"]["Health"]["Status"] != "healthy":
            raise RuntimeError("Контейнер не healthy")
        runtime_mounts = {mount["Destination"]: mount for mount in first["Mounts"]}
        if runtime_mounts["/data/pdfs"]["Type"] != "bind" or runtime_mounts["/data/pdfs"]["RW"]:
            raise RuntimeError("Docker не применил PDF bind mount только для чтения")
        uid = compose("exec", "-T", SERVICE, "python", "-c", "import os; print(os.getuid())")
        if uid == "0":
            raise RuntimeError("Сервер запущен от root")
        metadata_inside = compose(
            "exec", "-T", SERVICE, "python", "-c",
            "from pathlib import Path; import hashlib; print(hashlib.sha256(Path('/data/metadata/metadata.json').read_bytes()).hexdigest())",
        )
        if metadata_inside != metadata_before:
            raise RuntimeError("Метаданные контейнера отличаются от существующего JSON")
        verify(base_url, snapshot=before_snapshot, compare=None)
        expected_catalog = fetch_catalog(base_url)
        expected_entries = json.loads(metadata.read_text(encoding="utf-8"))
        for report in expected_catalog:
            # ID зависит от относительного пути: восстановить его без обращения к API файлов.
            for relative, extra in expected_entries.items():
                if hashlib.sha256(relative.encode("utf-8")).hexdigest() == report["id"]:
                    for field, value in extra.items():
                        if field == "title" and value is None:
                            continue
                        if report[field] != value:
                            raise RuntimeError(f"Переопределение {field} не применилось")
        if expected_catalog:
            # Без создания/записи: open(O_WRONLY) существующего PDF без O_TRUNC.
            # Даже root должен получить EROFS; байты и размер файла не меняются.
            first_id = expected_catalog[0]["id"]
            relative = next(
                path.relative_to(host).as_posix() for path in host.rglob("*")
                if path.is_file() and hashlib.sha256(path.relative_to(host).as_posix().encode("utf-8")).hexdigest() == first_id
            )
            probe = (
                "import errno, os, sys\n"
                "try:\n"
                "    fd = os.open('/data/pdfs/' + sys.argv[1], os.O_WRONLY)\n"
                "except OSError as exc:\n"
                "    if exc.errno != errno.EROFS: raise\n"
                "    print('OK: EROFS, PDF mount read-only')\n"
                "else:\n"
                "    os.close(fd)\n"
                "    raise SystemExit('PDF mount разрешает запись')\n"
            )
            compose("exec", "-T", "--user", "0", SERVICE, "python", "-c", probe, relative, capture=False)
        compose("up", "-d", "--no-build", "--force-recreate", "--wait", "--wait-timeout", "180", SERVICE, capture=False)
        second = inspect_service()
        if second["Id"] == first["Id"] or second["State"]["Health"]["Status"] != "healthy":
            raise RuntimeError("Контейнер не пересоздан или не healthy")
        verify(base_url, snapshot=None, compare=before_snapshot)
        if checksum(metadata) != metadata_before:
            raise RuntimeError("Метаданные на компьютере изменились")
        recreated_metadata = compose(
            "exec", "-T", SERVICE, "python", "-c",
            "from pathlib import Path; import hashlib; print(hashlib.sha256(Path('/data/metadata/metadata.json').read_bytes()).hexdigest())",
        )
        if recreated_metadata != metadata_before:
            raise RuntimeError("Метаданные не сохранились при пересоздании")
        print(f"OK Docker: healthy, UID={uid}, PDF read-only, SHA-256, ID и метаданные сохранены. {base_url}")
        return 0
    except (OSError, ValueError, KeyError, RuntimeError, AssertionError, subprocess.CalledProcessError) as exc:
        print(f"Проверка Docker не пройдена: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

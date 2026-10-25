#!/usr/bin/env python3
"""Получить все страницы каталога и скачать PDF с проверкой размера и SHA-256.

Только стандартная библиотека Python. Файлы: output/<id>/<исходное имя>.
"""
import argparse
import hashlib
import json
import os
import sys
from pathlib import Path
from urllib.parse import urlencode, urljoin, urlsplit
from urllib.request import urlopen


def fetch_catalog(base_url: str, page_size: int = 20) -> list[dict]:
    reports = []
    seen = set()
    offset = 0
    while True:
        query = urlencode({"limit": page_size, "offset": offset})
        with urlopen(f"{base_url}/api/v1/reports?{query}", timeout=30) as response:
            page = json.load(response)
        for report in page["items"]:
            if report["id"] in seen:
                raise RuntimeError("Каталог изменился при пагинации; повторите запуск.")
            seen.add(report["id"])
            reports.append(report)
        offset += len(page["items"])
        if offset >= page["total"]:
            return reports
        if not page["items"]:
            raise RuntimeError("API вернул пустую страницу до конца каталога.")


def download_all(base_url: str, output: Path, page_size: int) -> list[dict]:
    reports = fetch_catalog(base_url, page_size)
    output.mkdir(parents=True, exist_ok=True)
    for report in reports:
        filename = report["filename"]
        document_id = report["id"]
        if Path(filename).name != filename or filename in (".", "..") or "\\" in filename:
            raise RuntimeError(f"Небезопасное имя файла: {filename!r}")
        if len(document_id) != 64 or any(char not in "0123456789abcdef" for char in document_id):
            raise RuntimeError("Небезопасный ID документа")
        url = urljoin(base_url + "/", report["download_url"])
        if urlsplit(url).netloc != urlsplit(base_url).netloc or urlsplit(url).scheme != urlsplit(base_url).scheme:
            raise RuntimeError("Ссылка скачивания ведёт на другой сервер")
        destination = output / document_id / filename
        destination.parent.mkdir(parents=True, exist_ok=True)
        temporary = destination.with_name(destination.name + ".part")
        digest = hashlib.sha256()
        length = 0
        try:
            with urlopen(url, timeout=60) as response, temporary.open("wb") as target:
                if response.headers.get_content_type() != "application/pdf":
                    raise RuntimeError("Сервер вернул не PDF")
                while block := response.read(128 * 1024):
                    target.write(block)
                    digest.update(block)
                    length += len(block)
            if length != report["size_bytes"] or digest.hexdigest() != report["sha256"]:
                raise RuntimeError(f"Размер или SHA-256 не совпадает: {filename}")
            os.replace(temporary, destination)
        finally:
            temporary.unlink(missing_ok=True)
        print(f"OK {filename} ({length} байт)")
    (output / "catalog.json").write_text(json.dumps(reports, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Скачано документов: {len(reports)}; папка: {output.resolve()}")
    return reports


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--output", type=Path, default=Path("downloads"))
    parser.add_argument("--page-size", type=int, choices=range(1, 101), default=20, metavar="1..100")
    args = parser.parse_args()
    try:
        download_all(args.base_url.rstrip("/"), args.output, args.page_size)
    except (OSError, ValueError, RuntimeError, KeyError) as exc:
        print(f"Ошибка: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

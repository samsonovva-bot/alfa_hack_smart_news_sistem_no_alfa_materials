"""Интеграционная проверка запущенного сервера и реальной папки PDF.

Запуск из корня проекта: python -m scripts.verify_http --snapshot tmp/before.json
После перезапуска: python -m scripts.verify_http --compare tmp/before.json
"""
import argparse
import hashlib
import json
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import urlopen

from app.config import Settings
from scripts.download_reports import fetch_catalog


def verify(base: str, snapshot: Path | None, compare: Path | None):
    reports = fetch_catalog(base, page_size=2)
    root = Settings.from_env().pdf_source_dir.resolve()
    sources = {}
    for path in root.rglob("*"):
        if path.is_file() and not path.is_symlink() and path.suffix.casefold() == ".pdf":
            with path.open("rb") as stream:
                digest = hashlib.file_digest(stream, "sha256").hexdigest()
            sources[hashlib.sha256(path.relative_to(root).as_posix().encode()).hexdigest()] = {
                "filename": path.name, "sha256": digest, "size_bytes": path.stat().st_size,
            }
    assert {report["id"] for report in reports} == set(sources), "Каталог не соответствует папке"
    for report in reports:
        expected = sources[report["id"]]
        assert all(report[key] == expected[key] for key in expected)
        for route, disposition in [("view", "inline"), ("download", "attachment")]:
            with urlopen(base + report[f"{route}_url"], timeout=60) as response:
                assert response.status == 200
                assert response.headers.get_content_type() == "application/pdf"
                assert response.headers["Content-Disposition"].startswith(disposition + ";")
                assert "filename*=UTF-8''" + quote(report["filename"], safe="") in response.headers["Content-Disposition"]
                digest = hashlib.sha256()
                size = 0
                while block := response.read(128 * 1024):
                    digest.update(block)
                    size += len(block)
                assert size == report["size_bytes"]
                assert digest.hexdigest() == report["sha256"]
        with urlopen(base + f"/api/v1/reports/{report['id']}") as response:
            assert json.load(response) == report
        print(f"OK view/download, SHA-256, headers: {report['filename']}")
    with urlopen(base + "/api/v1/reports?" + urlencode({"q": "БОНД"})) as response:
        assert json.load(response)["total"] == sum("бонд" in item["filename"].casefold() or "бонд" in item["title"].casefold() for item in reports)
    with urlopen(base + "/api/v1/reports?" + urlencode({"category": "__unknown_category__"})) as response:
        assert json.load(response)["total"] == 0
    for endpoint, expected_status in [
        ("/api/v1/reports/unknown", 404), ("/api/v1/reports/unknown/download", 404),
        ("/api/v1/reports?limit=0", 422), ("/api/v1/reports?offset=-1", 422),
        ("/api/v1/reports?limit=abc", 422),
        ("/api/v1/reports/..%2F..%2Fetc%2Fpasswd/download", 404),
        ("/assets/..%2F..%2F.env", 404), ("/data/metadata.json", 404),
    ]:
        try:
            urlopen(base + endpoint)
            raise AssertionError(f"Ожидалась ошибка {expected_status}: {endpoint}")
        except HTTPError as exc:
            assert exc.code == expected_status
            assert "error" in json.load(exc)
    for endpoint in ["/", "/health", "/docs", "/openapi.json", "/docs-assets/swagger-ui-bundle.js"]:
        with urlopen(base + endpoint) as response:
            assert response.status == 200
    if compare:
        assert json.loads(compare.read_text(encoding="utf-8")) == reports, "ID или каталог изменились после перезапуска"
        print("OK каталог и ID полностью совпали после перезапуска")
    if snapshot:
        snapshot.parent.mkdir(parents=True, exist_ok=True)
        snapshot.write_text(json.dumps(reports, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"OK HTTP-проверка: {len(reports)} PDF, {sum(item['size_bytes'] for item in reports)} байт; пагинация по 2 документа")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--snapshot", type=Path)
    parser.add_argument("--compare", type=Path)
    args = parser.parse_args()
    verify(args.base_url.rstrip("/"), args.snapshot, args.compare)

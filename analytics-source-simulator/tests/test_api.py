import hashlib
import json
import os
import shutil
from pathlib import Path
from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient

from app.config import PROJECT_DIR, Settings
from app.main import create_app

# Только технические PDF-фикстуры во временных каталогах; не исследования.
PDF = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"


@pytest.fixture
def source(tmp_path):
    folder = tmp_path / "Папка с PDF"
    folder.mkdir()
    (folder / "Обзор экономики.pdf").write_bytes(PDF)
    (folder / "Gold.PDF").write_bytes(PDF + b"\n")
    nested = folder / "Вложенная папка"
    nested.mkdir()
    (nested / "Gold.PDF").write_bytes(PDF + b"\n\n")
    (folder / "notes.txt").write_text("не PDF")
    (folder / "fake.pdf").write_text("не PDF")
    metadata = tmp_path / "metadata.json"
    metadata.write_text(json.dumps({
        "Обзор экономики.pdf": {"title": "Экономика России", "published_at": "2026-09-11", "category": "Макро", "description": "Описание из фикстуры"},
        "Gold.PDF": {"category": "Сырьё"},
    }, ensure_ascii=False), encoding="utf-8")
    return Settings(folder, metadata)


@pytest.fixture
def client(source):
    with TestClient(create_app(source)) as active:
        yield active


def test_catalog_real_metadata_and_only_pdf(client):
    response = client.get("/api/v1/reports")
    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 3
    assert data["limit"] == 20 and data["offset"] == 0
    item = next(item for item in data["items"] if item["filename"] == "Обзор экономики.pdf")
    assert item["title"] == "Экономика России"
    assert item["published_at"] == "2026-09-11"
    assert item["description"] == "Описание из фикстуры"
    assert item["sha256"] == hashlib.sha256(PDF).hexdigest()
    assert item["size_bytes"] == len(PDF)
    gold = [item for item in data["items"] if item["filename"] == "Gold.PDF"]
    assert len({item["id"] for item in gold}) == 2
    assert all(item["published_at"] is None for item in gold)
    assert all(item["title"] == "Gold" for item in gold)


def test_search_filter_pagination_and_order(client):
    assert client.get("/api/v1/reports", params={"q": "ЭКОНОМИКА"}).json()["total"] == 1
    assert client.get("/api/v1/reports", params={"q": " обзор "}).json()["total"] == 1
    assert client.get("/api/v1/reports", params={"q": "gold.pdf"}).json()["total"] == 2
    assert client.get("/api/v1/reports", params={"category": "Макро"}).json()["total"] == 1
    assert client.get("/api/v1/reports", params={"q": "Gold", "category": "Макро"}).json()["total"] == 0
    assert client.get("/api/v1/reports", params={"category": "неизвестная"}).json()["items"] == []
    all_items = client.get("/api/v1/reports").json()["items"]
    pages = [client.get("/api/v1/reports", params={"limit": 1, "offset": index}).json() for index in range(3)]
    assert [page["items"][0] for page in pages] == all_items
    assert all(page["total"] == 3 for page in pages)
    assert client.get("/api/v1/reports?offset=99").json()["items"] == []
    assert client.get("/api/v1/categories").json() == ["Макро", "Сырьё"]


@pytest.mark.parametrize("query", ["limit=0", "limit=-1", "limit=101", "offset=-1", "limit=abc", "offset=1.5", "q=" + "a" * 501, "category=" + "a" * 201])
def test_invalid_parameters(client, query):
    response = client.get("/api/v1/reports?" + query)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"
    assert response.json()["error"]["details"]


@pytest.mark.parametrize("suffix,disposition", [("view", "inline"), ("download", "attachment")])
def test_pdf_bytes_headers_unicode_and_no_cookies(client, suffix, disposition):
    report = client.get("/api/v1/reports?q=экономика").json()["items"][0]
    assert client.get(f"/api/v1/reports/{report['id']}").json() == report
    response = client.get(report[f"{suffix}_url"])
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers["content-disposition"].startswith(disposition + ";")
    assert "filename*=UTF-8''" + quote(report["filename"], safe="") in response.headers["content-disposition"]
    assert int(response.headers["content-length"]) == len(PDF)
    assert response.headers["etag"] == f'"{report["sha256"]}"'
    assert "set-cookie" not in response.headers
    assert response.content == PDF
    assert hashlib.sha256(response.content).hexdigest() == report["sha256"]


@pytest.mark.parametrize("range_header,expected", [("bytes=0-4", PDF[:5]), ("bytes=5-", PDF[5:]), ("bytes=-6", PDF[-6:]), ("bytes=0-99999", PDF)])
def test_browser_range_requests(client, range_header, expected):
    item = client.get("/api/v1/reports?q=экономика").json()["items"][0]
    response = client.get(item["view_url"], headers={"Range": range_header})
    assert response.status_code == 206
    assert response.content == expected
    assert response.headers["content-range"].endswith(f"/{len(PDF)}")
    assert int(response.headers["content-length"]) == len(expected)


@pytest.mark.parametrize("range_header", ["bytes=99999-", "bytes=8-2", "bytes=-0", "not-a-range", "bytes=", "bytes=0-2,4-5", "bytes=" + "9" * 5000 + "-"])
def test_invalid_ranges(client, range_header):
    item = client.get("/api/v1/reports").json()["items"][0]
    response = client.get(item["view_url"], headers={"Range": range_header})
    assert response.status_code == 416
    assert response.json()["error"]["code"] == "invalid_range"


@pytest.mark.parametrize("suffix", ["", "/view", "/download"])
def test_unknown_id(client, suffix):
    response = client.get("/api/v1/reports/unknown" + suffix)
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "report_not_found"


@pytest.mark.parametrize("action", ["delete", "modify", "symlink", "replace"])
def test_file_changes_are_not_served(client, source, tmp_path, action):
    report = client.get("/api/v1/reports?q=экономика").json()["items"][0]
    path = source.pdf_source_dir / report["filename"]
    if action == "modify":
        path.write_bytes(PDF + b"changed")
    else:
        path.unlink()
        if action == "symlink":
            outside = tmp_path / "secret.pdf"
            outside.write_bytes(PDF + b"secret")
            path.symlink_to(outside)
        elif action == "replace":
            path.write_bytes(PDF)
    for url in [f"/api/v1/reports/{report['id']}", report["view_url"], report["download_url"]]:
        assert client.get(url).status_code == 404


def test_symlinks_outside_root_and_direct_traversal(source, tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "secret.pdf").write_bytes(PDF)
    (source.pdf_source_dir / "leak.pdf").symlink_to(outside / "secret.pdf")
    (source.pdf_source_dir / "linked-directory").symlink_to(outside, target_is_directory=True)
    with TestClient(create_app(source)) as client:
        assert client.get("/api/v1/reports").json()["total"] == 3
        for url in ["/api/v1/reports/%2E%2E%2Foutside%2Fsecret.pdf/download", "/api/v1/reports/..%2F..%2Fetc%2Fpasswd/download", "/assets/..%2F..%2Fdata/metadata.json", "/outside/secret.pdf", "/data/metadata.json"]:
            assert client.get(url).status_code == 404


def test_ancestor_directory_replaced_by_symlink(client, source, tmp_path):
    nested_report = next(item for item in client.get("/api/v1/reports").json()["items"] if item["sha256"] == hashlib.sha256(PDF + b"\n\n").hexdigest())
    nested = source.pdf_source_dir / "Вложенная папка"
    nested.rename(tmp_path / "moved")
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "Gold.PDF").write_bytes(PDF + b"secret")
    nested.symlink_to(outside, target_is_directory=True)
    assert client.get(nested_report["download_url"]).status_code == 404


def test_ids_and_order_survive_restart_and_new_file(source):
    with TestClient(create_app(source)) as client:
        before = client.get("/api/v1/reports").json()["items"]
    with TestClient(create_app(source)) as client:
        assert client.get("/api/v1/reports").json()["items"] == before
    (source.pdf_source_dir / "000-new.pdf").write_bytes(PDF)
    with TestClient(create_app(source)) as client:
        after = client.get("/api/v1/reports").json()["items"]
    assert len(after) == 4
    assert {item["id"] for item in before}.issubset({item["id"] for item in after})


def test_ids_and_metadata_survive_different_mount_root(source, tmp_path):
    """Как при bind mount: те же относительные пути под другим абсолютным корнем."""
    with TestClient(create_app(source)) as client:
        before = client.get("/api/v1/reports").json()
    mounted_root = tmp_path / "container" / "data" / "pdfs"
    shutil.copytree(source.pdf_source_dir, mounted_root)
    metadata_dir = mounted_root.parent / "metadata"
    metadata_dir.mkdir()
    mounted_metadata = metadata_dir / "metadata.json"
    shutil.copyfile(source.metadata_file, mounted_metadata)
    for _ in range(2):
        with TestClient(create_app(Settings(mounted_root, mounted_metadata))) as client:
            assert client.get("/api/v1/reports").json() == before
    assert mounted_metadata.read_bytes() == source.metadata_file.read_bytes()


def test_empty_folder_and_optional_metadata(tmp_path):
    source = tmp_path / "empty"
    source.mkdir()
    with TestClient(create_app(Settings(source, tmp_path / "absent.json"))) as client:
        assert client.get("/api/v1/reports").json()["items"] == []
        assert client.get("/health").json() == {"status": "ok", "reports_count": 0}
        assert client.get("/api/v1/categories").json() == []


@pytest.mark.parametrize("kind", ["missing", "file", "unreadable"])
def test_bad_source_has_useful_startup_error(tmp_path, monkeypatch, kind):
    path = tmp_path / "not-a-folder"
    if kind == "file":
        path.write_text("not a folder")
    if kind == "unreadable":
        path.mkdir()
        original = os.open

        def denied(name, *args, **kwargs):
            if name == path:
                raise PermissionError(13, "Permission denied", str(name))
            return original(name, *args, **kwargs)

        monkeypatch.setattr(os, "open", denied)
    with pytest.raises(RuntimeError, match="PDF_SOURCE_DIR"):
        with TestClient(create_app(Settings(path, tmp_path / "absent.json"))):
            pass


@pytest.mark.parametrize("contents", ["{bad", "[]", '{"x.pdf":{"published_at":"2026-02-30"}}', '{"../secret.pdf":{}}', '{"x.pdf":{"path":"/etc/passwd"}}'])
def test_invalid_metadata_fails_clearly(source, contents):
    source.metadata_file.write_text(contents, encoding="utf-8")
    with pytest.raises(RuntimeError, match="METADATA_FILE"):
        with TestClient(create_app(source)):
            pass


def test_health_docs_and_local_assets(client):
    assert client.get("/health").json() == {"status": "ok", "reports_count": 3}
    assert client.get("/").status_code == 200
    assert "Аналитические" in client.get("/").text
    assert client.get("/docs").status_code == 200
    assert "https://cdn" not in client.get("/docs").text
    assert client.get("/docs-assets/swagger-ui-bundle.js").status_code == 200
    assert client.get("/assets/app.js").status_code == 200
    schema = client.get("/openapi.json").json()
    assert "/api/v1/reports" in schema["paths"]
    assert schema["paths"]["/api/v1/reports"]["get"]["responses"]["422"]["content"]["application/json"]["schema"]["$ref"].endswith("/ErrorResponse")


def test_settings_relative_paths_use_project_dir(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("PDF_SOURCE_DIR", "../данные с пробелом")
    monkeypatch.setenv("METADATA_FILE", "data/metadata.json")
    settings = Settings.from_env()
    assert settings.pdf_source_dir == PROJECT_DIR / "../данные с пробелом"
    assert settings.metadata_file == PROJECT_DIR / "data/metadata.json"

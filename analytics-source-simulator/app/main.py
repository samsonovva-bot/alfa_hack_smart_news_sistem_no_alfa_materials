import logging
import re
from contextlib import asynccontextmanager
from typing import Annotated
from urllib.parse import quote

from fastapi import FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.background import BackgroundTask
from starlette.exceptions import HTTPException
from pydantic import BaseModel

from .catalog import Catalog, DocumentUnavailable, Report, ReportPage
from .config import PROJECT_DIR, Settings

logger = logging.getLogger(__name__)


class ErrorBody(BaseModel):
    code: str
    message: str
    details: list[dict] | None = None


class ErrorResponse(BaseModel):
    error: ErrorBody


def error(status: int, code: str, message: str, details=None) -> JSONResponse:
    body = {"error": {"code": code, "message": message}}
    if details is not None:
        body["error"]["details"] = details
    return JSONResponse(body, status_code=status)


def create_app(settings: Settings | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        catalog = Catalog(settings or Settings.from_env())
        app.state.catalog = catalog
        logger.info("PDF_SOURCE_DIR: %s; PDF: %d", catalog.root, len(catalog.entries))
        try:
            yield
        finally:
            catalog.close()

    app = FastAPI(
        title="Источник аналитических исследований",
        description="Демонстрационный источник для хакатона. Доступ без авторизации.",
        version="1.0.0", lifespan=lifespan, docs_url=None, redoc_url=None,
        responses={
            404: {"model": ErrorResponse, "description": "Документ или маршрут не найден"},
            422: {"model": ErrorResponse, "description": "Некорректные параметры"},
            500: {"model": ErrorResponse, "description": "Внутренняя ошибка"},
        },
    )
    app.mount("/assets", StaticFiles(directory=PROJECT_DIR / "app/static"), name="assets")
    app.mount("/docs-assets", StaticFiles(directory=PROJECT_DIR / "app/docs_assets"), name="docs-assets")

    @app.exception_handler(DocumentUnavailable)
    async def document_error(request: Request, exc: DocumentUnavailable):
        return error(404, "report_not_found", "Документ не найден, удалён или изменён. Обновите каталог перезапуском сервера.")

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError):
        details = [{"field": list(item["loc"]), "message": item["msg"], "type": item["type"]} for item in exc.errors()]
        return error(422, "validation_error", "Некорректные параметры запроса.", details)

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, exc: HTTPException):
        return error(exc.status_code, "http_error", "Маршрут не найден." if exc.status_code == 404 else str(exc.detail))

    @app.exception_handler(Exception)
    async def unexpected_error(request: Request, exc: Exception):
        logger.exception("Ошибка обработки запроса", exc_info=exc)
        return error(500, "internal_error", "Внутренняя ошибка сервера. Подробности в журнале приложения.")

    @app.get("/", include_in_schema=False)
    def index():
        return FileResponse(PROJECT_DIR / "app/static/index.html", media_type="text/html")

    @app.get("/docs", include_in_schema=False)
    def docs():
        return get_swagger_ui_html(
            openapi_url="/openapi.json", title="API — аналитические исследования",
            swagger_js_url="/docs-assets/swagger-ui-bundle.js",
            swagger_css_url="/docs-assets/swagger-ui.css",
            swagger_favicon_url="/assets/favicon.svg",
        )

    @app.get("/health", tags=["Состояние"], summary="Работоспособность")
    def health(request: Request):
        return {"status": "ok", "reports_count": len(request.app.state.catalog.entries)}

    @app.get("/api/v1/categories", response_model=list[str], tags=["Каталог"], summary="Категории исследований")
    def categories(request: Request):
        """Все заданные в JSON категории для фильтра интерфейса."""
        return sorted({entry.report.category for entry in request.app.state.catalog.ordered if entry.report.category}, key=lambda value: (value.casefold(), value))

    @app.get("/api/v1/reports", response_model=ReportPage, tags=["Каталог"], summary="Список исследований")
    def reports(
        request: Request,
        q: Annotated[str, Query(max_length=500, description="Название или имя файла, без учёта регистра")] = "",
        category: Annotated[str | None, Query(max_length=200, description="Точное значение категории")] = None,
        limit: Annotated[int, Query(ge=1, le=100)] = 20,
        offset: Annotated[int, Query(ge=0)] = 0,
    ):
        query = q.strip().casefold()
        matched = [entry.report for entry in request.app.state.catalog.ordered
                   if (not query or query in entry.report.title.casefold() or query in entry.report.filename.casefold())
                   and (category is None or entry.report.category == category)]
        return ReportPage(items=matched[offset:offset + limit], total=len(matched), limit=limit, offset=offset)

    @app.get("/api/v1/reports/{document_id}", response_model=Report, tags=["Каталог"], summary="Метаданные исследования", responses={404: {"model": ErrorResponse, "description": "Документ недоступен"}})
    def report(document_id: str, request: Request):
        catalog = request.app.state.catalog
        entry = catalog.get(document_id)
        with catalog.open_entry(entry):
            return entry.report

    def pdf(document_id: str, request: Request, disposition: str):
        catalog = request.app.state.catalog
        entry = catalog.get(document_id)
        source = catalog.open_entry(entry)
        size = entry.report.size_bytes
        headers = {
            "Content-Disposition": f"{disposition}; filename=\"report.pdf\"; filename*=UTF-8''{quote(entry.report.filename, safe='')}",
            "Accept-Ranges": "bytes", "Content-Length": str(size),
            "ETag": f'"{entry.report.sha256}"', "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-cache",
        }
        start, end, status = 0, size - 1, 200
        requested = request.headers.get("range")
        if requested:
            match = re.fullmatch(r"bytes=(\d*)-(\d*)", requested) if len(requested) <= 128 else None
            if match and any(match.groups()):
                left, right = match.groups()
                if left:
                    start = int(left)
                    end = min(int(right), size - 1) if right else size - 1
                else:
                    start = max(0, size - int(right))
                valid = start <= end and start < size and (bool(left) or int(right) > 0)
            else:
                valid = False
            if not valid:
                source.close()
                response = error(416, "invalid_range", "Недопустимый диапазон. Поддерживается один диапазон bytes.")
                response.headers["Content-Range"] = f"bytes */{size}"
                return response
            status = 206
            headers["Content-Range"] = f"bytes {start}-{end}/{size}"
            headers["Content-Length"] = str(end - start + 1)
        source.seek(start)

        def chunks():
            try:
                remaining = end - start + 1
                while remaining > 0:
                    block = source.read(min(128 * 1024, remaining))
                    if not block:
                        break
                    remaining -= len(block)
                    yield block
            finally:
                source.close()

        return StreamingResponse(chunks(), status_code=status, media_type="application/pdf", headers=headers, background=BackgroundTask(source.close))

    pdf_responses = {200: {"content": {"application/pdf": {}}, "description": "Исходный PDF"}, 206: {"content": {"application/pdf": {}}, "description": "Часть PDF"}, 404: {"model": ErrorResponse, "description": "Документ недоступен"}, 416: {"model": ErrorResponse, "description": "Недопустимый диапазон"}}

    @app.get("/api/v1/reports/{document_id}/view", response_class=StreamingResponse, responses=pdf_responses, tags=["PDF"], summary="Просмотр PDF")
    def view(document_id: str, request: Request):
        return pdf(document_id, request, "inline")

    @app.get("/api/v1/reports/{document_id}/download", response_class=StreamingResponse, responses=pdf_responses, tags=["PDF"], summary="Скачивание PDF")
    def download(document_id: str, request: Request):
        return pdf(document_id, request, "attachment")

    return app


app = create_app()

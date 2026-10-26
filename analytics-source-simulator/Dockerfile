FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PDF_SOURCE_DIR=/data/pdfs \
    METADATA_FILE=/data/metadata/metadata.json

WORKDIR /app

# Устанавливаются только зависимости приложения; lock фиксирует их версии.
COPY requirements-lock.txt ./
RUN python -m pip install --no-cache-dir --disable-pip-version-check \
        --timeout 300 --retries 5 \
        --index-url https://pypi.tuna.tsinghua.edu.cn/simple \
        --requirement requirements-lock.txt \
    && groupadd --gid 10001 app \
    && useradd --uid 10001 --gid app --no-create-home --shell /usr/sbin/nologin app \
    && mkdir -p /data/pdfs /data/metadata \
    && chown app:app /data/pdfs /data/metadata

# PDF, конфигурация компьютера и метаданные в образ не копируются.
COPY --chown=10001:10001 app/ ./app/

USER 10001:10001
EXPOSE 8000

CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-use-colors"]

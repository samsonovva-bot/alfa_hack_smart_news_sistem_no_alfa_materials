# Multi-stage Dockerfile: Go backend + Python daemon (docling)
# Stage 1: Go builder
FROM golang:1.22-alpine AS go-builder

WORKDIR /app

# Install build dependencies
RUN apk add --no-cache git make

# Copy go mod files first for caching
COPY go.mod go.sum ./
RUN go mod download

# Copy source code
COPY . .

# Build backend binary
RUN CGO_ENABLED=0 GOOS=linux go build -o /backend ./cmd/backend

# Stage 2: Python base with docling dependencies
FROM python:3.11-slim AS python-base

WORKDIR /app

# Install system dependencies for docling
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    g++ \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender-dev \
    libgl1-mesa-glx \
    poppler-utils \
    tesseract-ocr \
    tesseract-ocr-rus \
    tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*

# Install Python dependencies for daemon
COPY daemon/requirements.txt /app/daemon/requirements.txt
RUN pip install --no-cache-dir -r /app/daemon/requirements.txt

# Stage 3: Final runtime image
FROM debian:bookworm-slim

WORKDIR /app

# Install runtime dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    libglib2.0-0 \
    libsm6 \
    libxext6 \
    libxrender1 \
    libgl1-mesa-glx \
    poppler-utils \
    tesseract-ocr \
    tesseract-ocr-rus \
    tesseract-ocr-eng \
    supervisor \
    && rm -rf /var/lib/apt/lists/*

# Copy Python environment from python-base
COPY --from=python-base /usr/local/lib/python3.11 /usr/local/lib/python3.11
COPY --from=python-base /usr/local/bin/python3 /usr/local/bin/python3
COPY --from=python-base /usr/local/bin/pip3 /usr/local/bin/pip3

# Create symlinks
RUN ln -s /usr/local/bin/python3 /usr/local/bin/python

# Copy Go binary
COPY --from=go-builder /backend /usr/local/bin/backend

# Copy daemon code
COPY daemon/ /app/daemon/

# Copy migration files
COPY migrations/ /app/migrations/

# Copy scripts
COPY scripts/ /app/scripts/

# Copy config files
COPY daemon/sources.yaml /app/daemon/sources.yaml

# Create supervisor config
COPY supervisord.conf /etc/supervisor/conf.d/supervisord.conf

# Create non-root user
RUN useradd -m -u 1000 appuser && chown -R appuser:appuser /app
USER appuser

# Expose port
EXPOSE 8080

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -f http://localhost:8080/health || exit 1

# Run supervisor (manages backend + daemon)
CMD ["/usr/bin/supervisord", "-c", "/etc/supervisor/conf.d/supervisord.conf"]
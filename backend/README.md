# Backend — Новостная аналитика (Alpha Hack)

Микросервис для персонализированной новостной аналитики крупного бизнеса.
Принимает сырые новости от демона, обогащает их через Model A, сохраняет в БД,
а при заходе пользователя формирует персонализированный инсайт через Model B.

---

## Архитектура (кратко)

```
┌─────────────┐   POST /api/news   ┌─────────────┐   HTTP/JSON   ┌─────────────┐
│ News Daemon │ ─────────────────▶ │  Backend    │ ────────────▶ │  Model A    │
│  (Python)   │  {raw_text, ...}   │   (Go)      │               │  (external) │
└─────────────┘                    │   :8080     │               └─────────────┘
                                   └──────┬──────┘
                                          │
                    ┌─────────────────────┼─────────────────────┐
                    ▼                     ▼                     ▼
           ┌─────────────────┐   ┌─────────────────┐   ┌─────────────────┐
           │  PostgreSQL     │   │  Model B        │   │  Frontend       │
           │  (separate      │   │  (external API) │   │  (Alfa-Business)│
           │   container)    │   │                 │   │                 │
           │ users_db        │   │ changellenge.up │   │ GET /api/push   │
           │ news_db         │   │ .railway.app/v1 │   │ POST /api/chat  │
           └─────────────────┘   └─────────────────┘   └─────────────────┘
```

- **Backend** — Go HTTP сервер (порт 8080), 3 эндпоинта
- **News Daemon** — Python процесс в том же контейнере, опрашивает источники, шлёт на `/api/news`
- **PostgreSQL** — отдельный контейнер, две БД: `users_db`, `news_db`
- **Model A** — внешний сервис (другая команда), HTTP JSON API
- **Model B** — внешний API (`https://changellenge.up.railway.app/v1`), Bearer token auth

---

## Структура проекта

```
backend/
├── go.mod / go.sum
├── .env.example           # шаблон конфигурации (в git)
├── .env                   # локальные секреты (НЕ в git!)
├── Dockerfile             # multi-stage: Go + Python (docling)
├── docker-compose.yml     # локальный запуск: backend + postgres
├── architecture.md        # полное описание архитектуры
├── cmd/backend/main.go    # entry point
├── internal/
│   ├── config/            # загрузка .env (viper)
│   ├── db/                # пулы PG, миграции (pgx/sqlx)
│   ├── model_a/           # клиент Model A
│   ├── model_b/           # клиент Model B
│   ├── user_profile/      # репозиторий companies/groups
│   ├── news_digest/       # репозиторий digests
│   ├── prompt/            # сборка промпта для Model B
│   └── handler/           # HTTP хендлеры (Chi)
├── daemon/
│   ├── sources.yaml       # конфиг источников (stub)
│   ├── main.py            # entry point демона
│   ├── fetcher/           # RSS/HTML/API fetch
│   ├── parser/            # docling + BeautifulSoup
│   └── client/            # HTTP клиент к бэку
├── migrations/            # SQL миграции (golang-migrate)
│   ├── 0001_init_users_db.up/down.sql
│   └── 0002_init_news_db.up/down.sql
└── scripts/
    ├── load_csv.py        # загрузка CSV в users_db
    └── init-databases.sh  # создание БД при старте postgres
```

---

## Быстрый старт (локально)

### 1. Подготовка `.env`

```bash
cd backend
cp .env.example .env
# Отредактируйте .env:
#   - MODEL_A_URL (URL сервиса Model A)
#   - MODEL_B_API_KEY (ключ от changellenge.up.railway.app)
#   - MODEL_B_MODEL (выберите из списка в .env.example)
```

### 2. Запуск через Docker Compose (рекомендуется)

```bash
docker compose up --build -d
# Поднимется:
#   - postgres:5432 (users_db, news_db)
#   - backend:8080  (Go server + Python daemon)
```

### 3. Загрузка тестовых данных (CSV → users_db)

CSV лежат в репозитории (или скачайте актуальный снапшот):
```
../Библиотека исследований/Выгрузки датафреймов/2026-10-24_13-09-26_907003/
  target_companies.csv
  target_groups.csv
```

```bash
# Вариант А: через скрипт (нужен Python + pandas)
docker compose exec backend python scripts/load_csv.py \
  --companies ../Библиотека\ исследований/Выгрузки\ датафреймов/2026-10-24_13-09-26_907003/target_companies.csv \
  --groups ../Библиотека\ исследований/Выгрузки\ датафреймов/2026-10-24_13-09-26_907003/target_groups.csv

# Вариант Б: если скрипт не готов — вручную через psql (см. scripts/load_csv.py)
```

### 4. Проверка

```bash
# Health check (добавить в handler при необходимости)
curl http://localhost:8080/health

# Тестовый пуш (нужен существующий user_id из companies)
curl "http://localhost:8080/api/push?user_id=U_12345"

# Тестовый чат
curl -X POST http://localhost:8080/api/chat \
  -H "Content-Type: application/json" \
  -d '{"user_id": "U_12345", "query": "Как ключевая ставка влияет на мой бизнес?"}'
```

---

## Конфигурация (`.env`)

| Переменная | Обязательна | Описание |
|------------|-------------|----------|
| `PORT` | да | Порт HTTP сервера (default: 8080) |
| `POSTGRES_HOST` | да | Хост БД (в compose: `postgres`) |
| `POSTGRES_PORT` | да | Порт PG (default: 5432) |
| `POSTGRES_USER` | да | Пользователь PG |
| `POSTGRES_PASSWORD` | да | Пароль PG |
| `USERS_DB` | да | Имя БД профилей (default: `users_db`) |
| `NEWS_DB` | да | Имя БД новостей (default: `news_db`) |
| `MODEL_A_URL` | да | Full URL эндпоинта Model A (напр. `http://host.docker.internal:8081/v1/process`) |
| `MODEL_A_MODEL` | нет | Имя модели для Model A (для логирования) |
| `MODEL_B_BASE_URL` | да | Базовый URL Model B (фиксирован: `https://changellenge.up.railway.app/v1`) |
| `MODEL_B_API_KEY` | да | **Секрет!** Bearer токен для Model B |
| `MODEL_B_MODEL` | да | Имя модели (точное совпадение со списком ниже) |
| `DAEMON_POLL_INTERVAL` | нет | Базовый интервал опроса источников, сек (default: 300) |
| `DAEMON_SOURCES_CONFIG` | да | Путь к `sources.yaml` внутри контейнера |

### Доступные модели Model B (копировать точно)

```
google/gemma-4-26b-a4b-it
z-ai/glm-5.3-flash
qwen/qwen3.6-35b-a3b
deepseek/deepseek-v4.1-flash
qwen/qwen3-vl-30b-a3b-instruct
moonshotai/kimi-k2.6
```

---

## Конфигурация демона (`daemon/sources.yaml`)

Файл **не в git** (или stub). Заполняется командой источников.

```yaml
sources:
  - name: "RBC"                    # попадёт в поле source_name
    type: "rss"                    # rss | html | api
    url: "https://rbc.ru/rss/..."  # URL для опроса
    schedule: "*/10 * * * *"       # cron (UTC)

  - name: "Kommersant"
    type: "html"
    url: "https://www.kommersant.ru/section/economics"
    schedule: "0 * * * *"
    list_selector: ".article-list .item"
    link_selector: "a@href"
    title_selector: "a.title"
    date_selector: ".date"
    selector: "article .content"

  - name: "CBRF"
    type: "api"
    url: "https://api.cbrf.ru/v1/news"
    schedule: "*/5 * * * *"
    headers:
      Authorization: "Bearer ${CBRF_TOKEN}"
```

**Поля источника:**
| Поле | Тип | Описание |
|------|-----|----------|
| `name` | string | Уникальное имя → `source_name` в JSON |
| `type` | enum | `rss` \| `html` \| `api` |
| `url` | string | URL для запроса |
| `schedule` | string | Cron (UTC) |
| `headers` | map | Доп. заголовки (для `api`) |
| `selector` | string | CSS селектор текста статьи (`html`) |
| `list_selector` | string | Селектор списка статей (`html`) |
| `link_selector` | string | Селектор ссылки на статью (`html`) |
| `date_selector` | string | Селектор даты (`html`) |
| `title_selector` | string | Селектор заголовка (`html`) |
| `pdf` | bool | `true` если источник отдаёт PDF (docling OCR) |

---

## API Эндпоинты

### POST `/api/news` — приём новости от демона

**Request:**
```json
{
  "raw_text": "Полный текст новости...",
  "source_url": "https://rbc.ru/...",
  "source_name": "RBC"
}
```

**Response:** `201 Created`
```json
{"id": 123}
```

**Логика:** бэк вызывает Model A → получает структурированную выжимку → сохраняет в `news_db.digests`.

---

### GET `/api/push?user_id=...` — пуш при входе в приложение

**Query:** `user_id` (SYNTHETIC_U из companies)

**Response:** `200 OK`
```json
{
  "push_flag": true,
  "text": "Для вашего бизнеса сохранение ключевой ставки на 14% означает..."
}
```

Если `push_flag: false` — `text` может быть `null` (пуш не нужен).

---

### POST `/api/chat` — вкладка аналитики

**Request:**
```json
{
  "user_id": "U_12345",
  "query": "Как новость повлияет на закупки сырья?"
}
```
`query` опционален — если пусто, вернётся общий обзор.

**Response:** `200 OK`
```json
{
  "text": "Развёрнутый ответ с рисками, возможностями и позицией Альфа-Банка..."
}
```

---

## Форматы данных (JSON)

### Model A Request (Backend → Model A)
```json
{"raw_text": "...", "source_url": "...", "source_name": "RBC"}
```

### Model A Response → `news_db.digests`
```json
{
  "id": null,
  "industry_id_list": ["46.72.2", "07.29.4"],
  "region": "77",
  "city": "Москва",
  "country": "Россия (RU)",
  "source": "RBC",
  "text": "выжимка новости"
}
```

### Model B Push Request
```json
{
  "company_profile": { ... },      // companies + groups
  "news_digests": [ { ... }, ... ], // последние N записей
  "user_query": null
}
```

### Model B Chat Request
```json
{
  "company_profile": { ... },
  "news_digests": [ { ... }, ... ],
  "user_query": "Как новость повлияет на закупки?"
}
```

---

## База данных

### users_db
- `companies` — 6 861 запись (target_companies.csv)
- `groups` — 4 805 запись (target_groups.csv)

### news_db
- `digests` — выжимки новостей (поля = Model A response + `id`, `created_at`)

**Миграции:** в `migrations/` (golang-migrate формат). Применяются автоматически при старте или вручную:
```bash
docker compose exec backend migrate -path migrations -database "postgres://..." up
```

---

## Загрузка CSV в users_db

Файлы: `target_companies.csv`, `target_groups.csv` (разделитель `;`, кодировка `utf-8-sig`, JSON-поля внутри).

```bash
python scripts/load_csv.py \
  --companies /path/target_companies.csv \
  --groups /path/target_groups.csv \
  --dsn "postgres://user:pass@host:5432/users_db"
```

Скрипт парсит JSON-поля (`ADDITIONAL_SECTORS`, `TARGET_COMPANY_IDS`, `MAINOKVED_NAMES` и др.) и делает `INSERT ... ON CONFLICT DO UPDATE`.

---

## Разработка

### Запуск без Docker (для разработки)

```bash
# 1. Поднимите PostgreSQL локально или в докере
docker run -d --name pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16

# 2. Создайте БД
psql -h localhost -U postgres -c "CREATE DATABASE users_db;"
psql -h localhost -U postgres -c "CREATE DATABASE news_db;"

# 3. Примените миграции
migrate -path migrations -database "postgres://postgres:postgres@localhost:5432/users_db?sslmode=disable" up
migrate -path migrations -database "postgres://postgres:postgres@localhost:5432/news_db?sslmode=disable" up

# 4. Загрузите CSV
python scripts/load_csv.py ...

# 5. Запустите бэк
go run cmd/backend/main.go

# 6. В другом терминале — демон
cd daemon && python main.py
```

### Зависимости Go

```bash
go mod tidy
go mod verify
```

Основные пакеты:
- `github.com/go-chi/chi/v5` — роутер
- `github.com/jackc/pgx/v5` — PG драйвер
- `github.com/spf13/viper` — конфиг
- `github.com/google/uuid` — генерация ID

### Зависимости Python (daemon)

```bash
cd daemon
pip install -r requirements.txt  # создайте на базе docling, beautifulsoup4, feedparser, httpx, pyyaml, apscheduler
```

---

## Сборка Docker образа

```bash
docker build -t alpha-hack-backend .
```

**Dockerfile** — multi-stage:
1. `builder` (golang:1.22) — компиляция Go бинаря
2. `python-base` (python:3.11-slim) — установка docling + системных зависимостей
3. `final` (debian:bookworm-slim) — копирует бинарь + Python окружение, entrypoint через supervisor

---

## Переменные для CI/CD

В продакшене прокидывайте через secrets:
- `POSTGRES_PASSWORD`
- `MODEL_B_API_KEY`
- `MODEL_A_URL` (если внутренний сервис)

Остальные — через config maps / env файлы.

---

## Мониторинг и логи

- Логи: stdout/stderr (JSON structured рекомендуется)
- Метрики: добавить `/metrics` (Prometheus) в handler
- Трейсинг: OpenTelemetry → Jaeger/Tempo (при необходимости)

---

## Troubleshooting

| Проблема | Решение |
|----------|---------|
| `connection refused` к PG | Проверьте `POSTGRES_HOST`, healthcheck postgres, `depends_on` |
| Model A timeout | Увеличьте timeout в `model_a` клиенте, проверьте доступность URL |
| Model B 401 | Проверьте `MODEL_B_API_KEY`, срок действия токена |
| Демон не шлёт новости | Логи демона: `docker compose logs backend \| grep daemon`, проверьте `sources.yaml` |
| CSV не загружается | Проверьте разделитель `;`, кодировку `utf-8-sig`, валидность JSON в полях |

---

## Полезные команды

```bash
# Логи
docker compose logs -f backend
docker compose logs -f postgres

# Вход в контейнер
docker compose exec backend sh
docker compose exec postgres psql -U postgres -d users_db

# Пересборка после изменений кода
docker compose up --build -d backend

# Остановка с удалением volumes (полная очистка)
docker compose down -v

# Миграции вручную
docker compose exec backend migrate -path migrations -database "postgres://postgres:postgres@postgres:5432/users_db?sslmode=disable" up
```

---

## Ссылки

- [Архитектура](architecture.md) — полное описание схемы, форматов, БД
- [Задача (Alpha Hack)](../task/Альфа%20Хак_Новостная%20аналитика.md)
- [Концепция](../task/concept.md)
- Данные: `../Библиотека исследований/Выгрузки датафреймов/2026-10-24_13-09-26_907003/`

---

## Лицензия

Внутренний проект Альфа-Банк. Не для публичного распространения.
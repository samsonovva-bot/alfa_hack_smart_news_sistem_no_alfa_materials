# Новостная аналитика для Альфа-Бизнеса — Backend

Backend-сервис (Go) для интеллектуальной системы персонализированных бизнес-инсайтов. Превращает поток внешних новостей и аналитических материалов Альфа-Банка в объяснения влияния событий на конкретную компанию клиента.

## Архитектура в контексте системы

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│   Daemon    │────▶│  Model A    │────▶│  Backend    │────▶│  Model B    │────▶│  Frontend   │
│ (long-poll) │     │  (relevance)│     │  (Go, тут)  │     │  (insight)  │     │ (Альфа-Биз) │
└─────────────┘     └─────────────┘     └──────┬──────┘     └─────────────┘     └─────────────┘
                                               │
                                    ┌──────────┴──────────┐
                                    ▼                     ▼
                              ┌──────────┐          ┌──────────┐
                              │PostgreSQL│          │  Redis   │
                              │(данные)  │          │(кэш юзера)│
                              └──────────┘          └──────────┘
```

**Наша зона ответственности** — только **Backend** (показан жирным). Остальные компоненты разрабатываются параллельно другими участниками.

---

## Что делает Backend

### 1. Приём новостей от Model A
- Эндпоинт: `POST /api/v1/daemon/news`
- Сохраняет структурированную новость в PostgreSQL
- Данные: заголовок, markdown-контент, JSON-сущности (отрасли, регионы, компании), релевантность

### 2. Подбор новостей для пользователя
- Эндпоинт: `GET /api/v1/frontend/insights?limit=20`
- По заголовку `X-User-ID` получает `user_id` → находит `synthetic_u` (ID компании) и `group_id`
- Ищет новости по совпадению: основной ОКВЭД, дополнительные сектора, регионы, страны, группа
- Возвращает список с превью инсайтов (или статусом "генерируется")

### 3. Генерация детального инсайта (стриминг)
- Эндпоинт: `GET /api/v1/frontend/insights/stream?news_id=X` (SSE)
- Собирает контекст: профиль компании + профиль группы + новость
- Формирует промпт = универсальный промпт (от ML-команды) + контекст
- Вызывает Model B (внешний LLM API) в стриминговом режиме
- Пробрасывает токены SSE во Frontend
- По завершении парсит структурированный ответ → сохраняет в `news_analysis`

### 4. Тестирование
- Эндпоинт: `POST /api/v1/test/trigger {user_id?}`
- Ручной запуск генерации для случайного или конкретного пользователя

---

## Структура базы данных (PostgreSQL)

| Таблица | Источник | Назначение |
|---------|----------|------------|
| `companies` | `target_companies.csv` (6 861) | Профиль юрлица: ОКВЭД, выручка, продукты банка, доп. сектора из платежей |
| `groups` | `target_groups.csv` (4 805) | Групповой профиль: объединённые отрасли, регионы, страны, выручка группы |
| `app_users` | `fis_face.csv` + маппинг | Связь `user_id` (из Альфа-Бизнеса) → `synthetic_u` / `group_id` |
| `news` | Model A | Сырые новости: title, markdown, JSON-сущности, релевантность |
| `news_analysis` | Model B | Готовые инсайты: уровень (company/group), основания совпадения, markdown-ответ |

> **Важно**: Справочники `countries.csv`, `regions.csv`, `industries.csv` (из `../Библиотека исследований/Выгрузки для источников/`) — **НЕ загружаются в БД бэкенда**. Они нужны только Daemon'у для разового подбора источников новостей.

**Ключевые поля для матчинга новостей**:
- `companies.main_okved_code` + `companies.additional_sectors[]`
- `groups.own_sectors[]` + `groups.additional_sectors[]`
- `companies.region` / `groups.regions[]`
- `companies.fts_country` / `groups.fts_countries[]`
- `companies.group_id` → `groups.group_id`

---

## HTTP API (порт 8080)

| Метод | Путь | Auth | Описание |
|-------|------|------|----------|
| POST | `/api/v1/daemon/news` | `X-Internal-Key` | Входящая новость от Model A |
| GET | `/api/v1/frontend/insights` | `X-User-ID` (user_id) | Список инсайтов для юзера |
| GET | `/api/v1/frontend/insights/stream` | `X-User-ID` (user_id) | SSE стриминг детального ответа |
| POST | `/api/v1/test/trigger` | `X-Internal-Key` | Ручной тест генерации |
| GET | `/health` | — | Health check |

---

## Конфигурация

**Отдельный YAML конфиг не нужен** — все параметры читаются напрямую из переменных окружения (`.env` / `.env.example`). Это упрощает деплой: никаких файлов конфига, только env vars.

Структура env vars (префиксы по группам):

| Группа | Переменные |
|--------|------------|
| **Server** | `SERVER_PORT`, `SERVER_READ_TIMEOUT`, `SERVER_WRITE_TIMEOUT` |
| **Database** | `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSLMODE`, `DB_MAX_CONNS` |
| **Model B (LLM)** | `MODEL_B_BASE_URL`, `MODEL_B_API_KEY`, `MODEL_B_MODEL`, `MODEL_B_TIMEOUT`, `MODEL_B_STREAM` |
| **Auth** | `AUTH_USER_ID_HEADER` (по умолчанию `X-User-ID`) |
| **Internal services** | `DAEMON_INTERNAL_KEY`, `MODEL_A_INTERNAL_KEY` |
| **Redis** | `REDIS_ADDR` |

Модель (`MODEL_B_MODEL`) задаётся в env — **не хардкодим** в коде.

---

## Структура проекта `\backend`

```
backend/
├── cmd/server/           # Точка входа
│   └── main.go
├── internal/
│   ├── config/           # Загрузка backend.yaml (cleanenv)
│   ├── db/               # pgx пул, миграции (golang-migrate), сидер CSV
│   ├── model/            # DTO: Company, Group, News, Analysis, UserContext
│   ├── repo/             # Репозитории: Companies, Groups, News, Analysis, Users
│   ├── service/
│   │   ├── profile.go    # Профили компаний/групп, реверс-индексы (сектор→ID)
│   │   ├── news.go       # SaveNewsFromModelA, FindNewsForUser
│   │   ├── analysis.go   # BuildPrompt, CallModelB, ParseResponse, SaveAnalysis
│   │   └── test.go       # TriggerTestAnalysis
│   ├── handler/
│   │   ├── daemon.go     # POST /daemon/news
│   │   ├── frontend.go   # GET /insights, GET /insights/stream
│   │   └── test.go       # POST /test/trigger
│   ├── client/
│   │   └── modelb.go     # HTTP клиент Model B (retry, SSE parser)
│   └── middleware/
│       ├── auth.go       # X-User-ID → user_id → synthetic_u/group_id
│       ├── internal.go   # X-Internal-Key для Daemon/Model A
│       ├── logging.go
│       └── recovery.go
├── configs/
│   └── backend.yaml
├── migrations/           # SQL миграции (001_init.sql, 002_seed.sql)
├── go.mod / go.sum
├── Dockerfile
├── docker-compose.yml    # postgres + redis + backend + model-a-stub
└── Makefile              # run, migrate, test, build, lint
```

---

## Локальный запуск

```bash
cd backend
cp .env.example .env      # заполнить секреты
make up                   # docker-compose up -d (postgres, redis, backend)
make migrate              # применить миграции + загрузить CSV
make run                  # запуск сервера (или make up уже запустил)
```

Эндпоинты доступны на `http://localhost:8080`.

---

## Конфигурация (`.env` / `.env.example`)

Все настраиваемые параметры вынесены в переменные окружения — **код не менять** для смены конфига.

Файл `.env.example` (коммитится в репозиторий):

```bash
# === Server ===
SERVER_PORT=8080
SERVER_READ_TIMEOUT=15s
SERVER_WRITE_TIMEOUT=120s

# === Database ===
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=            # заполнить локально
DB_NAME=alfa_news
DB_SSLMODE=disable
DB_MAX_CONNS=20

# === Model B (LLM) ===
MODEL_B_BASE_URL=https://llm-proxy.internal/v1
MODEL_B_API_KEY=        # ОБЯЗАТЕЛЬНО заполнить! В репозиторий НЕ коммитить
MODEL_B_MODEL=glm-5.3-flash
MODEL_B_TIMEOUT=120s
MODEL_B_STREAM=true

# === Auth ===
AUTH_USER_ID_HEADER=X-User-ID

# === Internal services (Daemon, Model A) ===
DAEMON_INTERNAL_KEY=    # заполнить локально
MODEL_A_INTERNAL_KEY=   # заполнить локально

# === Redis ===
REDIS_ADDR=redis:6379
```

> ⚠️ **Никогда не коммитьте реальные секреты** (`DB_PASSWORD`, `MODEL_B_API_KEY`, `DAEMON_INTERNAL_KEY`, `MODEL_A_INTERNAL_KEY`). Используйте `.env` (в `.gitignore`) или секреты CI/CD / K8s.

### Локальный запуск

```bash
cd backend
cp .env.example .env      # скопировать и заполнить свои значения
# отредактировать .env: минимум DB_PASSWORD, MODEL_B_API_KEY
make up                   # docker-compose up -d (postgres, redis, backend)
make migrate              # применить миграции + загрузить CSV
```

Эндпоинты доступны на `http://localhost:8080`.

---

## Деплой

- **CI**: GitHub Actions → build → test → migrate → docker push
- **K8s**: Deployment + Service (порт 8080) + Ingress (`/api/*`)
- **Secrets**: через External Secrets / Vault / CI variables (`MODEL_B_API_KEY`, `DAEMON_INTERNAL_KEY`, `DB_PASSWORD`, `MODEL_A_INTERNAL_KEY`)
- **Конфиг**: все параметры через env vars — никаких изменений кода для новых сред
- **Миграции**: запускаются автоматически при старте пода (initContainer или prestart hook)

---

## Контракты с другими командами

| Интерфейс | Формат | Статус |
|-----------|--------|--------|
| **Model A → Backend** | JSON (см. пример в architecture.md) | Заглушка, ждём точную схему |
| **Backend → Model B** | OpenAI-compatible `/v1/chat/completions` | Ждём API ключ и спеку |
| **Frontend → Backend** | `X-User-ID` header, JSON ответы | Готово к интеграции |
| **Daemon → Model A** | HTTP POST, не наша зона | — |

---

## Данные для загрузки (CSV)

Лежат в `../data/`:
- `target_companies.csv` — 6 861 компания
- `target_groups.csv` — 4 805 групп
- `fis_face.csv` — 672 тестовые связи user↔company

> **Важно**: Справочники `countries.csv`, `regions.csv`, `industries.csv` (из `../Библиотека исследований/Выгрузки для источников/`) — **НЕ загружаются в БД бэкенда**. Они нужны только Daemon'у для разового подбора источников новостей.

**Формат**: разделитель `;`, кодировка `UTF-8 BOM`, JSON-массивы внутри ячеек (`ADDITIONAL_SECTORS`, `OWN_SECTORS`, `REGIONS` и др.).

Сидер загружает их при первой миграции (`002_seed.sql` → `internal/db/seed.go`).

---

## Документация

- `task/Альфа Хак_Новостная аналитика.md` — исходное ТЗ хакатона
- `Библиотека исследований/Пояснительная_записка_для_ML_и_backend.md` — детальное описание схемы данных
- `Библиотека исследований/Выгрузки для источников/ТЗ_подбор_новостных_источников.md` — ТЗ по подбору источников для Daemon


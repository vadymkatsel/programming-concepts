# UML-діаграми залежностей та потоків (Architecture Diagrams)

Візуальна карта того, як влаштовані залежності між слайсами на бекенді й фронтенді, що лежить всередині одного Python-слайсу та як проходить реальний запит від кліку в React до транзакції в PostgreSQL.

---

## 1. Діаграма залежностей (Frontend + Backend + DB)

> **Головне правило стрілок:** залежності завжди йдуть **згори вниз** (від зовнішньої оболонки до спільного ядра). Сусідні слайси (`defenses` ↔ `groups` або `features/defenses` ↔ `features/courses`) **не імпортують внутрішні файли одне одного**.

```mermaid
flowchart TB
    subgraph FE["Frontend: React + Vite (GitHub Pages)"]
        FE_APP["app/ (Router, Providers, AppShell)"]
        FE_PAGES["pages/ (Тонкі сторінки під URL)"]

        subgraph FE_FEATURES["features/ (Вертикальні фічі)"]
            F_AUTH["auth/"]
            F_COURSES["courses/"]
            F_DEF["defenses/"]
            F_TEACH["teacher/"]
            F_ADMIN["admin/"]
        end

        FE_SHARED["shared/ (ui, markdown, apiClient, OpenAPI types, tokens.css)"]

        FE_APP --> FE_PAGES
        FE_PAGES --> F_AUTH
        FE_PAGES --> F_COURSES
        FE_PAGES --> F_DEF
        FE_PAGES --> F_TEACH
        FE_PAGES --> F_ADMIN

        F_AUTH --> FE_SHARED
        F_COURSES --> FE_SHARED
        F_DEF --> FE_SHARED
        F_TEACH --> FE_SHARED
        F_ADMIN --> FE_SHARED
    end

    subgraph BE["Backend: FastAPI (Vercel Serverless)"]
        BE_MAIN["app/main.py (Реєстрація APIRouter)"]

        subgraph BE_MODS["app/modules/ (Вертикальні слайси)"]
            M_AUTH["auth/"]
            M_COURSES["courses/"]
            M_GROUPS["groups/"]
            M_DEF["defenses/"]
            M_ADMIN["admin/"]
            M_PB["pb_bridge/ (P1)"]
        end

        BE_CORE["app/core/ (config, psycopg3 DB pool, JWT/RBAC, errors)"]

        BE_MAIN --> M_AUTH
        BE_MAIN --> M_COURSES
        BE_MAIN --> M_GROUPS
        BE_MAIN --> M_DEF
        BE_MAIN --> M_ADMIN
        BE_MAIN --> M_PB

        M_AUTH --> BE_CORE
        M_COURSES --> BE_CORE
        M_GROUPS --> BE_CORE
        M_DEF --> BE_CORE
        M_ADMIN --> BE_CORE
        M_PB --> BE_CORE
    end

    subgraph INFRA["Зовнішня інфраструктура"]
        SUPA_AUTH["Supabase Auth (Google OAuth + JWT)"]
        SUPA_DB["Supabase PostgreSQL"]
        MOODLE["Moodle API (P1)"]
    end

    FE_SHARED -- "REST JSON + Bearer JWT" --> BE_MAIN
    FE_SHARED -- "Google Login / Refresh" --> SUPA_AUTH
    BE_CORE -- "Перевірка JWT" --> SUPA_AUTH
    BE_CORE -- "SQL (psycopg3 async)" --> SUPA_DB
    M_PB -- "HTTPS + X-Moodle-Token" --> MOODLE
```

---

## 2. Анатомія одного Python-слайсу (`modules/defenses/`)

Порівняння з C#-ментальною моделлю: замість класів-контролерів і `IService`/`IRepository` маємо 4 прості Python-модулі всередині однієї папки. Стрілки показують, хто кого викликає.

```mermaid
classDiagram
    class MainApp {
        +include_router(defenses_router)
    }

    class DefensesRouter {
        <<router.py / як Controller>>
        +get_student_sessions(user, db)
        +book_slot(session_id, body, user, db)
        +cancel_booking(booking_id, user, db)
        +create_session(body, user, db)
    }

    class DefensesSchemas {
        <<schemas.py / Pydantic DTO>>
        +BookingCreateIn
        +BookingOut
        +SessionCreateIn
        +SessionOut
    }

    class DefensesService {
        <<service.py / Бізнес-логіка>>
        +create_booking(db, user, session_id, body)
        +calculate_estimated_time(session, bookings)
        +validate_work_items(session, items)
    }

    class DefensesRepository {
        <<repository.py / Чистий SQL>>
        +lock_session_for_update(db, session_id)
        +find_lowest_free_position(db, session_id, max_students)
        +insert_booking_with_items(db, data)
        +mark_booking_cancelled(db, booking_id, student_id)
    }

    class CoreDependencies {
        <<app/core/>>
        +get_db() AsyncConnection
        +require_role(role) CurrentUser
        +AppError
    }

    MainApp --> DefensesRouter : підключає APIRouter
    DefensesRouter --> DefensesSchemas : валідує вхід і вихід
    DefensesRouter --> CoreDependencies : Depends() Auth і DB
    DefensesRouter --> DefensesService : делегує логіку
    DefensesService --> DefensesRepository : викликає SQL-запити
    DefensesService --> DefensesSchemas : формує відповідь
    DefensesRepository --> CoreDependencies : використовує AsyncConnection
```

---

## 3. Sequence Diagram: Запис студента на захист (пік 120 кліків)

Повний життєвий цикл запиту `POST /api/v1/defenses/sessions/{id}/bookings` — від кліку кнопки в браузері до атомарної транзакції в PostgreSQL і оновлення UI.

```mermaid
sequenceDiagram
    actor Student as Студент
    participant UI as React (BookingForm + TanStack Query)
    participant Router as FastAPI (defenses/router.py)
    participant Auth as core/auth (Depends)
    participant Service as defenses/service.py
    participant Repo as defenses/repository.py
    participant DB as PostgreSQL (Supabase)

    Student->>UI: Обирає роботи і тисне Записатися
    UI->>Router: POST /api/v1/defenses/sessions/{id}/bookings + Bearer JWT

    Router->>Auth: Depends(require_role("student"))
    Auth->>DB: Перевірка JWT + читання role і group_id з profiles
    DB-->>Auth: CurrentUser(id, role="student", group_id)
    Auth-->>Router: OK (або 401 / 403)

    Router->>Router: Pydantic валідує BookingCreateIn
    Router->>Service: create_booking(db, user, session_id, body)

    Service->>Repo: BEGIN TRANSACTION
    Repo->>DB: SELECT * FROM defense_sessions WHERE id = :id FOR UPDATE
    Note over DB: Блокування рядка сесії: 120 одночасних запитів стають у мікрочергу

    DB-->>Service: Дані сесії (status, max_students, max_assignments, groups)

    alt Сесія закрита / чужа група / забагато робіт / вже записаний
        Service-->>Router: raise AppError(403 / 409 / 422)
        Router-->>UI: JSON error code + message
        UI-->>Student: Показує зрозумілу причину відмови
    else Усі перевірки пройдено
        Service->>Repo: find_lowest_free_position(session_id, max_students)
        Repo->>DB: generate_series(1..max) LEFT JOIN active bookings
        DB-->>Service: queue_position (напр. 2 — найнижче вільне місце)

        Service->>Repo: insert_booking_with_items(...)
        Repo->>DB: INSERT defense_bookings + defense_booking_items + COMMIT
        DB-->>Service: Збережений запис

        Service->>Service: Розрахунок estimated_start_at
        Service-->>Router: BookingOut (Pydantic)
        Router-->>UI: 201 Created (queue_position, estimated_start_at)
        UI->>UI: TanStack Query invalidateQueries(["defenses"])
        UI-->>Student: Показує місце #2, ~час і кнопку Google Calendar
    end
```

---

## 4. Sequence Diagram: Відкриття уроку курсу і запуск Pyodide

Показує, чому **90% навантаження не б'є по бекенду і БД**: важкий контент + Python-інтерпретатор працюють на стороні клієнта (GitHub Pages + WebAssembly).

```mermaid
sequenceDiagram
    actor Student as Студент
    participant UI as React (CoursePage)
    participant GH as GitHub Pages (Static CDN)
    participant API as FastAPI (courses/router.py)
    participant DB as PostgreSQL
    participant Pyodide as Browser WebAssembly (Pyodide)

    Student->>UI: Відкриває /courses/be/for-loops
    par Паралельне завантаження
        UI->>GH: Завантажує статичний бандл модуля (.md)
        GH-->>UI: Контент уроку (кешується браузером)
    and
        UI->>API: GET /api/v1/courses/be/modules
        API->>DB: SELECT порядок і видимість модулів
        DB-->>API: Легкий JSON-список (кілька КБ)
        API-->>UI: Сайдбар (кешується TanStack Query)
    end

    UI-->>Student: Миттєвий рендер: Callouts, Tabsets, Mermaid, код

    Note over Student,Pyodide: Pyodide ще НЕ завантажений (0 МБ зайвого трафіку)

    Student->>UI: Клікає Run у кодовій клітинці
    UI->>Pyodide: Lazy-ініціалізація Python WASM (1 раз на сесію)
    Pyodide-->>UI: stdout / графік / помилка
    UI-->>Student: Виводить результат прямо під клітинкою
```

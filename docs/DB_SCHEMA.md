# Database Schema & Data Model (PostgreSQL / Supabase)

Схема приведена до 3-ї нормальної форми (3NF).  
Ключові доменні принципи:
- **Чітке розмежування «Контент курсу» vs «Потік (`streams`)»:**
  - Навчальний контент (`.md` у GitHub: `be`, `ebd`, `math`) живе незалежно; у БД таблиця `course_modules` зберігає лише порядок та видимість модулів за `content_slug`.
  - **Потік (`streams`, напр. `BE 2026-fall`, `Math 2026-fall`)** — це організаційний контейнер вищого рівня для **груп**, **робіт потоку (`stream_assignments` з їхніми `moodle_assignment_id` конкретного семестру!)** та **сесій захисту**, який `superadmin` створює й архівує на семестр, не зачіпаючи сам контент.
- **Потік → Групи ↔ Викладачі**, **1 Студент → 1 Група** (`profiles.group_id`).
- **Модель «Паспортний стіл» (1 робота = 1 тікет у черзі):** кожен рядок у `defense_bookings` відповідає рівно **одному асайменту** з `stream_assignments` та займає рівно **одне місце `queue_position`**. Поля `status` і `grade` на `defense_bookings` одразу закривають і викладацьку таблицю, і студентський перелік робіт із оцінками (`P1-06`) без жодних додаткових таблиць.

---

## 1. ER-діаграма (Ядро P0)

*(Таблиці P1/P2 — `course_modules`, `teacher_moodle_credentials`, `student_module_progress`, `student_task_attempts` — винесені нижче окремо, щоб не засмічувати схему ядра).*

```mermaid
erDiagram
    streams ||--o{ groups : contains
    streams ||--o{ stream_assignments : defines
    streams ||--o{ defense_sessions : hosts

    groups ||--o{ profiles : "student (1:N)"
    groups ||--o{ teacher_groups : has_teachers
    profiles ||--o{ teacher_groups : "teaches (M:N)"

    groups ||--o{ defense_session_groups : allowed_in
    defense_sessions ||--o{ defense_session_groups : targets
    profiles ||--o{ defense_sessions : creates

    defense_sessions ||--o{ defense_bookings : has_tickets
    profiles ||--o{ defense_bookings : books
    stream_assignments ||--o{ defense_bookings : defended_in
```

---

## 2. Таблиці ядра (P0 + P1)

### 2.1. Типи (ENUMs)
```sql
CREATE TYPE user_role AS ENUM ('student', 'teacher', 'superadmin');
CREATE TYPE defense_session_status AS ENUM ('draft', 'open', 'closed');
CREATE TYPE defense_booking_status AS ENUM (
    'active',     -- студент стоїть у черзі
    'completed',  -- роботу захищено (блокує повторний запис на цей assignment)
    'failed',     -- не захистив / не з'явився (дозволяє записатись повторно в іншій сесії)
    'cancelled'   -- студент сам вийшов із черги (звільняє queue_position для нових записів)
);
```

### 2.2. Метадані контенту (`course_modules`)
Тексти модулів живуть у GitHub (`content/courses/{be,ebd,math}/...`). У БД лежать лише порядок і видимість модулів, прив'язані до `content_slug` (архівування потоків їх не чіпає).

```sql
CREATE TABLE course_modules (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    content_slug  TEXT NOT NULL,                 -- 'be', 'ebd', 'math'
    slug          TEXT NOT NULL,                 -- напр. 'loops/for-loops-ps'
    section_title TEXT NOT NULL DEFAULT '',
    title         TEXT NOT NULL,
    file_path     TEXT NOT NULL,                 -- шлях у GitHub repo
    order_index   INT NOT NULL DEFAULT 0,
    is_visible    BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (content_slug, slug)
);

CREATE INDEX idx_course_modules_slug_order
    ON course_modules (content_slug, order_index);
```

### 2.3. Потоки, довідник робіт потоку та групи (`streams`, `stream_assignments`, `groups`)
Прив'язка `stream_assignments` саме до `stream_id` гарантує, що в новому семестрі нові `moodle_assignment_id` та нові здачі не конфліктують з архівними потоками.

```sql
CREATE TABLE streams (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code             TEXT NOT NULL UNIQUE,          -- напр. 'BE-2026F', 'MATH-2026F'
    name             TEXT NOT NULL,                 -- напр. 'Бізнес Економіка (Осінь 2026)'
    academic_term    TEXT NOT NULL,                 -- напр. '2026-fall'
    content_slug     TEXT,                          -- опційна прив'язка до контенту ('be' | 'ebd' | 'math')
    moodle_course_id INT CHECK (moodle_course_id IS NULL OR moodle_course_id > 0), -- опційна 1:1 прив'язка до курсу Moodle
    is_archived      BOOLEAN NOT NULL DEFAULT FALSE,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Довідник робіт конкретного потоку (з прив'язкою до Moodle assign ID цього семестру)
CREATE TABLE stream_assignments (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stream_id            UUID NOT NULL REFERENCES streams(id) ON DELETE CASCADE,
    work_type            TEXT NOT NULL DEFAULT 'Практика', -- 'Практика', 'Домашка', 'Проєкт'
    title                TEXT NOT NULL,                    -- напр. 'Практична №1: Змінні'
    moodle_assignment_id INT,                              -- опційний ID assign у Moodle (для P1 сабмітів і оцінок)
    max_grade            NUMERIC(6,2) NOT NULL DEFAULT 100.00,
    sort_order           INT NOT NULL DEFAULT 0,
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (stream_id, title)
);

CREATE INDEX idx_stream_assignments_stream
    ON stream_assignments (stream_id, is_active, sort_order);

CREATE TABLE groups (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stream_id  UUID NOT NULL REFERENCES streams(id) ON DELETE RESTRICT,
    name       TEXT NOT NULL,                    -- напр. 'BE-1', 'BE-2', 'Math-1'
    is_active  BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (stream_id, name)
);
```

### 2.4. Профілі, зв'язка викладачів із групами та Moodle CSV передпризначення

```sql
CREATE TABLE profiles (
    id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email       TEXT NOT NULL UNIQUE,
    full_name   TEXT NOT NULL DEFAULT '',
    avatar_url  TEXT,
    role        user_role NOT NULL DEFAULT 'student',
    group_id    UUID REFERENCES groups(id) ON DELETE SET NULL, -- 1 студент = 1 група (рідкісні винятки редагує superadmin)
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_profiles_role ON profiles (role);
CREATE INDEX idx_profiles_group ON profiles (group_id);

CREATE TABLE teacher_groups (
    teacher_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    group_id   UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (teacher_id, group_id)
);

CREATE TABLE allowed_emails (
    email      TEXT PRIMARY KEY,
    note       TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE preassigned_students (
    email       TEXT PRIMARY KEY,                -- lower(trim(email))
    full_name   TEXT DEFAULT '',
    group_id    UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    imported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 2.5. Сесії захисту та тікети черги (`defense_sessions`, `defense_session_groups`, `defense_bookings`)

```sql
CREATE TABLE defense_sessions (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id              UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    stream_id               UUID NOT NULL REFERENCES streams(id) ON DELETE RESTRICT,
    title                   TEXT NOT NULL,
    description             TEXT NOT NULL DEFAULT '',
    location_or_link        TEXT NOT NULL DEFAULT '', -- Zoom URL або аудиторія
    starts_at               TIMESTAMPTZ NOT NULL,
    ends_at                 TIMESTAMPTZ NOT NULL,
    avg_duration_min        INT NOT NULL CHECK (avg_duration_min BETWEEN 1 AND 120), -- середній час на 1 РОБОТУ (1 тікет)
    max_tickets             INT NOT NULL CHECK (max_tickets BETWEEN 1 AND 300),      -- загальна місткість сесії у тікетах
    max_tickets_per_student INT NOT NULL DEFAULT 2 CHECK (max_tickets_per_student BETWEEN 1 AND 10), -- валідується в домені беку
    status                  defense_session_status NOT NULL DEFAULT 'draft',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (ends_at > starts_at)
);

CREATE INDEX idx_defense_sessions_teacher_status
    ON defense_sessions (teacher_id, status, starts_at);

CREATE TABLE defense_session_groups (
    session_id UUID NOT NULL REFERENCES defense_sessions(id) ON DELETE CASCADE,
    group_id   UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    PRIMARY KEY (session_id, group_id)
);

CREATE INDEX idx_defense_session_groups_group
    ON defense_session_groups (group_id);

-- 1 рядок = 1 тікет у черзі на 1 конкретну роботу
CREATE TABLE defense_bookings (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id     UUID NOT NULL REFERENCES defense_sessions(id) ON DELETE CASCADE,
    student_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    assignment_id  UUID NOT NULL REFERENCES stream_assignments(id) ON DELETE RESTRICT,
    queue_position INT NOT NULL CHECK (queue_position >= 1),
    status         defense_booking_status NOT NULL DEFAULT 'active',
    grade          NUMERIC(6,2),                 -- заповнюється при виставленні оцінки (P1 Moodle push або локально; показується студенту в P1-06)
    graded_at      TIMESTAMPTZ,
    teacher_note   TEXT NOT NULL DEFAULT '',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    cancelled_at   TIMESTAMPTZ,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1) Позиція в черзі зайнята для всіх нескасованих тікетів (active, completed, failed).
-- Тільки 'cancelled' звільняє queue_position для наступного студента!
CREATE UNIQUE INDEX uq_occupied_queue_position
    ON defense_bookings (session_id, queue_position)
    WHERE status <> 'cancelled';

-- 2) Студент не може ні двічі стояти в черзі на той самий асаймент, ні записатися на вже захищений ('completed').
-- Якщо статус 'cancelled' або 'failed' — студент може записатися повторно.
CREATE UNIQUE INDEX uq_student_assignment_active_or_completed
    ON defense_bookings (student_id, assignment_id)
    WHERE status IN ('active', 'completed');

CREATE INDEX idx_defense_bookings_student
    ON defense_bookings (student_id, status);

CREATE INDEX idx_defense_bookings_session_pos
    ON defense_bookings (session_id, queue_position)
    WHERE status <> 'cancelled';
```

---

## 3. Таблиці майбутніх фаз (P1 / P2)

### 3.1. Опційне зашифроване зберігання Moodle-токена та стан синхронізації (P1, `003_moodle_p1.sql`)
```sql
CREATE TABLE teacher_moodle_credentials (
    teacher_id          UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    encrypted_token     TEXT NOT NULL,               -- Fernet (AES-128-CBC + HMAC-SHA256), ключ у Env
    consent_version     TEXT NOT NULL DEFAULT 'v1' CHECK (char_length(consent_version) <= 20),
    consent_accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Ізольований 1:1 стан синхронізації оцінки з Moodle (defense_bookings лишається 3NF)
CREATE TABLE defense_booking_moodle_sync (
    booking_id   UUID PRIMARY KEY REFERENCES defense_bookings(id) ON DELETE CASCADE,
    synced_grade NUMERIC(6,2) NOT NULL,
    synced_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
```
*(Обидві таблиці мають увімкнений RLS із default-deny для прямих клієнтських запитів.)*

### 3.2. Прогрес та аналітика студентів (P2)
```sql
CREATE TABLE student_module_progress (
    student_id   UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    module_id    UUID NOT NULL REFERENCES course_modules(id) ON DELETE CASCADE,
    is_completed BOOLEAN NOT NULL DEFAULT TRUE,
    completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (student_id, module_id)
);

CREATE TABLE student_task_attempts (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id        UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    module_id         UUID NOT NULL REFERENCES course_modules(id) ON DELETE CASCADE,
    task_key          TEXT NOT NULL,
    passed            BOOLEAN NOT NULL DEFAULT FALSE,
    attempts_count    INT NOT NULL DEFAULT 1,
    last_submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (student_id, module_id, task_key)
);
```

---

## 4. Критичні правила цілісності та RLS

1. **Усі мутації йдуть через FastAPI** (підключення до Postgres через Supabase PgBouncer Transaction Mode — порт `6543`).
2. **Row Level Security (RLS):** увімкнено на всіх таблицях із політикою default-deny для прямих клієнтських запитів, щоб студент не міг прочитати чужу чергу чи підмінити `queue_position` в обхід FastAPI.
3. **Доменна перевірка при реєстрації:** тригер на `auth.users` відхиляє створення профілю, якщо `lower(email)` не закінчується на `@kse.org.ua` і відсутній у `allowed_emails`.
4. **Автопідв'язка з CSV:** той самий тригер при першому вході студента перевіряє `preassigned_students` за `lower(email)` і копіює `group_id` у `profiles`.

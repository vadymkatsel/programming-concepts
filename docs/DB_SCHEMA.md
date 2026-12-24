# Database Schema & Data Model (PostgreSQL / Supabase)

Схема приведена до 3-ї нормальної форми (3NF).  
Ключові доменні принципи:
- **Курс → Групи ↔ Викладачі**, **1 Студент → 1 Група** (`profiles.group_id`).
- **Модель «Паспортний стіл» (1 робота = 1 тікет у черзі):** кожен запис у `defense_bookings` відповідає рівно **одному асайменту** з довідника `course_assignments` та займає рівно **одне місце `queue_position`**. Якщо студент на фронті обирає 2 роботи за раз, бекенд в одній транзакції створює 2 окремі рядки-тікети.

---

## 1. ER-діаграма

```mermaid
erDiagram
    courses ||--o{ course_modules : has
    courses ||--o{ course_assignments : defines
    courses ||--o{ groups : has
    groups ||--o{ profiles : contains_students
    groups }o--o{ profiles : teacher_groups
    groups }o--o{ defense_sessions : defense_session_groups
    profiles ||--o{ defense_sessions : creates_as_teacher
    defense_sessions ||--o{ defense_bookings : has_tickets
    profiles ||--o{ defense_bookings : books_as_student
    course_assignments ||--o{ defense_bookings : defended_in
    profiles ||--o{ student_module_progress : tracks_P2
    course_modules ||--o{ student_module_progress : tracked_in_P2
    profiles ||--o{ student_task_attempts : solves_P2
    course_modules ||--o{ student_task_attempts : has_tasks_P2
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

### 2.2. Курси, модулі та довідник асайментів (`courses`, `course_modules`, `course_assignments`)
Тексти модулів живуть у GitHub (`content/courses/...`); у БД зберігаються порядок/видимість модулів та канонічний список робіт (`course_assignments`) з опційною прив'язкою до ID завдання в Moodle.

```sql
CREATE TABLE courses (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug         TEXT NOT NULL UNIQUE,           -- 'be', 'ebd', 'math'
    title        TEXT NOT NULL,
    description  TEXT NOT NULL DEFAULT '',
    is_published BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order   INT NOT NULL DEFAULT 0,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE course_modules (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id     UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    slug          TEXT NOT NULL,                 -- напр. 'loops/for-loops-ps'
    section_title TEXT NOT NULL DEFAULT '',
    title         TEXT NOT NULL,
    file_path     TEXT NOT NULL,                 -- шлях у GitHub repo
    order_index   INT NOT NULL DEFAULT 0,
    is_visible    BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (course_id, slug)
);

CREATE INDEX idx_course_modules_course_order
    ON course_modules (course_id, order_index);

-- Довідник робіт курсу (щоб уникати вільного тексту типу "пр1" vs "Практична №1")
CREATE TABLE course_assignments (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id            UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    work_type            TEXT NOT NULL DEFAULT 'Практика', -- 'Практика', 'Домашка', 'Проєкт'
    title                TEXT NOT NULL,                    -- напр. 'Практична №1: Змінні'
    moodle_assignment_id INT,                              -- опційний ID assign у Moodle (для P1 сабмітів і оцінок)
    max_grade            NUMERIC(6,2) NOT NULL DEFAULT 100.00,
    sort_order           INT NOT NULL DEFAULT 0,
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (course_id, title)
);

CREATE INDEX idx_course_assignments_course
    ON course_assignments (course_id, is_active, sort_order);
```

### 2.3. Групи, профілі та передпризначення з CSV (`groups`, `profiles`, `teacher_groups`, `preassigned_students`)

```sql
CREATE TABLE groups (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id     UUID NOT NULL REFERENCES courses(id) ON DELETE RESTRICT,
    name          TEXT NOT NULL,                 -- напр. 'BE-1', 'BE-2', 'Math-1'
    academic_term TEXT NOT NULL,                 -- напр. '2026-fall'
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (course_id, name, academic_term)
);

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

### 2.4. Сесії захисту та тікети черги (`defense_sessions`, `defense_session_groups`, `defense_bookings`)

```sql
CREATE TABLE defense_sessions (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id              UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    course_id               UUID NOT NULL REFERENCES courses(id) ON DELETE RESTRICT,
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
    assignment_id  UUID NOT NULL REFERENCES course_assignments(id) ON DELETE RESTRICT,
    queue_position INT NOT NULL CHECK (queue_position >= 1),
    status         defense_booking_status NOT NULL DEFAULT 'active',
    grade          NUMERIC(6,2),                 -- опційно заповнюється при виставленні оцінки (P1 Moodle push або локально)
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

> **Чому ліміт `max_tickets_per_student` (напр. до 2 робіт у сесії) перевіряється в домені бекенду, а не unique-індексом БД:**  
> У БД один студент *може* мати кілька активних рядків у межах однієї `session_id` (бо це різні `assignment_id`). Точну кількість дозволених тікетів на студента (`max_tickets_per_student`) перевіряє `defenses/service.py` всередині `SELECT ... FOR UPDATE` транзакції — це робить констрейнт гнучко налаштовуваним для кожної сесії окремо.

---

## 3. Таблиці майбутніх фаз (P1 / P2)

### 3.1. Опційне зашифроване зберігання Moodle-токена (P1, тільки за явної opt-in згоди)
```sql
CREATE TABLE teacher_moodle_credentials (
    teacher_id          UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    encrypted_token     TEXT NOT NULL,               -- AES-256-GCM / Fernet, ключ у Vercel Env
    consent_version     TEXT NOT NULL DEFAULT 'v1',  -- версія тексту згоди/дисклеймера
    consent_accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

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

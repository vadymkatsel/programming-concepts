# Database Schema & Data Model (PostgreSQL / Supabase)

Схема приведена до 3-ї нормальної форми (3NF). Ключова доменна зв'язка: **Курс → Групи ↔ Викладачі**, **Студент → Група**, **Сесія захисту ↔ Групи викладача**.

---

## 1. ER-діаграма

```mermaid
erDiagram
    courses ||--o{ course_modules : has
    courses ||--o{ groups : has
    groups ||--o{ profiles : contains_students
    groups }o--o{ profiles : teacher_groups
    groups }o--o{ defense_sessions : defense_session_groups
    profiles ||--o{ defense_sessions : creates_as_teacher
    defense_sessions ||--o{ defense_bookings : has
    profiles ||--o{ defense_bookings : books_as_student
    defense_bookings ||--|{ defense_booking_items : declares
    profiles ||--o{ student_module_progress : tracks_P2
    course_modules ||--o{ student_module_progress : tracked_in_P2
    profiles ||--o{ student_task_attempts : solves_P2
    course_modules ||--o{ student_task_attempts : has_tasks_P2
```

---

## 2. Таблиці ядра (MVP + P1)

### 2.1. Типи (ENUMs)
```sql
CREATE TYPE user_role AS ENUM ('student', 'teacher', 'superadmin');
CREATE TYPE defense_session_status AS ENUM ('draft', 'open', 'closed');
CREATE TYPE defense_booking_status AS ENUM ('active', 'cancelled');
```

### 2.2. Курси та модулі (`courses`, `course_modules`)
Сам текст модулів зберігається у GitHub (`content/courses/...`), у БД лежать лише метадані порядку та видимості.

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
    section_title TEXT NOT NULL DEFAULT '',      -- назва секції в сайдбарі
    title         TEXT NOT NULL,
    file_path     TEXT NOT NULL,                 -- шлях у GitHub repo
    order_index   INT NOT NULL DEFAULT 0,
    is_visible    BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (course_id, slug)
);

CREATE INDEX idx_course_modules_course_order
    ON course_modules (course_id, order_index);
```

### 2.3. Групи, профілі та зв'язки (`groups`, `profiles`, `teacher_groups`, `preassigned_students`)
- `profiles.id` посилається 1-до-1 на `auth.users(id)` у Supabase Auth.
- `preassigned_students` забезпечує безшовний **batch CSV імпорт із Moodle** до того, як студенти вперше залогіняться: щойно студент логіниться, тригер/бекенд знаходить його email у `preassigned_students` і автоматично проставляє `profiles.group_id`.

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
    group_id    UUID REFERENCES groups(id) ON DELETE SET NULL, -- заповнюється для student
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_profiles_role ON profiles (role);
CREATE INDEX idx_profiles_group ON profiles (group_id);

-- M:N зв'язка: які групи веде викладач
CREATE TABLE teacher_groups (
    teacher_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    group_id   UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (teacher_id, group_id)
);

-- Whitelist окремих email-ів поза основним доменом (@kse.org.ua)
CREATE TABLE allowed_emails (
    email      TEXT PRIMARY KEY,
    note       TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Передпризначення студентів до груп із Moodle CSV (до першого логіну)
CREATE TABLE preassigned_students (
    email      TEXT PRIMARY KEY,                 -- зберігати у lower(trim(email))
    full_name  TEXT DEFAULT '',
    group_id   UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    imported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 2.4. Сесії захисту та черги (`defense_sessions`, `defense_session_groups`, `defense_bookings`, `defense_booking_items`)

```sql
CREATE TABLE defense_sessions (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id                  UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    title                       TEXT NOT NULL,
    description                 TEXT NOT NULL DEFAULT '',
    location_or_link            TEXT NOT NULL DEFAULT '', -- Zoom URL або аудиторія
    starts_at                   TIMESTAMPTZ NOT NULL,
    ends_at                     TIMESTAMPTZ NOT NULL,
    avg_duration_min            INT NOT NULL CHECK (avg_duration_min BETWEEN 1 AND 120),
    max_students                INT NOT NULL CHECK (max_students BETWEEN 1 AND 200),
    max_assignments_per_booking INT NOT NULL DEFAULT 1 CHECK (max_assignments_per_booking BETWEEN 1 AND 10),
    allowed_work_types          TEXT[] NOT NULL DEFAULT ARRAY['Практика'],
    status                      defense_session_status NOT NULL DEFAULT 'draft',
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (ends_at > starts_at)
);

CREATE INDEX idx_defense_sessions_teacher_status
    ON defense_sessions (teacher_id, status, starts_at);

-- Які групи мають доступ до цієї сесії
CREATE TABLE defense_session_groups (
    session_id UUID NOT NULL REFERENCES defense_sessions(id) ON DELETE CASCADE,
    group_id   UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    PRIMARY KEY (session_id, group_id)
);

CREATE INDEX idx_defense_session_groups_group
    ON defense_session_groups (group_id);

-- Записи студентів у чергу
CREATE TABLE defense_bookings (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id     UUID NOT NULL REFERENCES defense_sessions(id) ON DELETE CASCADE,
    student_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    queue_position INT NOT NULL CHECK (queue_position >= 1),
    status         defense_booking_status NOT NULL DEFAULT 'active',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    cancelled_at   TIMESTAMPTZ
);

-- Гарантія: 1 активний запис на студента в межах сесії
CREATE UNIQUE INDEX uq_active_booking_per_student
    ON defense_bookings (session_id, student_id)
    WHERE status = 'active';

-- Гарантія: жодних дублів місця в черзі навіть при 120 одночасних запитах
CREATE UNIQUE INDEX uq_active_queue_position
    ON defense_bookings (session_id, queue_position)
    WHERE status = 'active';

CREATE INDEX idx_defense_bookings_student
    ON defense_bookings (student_id, status);

-- Роботи, які студент планує захищати всередині одного запису
CREATE TABLE defense_booking_items (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES defense_bookings(id) ON DELETE CASCADE,
    work_type  TEXT NOT NULL,                    -- має входити в session.allowed_work_types
    work_label TEXT NOT NULL                     -- напр. 'Практична №4: Цикли'
);

CREATE INDEX idx_defense_booking_items_booking
    ON defense_booking_items (booking_id);
```

---

## 3. Таблиці майбутніх фаз (P1 / P2)

### 3.1. Опційне зашифроване зберігання Moodle-токена (P1, якщо увімкнено «Запам'ятати»)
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
    task_key          TEXT NOT NULL,             -- унікальний id задачі всередині модуля
    passed            BOOLEAN NOT NULL DEFAULT FALSE,
    attempts_count    INT NOT NULL DEFAULT 1,
    last_submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (student_id, module_id, task_key)
);
```

---

## 4. Критичні правила цілісності та RLS

1. **Усі мутації йдуть через FastAPI** (який підключається до Postgres із service role / connection pooler у Transaction Mode — порт `6543` у Supabase PgBouncer).
2. **Row Level Security (RLS):** увімкнено на всіх таблицях у Supabase із політикою default-deny для `anon`/`authenticated` прямих запитів через PostgREST, щоб клієнт не міг обійти бізнес-логіку FastAPI (наприклад, записатись у закриту сесію або підмінити `queue_position`).
3. **Доменна перевірка при реєстрації:** Postgres-тригер на `auth.users` відхиляє створення профілю, якщо `lower(email)` не закінчується на `@kse.org.ua` і не присутній у `allowed_emails`.
4. **Автопідв'язка з CSV:** той самий тригер при першому вході студента перевіряє `preassigned_students` за `lower(email)` і копіює `group_id` у `profiles`.

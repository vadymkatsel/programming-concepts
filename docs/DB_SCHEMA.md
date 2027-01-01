# Database Schema & Data Model (PostgreSQL / Supabase)

Схема приведена до 3-ї нормальної форми (3NF) і синхронізована з міграціями `supabase/migrations/001_initial_schema.sql` — `004_batch1_hardening.sql`.

Ключові доменні принципи:
- **Чітке розмежування «Контент курсу» vs «Потік (`streams`)»:**
  - Навчальний контент (`.md` у GitHub: `be`, `ebd`, `math`) живе незалежно; у БД таблиця `public.course_modules` зберігає sparse-оверрайди порядку та видимості модулів за `content_slug` (окремої таблиці `course_module_overrides` у міграціях немає).
  - **Потік (`streams`, напр. `BE 2026-fall`, `Math 2026-fall`)** — організаційний контейнер вищого рівня для **груп**, **робіт потоку (`stream_assignments` з їхніми `moodle_assignment_id` конкретного семестру)** та **сесій захисту**, який `superadmin` створює й архівує на семестр, не зачіпаючи сам контент.
- **Потік → Групи ↔ Викладачі**, **1 Студент → 1 Група** (`profiles.group_id`).
- **Модель «Паспортний стіл» (1 робота = 1 тікет у черзі):** кожен рядок у `defense_bookings` відповідає рівно **одному асайменту** з `stream_assignments` та займає рівно **одне місце `queue_position`**. Поля `status` і `grade` на `defense_bookings` одночасно закривають і викладацьку таблицю, і студентський перелік робіт із оцінками (`P1-06`). Стан синхронізації з Moodle ізольовано у 1:1 таблиці `defense_booking_moodle_sync`.

---

## 1. ER-діаграма (Реалізовані таблиці: P0 + P1)

```mermaid
erDiagram
    streams ||--o{ groups : contains
    streams ||--o{ stream_assignments : defines
    streams ||--o{ defense_sessions : hosts

    groups ||--o{ profiles : "student (1:N)"
    groups ||--o{ preassigned_students : preassigns
    groups ||--o{ teacher_groups : has_teachers
    profiles ||--o{ teacher_groups : "teaches (M:N)"
    profiles ||--o| teacher_moodle_credentials : "vault (1:0..1)"

    groups ||--o{ defense_session_groups : allowed_in
    defense_sessions ||--o{ defense_session_groups : targets
    profiles ||--o{ defense_sessions : creates

    defense_sessions ||--o{ defense_bookings : has_tickets
    profiles ||--o{ defense_bookings : books
    stream_assignments ||--o{ defense_bookings : defended_in
    defense_bookings ||--o| defense_booking_moodle_sync : "moodle_sync (1:0..1)"
```

---

## 2. Реалізовані таблиці (`001`–`004`)

### 2.1. Типи (ENUMs) та спільна тригер-функція
```sql
CREATE TYPE user_role AS ENUM ('student', 'teacher', 'superadmin');

CREATE TYPE defense_session_status AS ENUM ('draft', 'open', 'closed');

CREATE TYPE defense_booking_status AS ENUM (
    'active',     -- студент стоїть у черзі
    'completed',  -- роботу захищено (блокує повторний запис на цей assignment)
    'failed',     -- не захистив / не з'явився (дозволяє записатись повторно в іншій сесії)
    'cancelled'   -- студент сам вийшов із черги (звільняє queue_position для нових записів)
);

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;
```

### 2.2. Sparse-оверрайди контенту (`public.course_modules`, `001`)
Тексти модулів живуть у GitHub (`content/courses/{slug}/...`). У БД `course_modules` використовується як таблиця sparse-оверрайдів порядку та видимості модулів (прив'язана до `content_slug`; архівування потоків її не чіпає).

```sql
CREATE TABLE public.course_modules (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    content_slug  TEXT NOT NULL CHECK (char_length(content_slug) <= 50),
    slug          TEXT NOT NULL CHECK (char_length(slug) <= 200),
    section_title TEXT NOT NULL DEFAULT '' CHECK (char_length(section_title) <= 200),
    title         TEXT NOT NULL CHECK (char_length(title) <= 250),
    file_path     TEXT NOT NULL CHECK (char_length(file_path) <= 500),
    order_index   INT NOT NULL DEFAULT 0,
    is_visible    BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (content_slug, slug)
);

CREATE INDEX idx_course_modules_slug_order
    ON public.course_modules (content_slug, order_index);

-- Trigger: trg_course_modules_updated_at -> public.set_updated_at()
```

### 2.3. Потоки, роботи потоку та групи (`public.streams`, `public.stream_assignments`, `public.groups`)

```sql
CREATE TABLE public.streams (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code             TEXT NOT NULL UNIQUE CHECK (char_length(code) <= 50),
    name             TEXT NOT NULL CHECK (char_length(name) <= 200),
    academic_term    TEXT NOT NULL CHECK (char_length(academic_term) <= 50),
    content_slug     TEXT CHECK (content_slug IS NULL OR char_length(content_slug) <= 50),
    moodle_course_id INT CHECK (moodle_course_id IS NULL OR moodle_course_id > 0), -- migration 003
    is_archived      BOOLEAN NOT NULL DEFAULT FALSE,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.stream_assignments (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stream_id            UUID NOT NULL REFERENCES public.streams(id) ON DELETE CASCADE,
    work_type            TEXT NOT NULL DEFAULT 'Практика' CHECK (char_length(work_type) <= 50),
    title                TEXT NOT NULL CHECK (char_length(title) <= 250),
    moodle_assignment_id INT,
    max_grade            NUMERIC(6,2) NOT NULL DEFAULT 100.00,
    sort_order           INT NOT NULL DEFAULT 0,
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (stream_id, title)
);

CREATE INDEX idx_stream_assignments_stream
    ON public.stream_assignments (stream_id, is_active, sort_order);

-- Migration 004: однакові moodle_assignment_id заборонено дублювати в межах одного потоку
CREATE UNIQUE INDEX uq_stream_assignments_stream_moodle
    ON public.stream_assignments (stream_id, moodle_assignment_id)
    WHERE moodle_assignment_id IS NOT NULL;

CREATE TABLE public.groups (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stream_id  UUID NOT NULL REFERENCES public.streams(id) ON DELETE RESTRICT,
    name       TEXT NOT NULL CHECK (char_length(name) <= 100),
    is_active  BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (stream_id, name)
);

CREATE INDEX idx_groups_stream ON public.groups (stream_id, is_active);

-- Migration 002: case-insensitive унікальність назви групи в межах потоку
CREATE UNIQUE INDEX idx_groups_stream_lower_name
    ON public.groups (stream_id, lower(trim(name)));
```

> **Примітка про default `work_type`:** на рівні БД (`001_initial_schema.sql`) колонка має `DEFAULT 'Практика'`, тоді як у Pydantic-схемах запитів (`StreamAssignmentCreateRequest`, `MoodleAssignmentSyncItem`) дефолт — `'Assignment'`.

### 2.4. Профілі, викладачі-групи, білий список та CSV-передпризначення

```sql
CREATE TABLE public.profiles (
    id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email       TEXT NOT NULL UNIQUE CHECK (char_length(email) <= 254),
    full_name   TEXT NOT NULL DEFAULT '' CHECK (char_length(full_name) <= 200),
    avatar_url  TEXT CHECK (avatar_url IS NULL OR char_length(avatar_url) <= 1000),
    role        user_role NOT NULL DEFAULT 'student',
    group_id    UUID REFERENCES public.groups(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_profiles_role ON public.profiles (role);
CREATE INDEX idx_profiles_group ON public.profiles (group_id);
CREATE INDEX idx_profiles_email_norm ON public.profiles (lower(trim(email))); -- migration 002
-- Trigger: trg_profiles_updated_at -> public.set_updated_at()

CREATE TABLE public.teacher_groups (
    teacher_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    group_id   UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (teacher_id, group_id)
);

CREATE TABLE public.allowed_emails (
    email      TEXT PRIMARY KEY CHECK (char_length(email) <= 254),
    note       TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_allowed_emails_norm ON public.allowed_emails (lower(trim(email))); -- migration 002

CREATE TABLE public.preassigned_students (
    email       TEXT PRIMARY KEY CHECK (char_length(email) <= 254),
    full_name   TEXT NOT NULL DEFAULT '' CHECK (char_length(full_name) <= 200),
    group_id    UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
    imported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_preassigned_email_norm ON public.preassigned_students (lower(trim(email))); -- migration 002
CREATE INDEX idx_preassigned_group ON public.preassigned_students (group_id);               -- migration 002
```

### 2.5. Сесії захисту та тікети черги (`defense_sessions`, `defense_session_groups`, `defense_bookings`)

```sql
CREATE TABLE public.defense_sessions (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id              UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    stream_id               UUID NOT NULL REFERENCES public.streams(id) ON DELETE RESTRICT,
    title                   TEXT NOT NULL CHECK (char_length(title) <= 250),
    description             TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
    location_or_link        TEXT NOT NULL DEFAULT '' CHECK (char_length(location_or_link) <= 500),
    starts_at               TIMESTAMPTZ NOT NULL,
    ends_at                 TIMESTAMPTZ NOT NULL,
    avg_duration_min        INT NOT NULL CHECK (avg_duration_min BETWEEN 1 AND 120),
    max_tickets             INT NOT NULL CHECK (max_tickets BETWEEN 1 AND 300),
    max_tickets_per_student INT NOT NULL DEFAULT 2 CHECK (max_tickets_per_student BETWEEN 1 AND 10),
    status                  defense_session_status NOT NULL DEFAULT 'draft',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (ends_at > starts_at)
);

CREATE INDEX idx_defense_sessions_teacher_status
    ON public.defense_sessions (teacher_id, status, starts_at);
-- Trigger: trg_defense_sessions_updated_at -> public.set_updated_at()

CREATE TABLE public.defense_session_groups (
    session_id UUID NOT NULL REFERENCES public.defense_sessions(id) ON DELETE CASCADE,
    group_id   UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
    PRIMARY KEY (session_id, group_id)
);

CREATE INDEX idx_defense_session_groups_group
    ON public.defense_session_groups (group_id);

CREATE TABLE public.defense_bookings (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id     UUID NOT NULL REFERENCES public.defense_sessions(id) ON DELETE CASCADE,
    student_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    assignment_id  UUID NOT NULL REFERENCES public.stream_assignments(id) ON DELETE RESTRICT,
    queue_position INT NOT NULL CHECK (queue_position >= 1),
    status         defense_booking_status NOT NULL DEFAULT 'active',
    grade          NUMERIC(6,2),
    graded_at      TIMESTAMPTZ,
    teacher_note   TEXT NOT NULL DEFAULT '' CHECK (char_length(teacher_note) <= 1000),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    cancelled_at   TIMESTAMPTZ,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Позиція в черзі зайнята для всіх нескасованих тікетів (active, completed, failed).
-- Тільки 'cancelled' звільняє queue_position для нового запису.
CREATE UNIQUE INDEX uq_occupied_queue_position
    ON public.defense_bookings (session_id, queue_position)
    WHERE status <> 'cancelled';

-- Студент не може мати дві active-броні чи повторно записатися на completed-роботу.
CREATE UNIQUE INDEX uq_student_assignment_active_or_completed
    ON public.defense_bookings (student_id, assignment_id)
    WHERE status IN ('active', 'completed');

CREATE INDEX idx_defense_bookings_student
    ON public.defense_bookings (student_id, status);

CREATE INDEX idx_defense_bookings_session_pos
    ON public.defense_bookings (session_id, queue_position)
    WHERE status <> 'cancelled';
-- Trigger: trg_defense_bookings_updated_at -> public.set_updated_at()
```

### 2.6. Moodle-інтеграція (`003_moodle_p1.sql`)

```sql
-- Опційне зашифроване зберігання Moodle-токенів (Fernet, ключ у Env) після opt-in згоди
CREATE TABLE public.teacher_moodle_credentials (
    teacher_id          UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    encrypted_token     TEXT NOT NULL,
    consent_version     TEXT NOT NULL DEFAULT 'v1' CHECK (char_length(consent_version) <= 20),
    consent_accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Trigger: trg_teacher_moodle_credentials_updated_at -> public.set_updated_at()

-- Ізольований 1:1 стан синхронізації оцінки з Moodle
CREATE TABLE public.defense_booking_moodle_sync (
    booking_id   UUID PRIMARY KEY REFERENCES public.defense_bookings(id) ON DELETE CASCADE,
    synced_grade NUMERIC(6,2) NOT NULL,
    synced_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

---

## 3. Заплановані таблиці (P2, ще НЕ мігровані)

### `student_module_progress` та `student_task_attempts`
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

## 4. Тригери цілісності, Auth та RLS

1. **Усі мутації йдуть через FastAPI** (підключення до Postgres через Supabase PgBouncer Transaction Mode — порт `6543`, `prepare_threshold=None`, `autocommit=True`).
2. **Row Level Security (RLS):** увімкнено з default-deny на всіх **13** реалізованих таблицях:
   `course_modules`, `streams`, `stream_assignments`, `groups`, `profiles`, `teacher_groups`, `allowed_emails`, `preassigned_students`, `defense_sessions`, `defense_session_groups`, `defense_bookings`, `teacher_moodle_credentials`, `defense_booking_moodle_sync`.
3. **Тригер `on_auth_user_created` → `public.handle_new_auth_user()` (`004_batch1_hardening.sql`):**
   - `SECURITY DEFINER SET search_path = public`.
   - Доменний гард: `v_email LIKE '_%@kse.org.ua'` (відхиляє порожній local-part `@kse.org.ua`) або наявність у `public.allowed_emails` (інакше `ERRCODE = '42501'`).
   - Автопідв'язка з `public.preassigned_students` за `lower(trim(email))` та підстановка `full_name`, якщо метадані OAuth порожні.
   - Захист від переповнення CHECK-обмежень при вставці у `public.profiles`: `left(COALESCE(v_full_name, ''), 200)` та `left(v_avatar_url, 1000)`, `ON CONFLICT (id) DO NOTHING`.

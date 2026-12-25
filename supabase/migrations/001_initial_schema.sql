-- ============================================================
-- Migration 001: Initial Schema (P0 Core + P1 Foundations)
-- Platform: Programming Concepts (KSE)
-- Target: PostgreSQL 15+ (Supabase)
-- ============================================================

-- 1. ENUM Types
CREATE TYPE user_role AS ENUM ('student', 'teacher', 'superadmin');

CREATE TYPE defense_session_status AS ENUM ('draft', 'open', 'closed');

CREATE TYPE defense_booking_status AS ENUM (
    'active',     -- student is waiting in the queue
    'completed',  -- work defended (blocks re-booking this assignment)
    'failed',     -- did not pass / no-show (allows re-booking in another session)
    'cancelled'   -- student left the queue (frees queue_position for new tickets)
);

-- 2. Shared updated_at Trigger Function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

-- 3. Content Module Metadata (content .md files live in GitHub)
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

CREATE TRIGGER trg_course_modules_updated_at
    BEFORE UPDATE ON public.course_modules
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Streams (Academic Cohorts), Stream Assignments, and Groups
CREATE TABLE public.streams (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code          TEXT NOT NULL UNIQUE CHECK (char_length(code) <= 50),
    name          TEXT NOT NULL CHECK (char_length(name) <= 200),
    academic_term TEXT NOT NULL CHECK (char_length(academic_term) <= 50),
    content_slug  TEXT CHECK (content_slug IS NULL OR char_length(content_slug) <= 50),
    is_archived   BOOLEAN NOT NULL DEFAULT FALSE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.stream_assignments (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stream_id            UUID NOT NULL REFERENCES public.streams(id) ON DELETE CASCADE,
    work_type            TEXT NOT NULL DEFAULT 'Практика' CHECK (char_length(work_type) <= 50),
    title                TEXT NOT NULL CHECK (char_length(title) <= 250),
    moodle_assignment_id INT,                              -- optional Moodle assign ID for P1
    max_grade            NUMERIC(6,2) NOT NULL DEFAULT 100.00,
    sort_order           INT NOT NULL DEFAULT 0,
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (stream_id, title)
);

CREATE INDEX idx_stream_assignments_stream
    ON public.stream_assignments (stream_id, is_active, sort_order);

CREATE TABLE public.groups (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stream_id  UUID NOT NULL REFERENCES public.streams(id) ON DELETE RESTRICT,
    name       TEXT NOT NULL CHECK (char_length(name) <= 100),
    is_active  BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (stream_id, name)
);

CREATE INDEX idx_groups_stream ON public.groups (stream_id, is_active);

-- 5. Profiles, Teacher-Group Links, Domain Whitelist, and CSV Preassignments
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

CREATE TRIGGER trg_profiles_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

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

CREATE TABLE public.preassigned_students (
    email       TEXT PRIMARY KEY CHECK (char_length(email) <= 254),
    full_name   TEXT NOT NULL DEFAULT '' CHECK (char_length(full_name) <= 200),
    group_id    UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
    imported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Defense Sessions & Queue Tickets (1 work = 1 ticket)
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

CREATE TRIGGER trg_defense_sessions_updated_at
    BEFORE UPDATE ON public.defense_sessions
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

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

-- Queue slot is occupied for all non-cancelled statuses (only 'cancelled' frees the slot)
CREATE UNIQUE INDEX uq_occupied_queue_position
    ON public.defense_bookings (session_id, queue_position)
    WHERE status <> 'cancelled';

-- A student cannot hold two active bookings for the same assignment nor re-book a completed one
CREATE UNIQUE INDEX uq_student_assignment_active_or_completed
    ON public.defense_bookings (student_id, assignment_id)
    WHERE status IN ('active', 'completed');

CREATE INDEX idx_defense_bookings_student
    ON public.defense_bookings (student_id, status);

CREATE INDEX idx_defense_bookings_session_pos
    ON public.defense_bookings (session_id, queue_position)
    WHERE status <> 'cancelled';

CREATE TRIGGER trg_defense_bookings_updated_at
    BEFORE UPDATE ON public.defense_bookings
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 7. Auth Trigger: Enforce @kse.org.ua (or allowed_emails) & Auto-assign CSV group
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_email            TEXT := lower(trim(COALESCE(NEW.email, '')));
    v_full_name        TEXT := COALESCE(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'name', '');
    v_avatar_url       TEXT := NEW.raw_user_meta_data ->> 'avatar_url';
    v_group_id         UUID;
    v_preassigned_name TEXT;
    v_allowed          BOOLEAN;
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM public.allowed_emails WHERE lower(trim(email)) = v_email
    ) INTO v_allowed;

    IF NOT (v_email LIKE '%@kse.org.ua' OR v_allowed) THEN
        RAISE EXCEPTION 'Доступ дозволено лише для акаунтів @kse.org.ua або затвердженого списку.'
            USING ERRCODE = '42501';
    END IF;

    SELECT ps.group_id, ps.full_name
      INTO v_group_id, v_preassigned_name
      FROM public.preassigned_students ps
     WHERE lower(trim(ps.email)) = v_email
     LIMIT 1;

    IF v_full_name = '' AND v_preassigned_name IS NOT NULL THEN
        v_full_name := v_preassigned_name;
    END IF;

    INSERT INTO public.profiles (id, email, full_name, avatar_url, role, group_id)
    VALUES (NEW.id, v_email, COALESCE(v_full_name, ''), v_avatar_url, 'student', v_group_id)
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- 8. Row Level Security (Default-Deny for direct client queries; all API traffic goes via FastAPI)
ALTER TABLE public.course_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.streams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stream_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.allowed_emails ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.preassigned_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.defense_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.defense_session_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.defense_bookings ENABLE ROW LEVEL SECURITY;

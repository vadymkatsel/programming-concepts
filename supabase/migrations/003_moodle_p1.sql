-- ============================================================
-- Migration 003: Moodle Integration Foundation (Wave 3: P1-02 / P1-03)
-- Platform: Programming Concepts (KSE)
-- Target: PostgreSQL 15+ (Supabase)
-- ============================================================

-- 1. Optional 1:1 link from an academic stream to a Moodle course
ALTER TABLE public.streams
    ADD COLUMN IF NOT EXISTS moodle_course_id INT CHECK (moodle_course_id IS NULL OR moodle_course_id > 0);

-- 2. Opt-in server-side encrypted Moodle tokens for teachers/superadmins
CREATE TABLE IF NOT EXISTS public.teacher_moodle_credentials (
    teacher_id          UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    encrypted_token     TEXT NOT NULL,
    consent_version     TEXT NOT NULL DEFAULT 'v1' CHECK (char_length(consent_version) <= 20),
    consent_accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_teacher_moodle_credentials_updated_at ON public.teacher_moodle_credentials;
CREATE TRIGGER trg_teacher_moodle_credentials_updated_at
    BEFORE UPDATE ON public.teacher_moodle_credentials
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.teacher_moodle_credentials ENABLE ROW LEVEL SECURITY;

-- 3. Isolated 1:1 Moodle grade sync state for defense bookings (keeps defense_bookings 3NF & clean)
CREATE TABLE IF NOT EXISTS public.defense_booking_moodle_sync (
    booking_id   UUID PRIMARY KEY REFERENCES public.defense_bookings(id) ON DELETE CASCADE,
    synced_grade NUMERIC(6,2) NOT NULL,
    synced_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.defense_booking_moodle_sync ENABLE ROW LEVEL SECURITY;

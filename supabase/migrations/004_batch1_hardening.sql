-- ============================================================
-- Migration 004: Batch 1 Hardening (Unique Moodle Assignment + Trigger Bounds)
-- Platform: Programming Concepts (KSE)
-- Target: PostgreSQL 15+ (Supabase)
-- ============================================================

-- 1. Prevent linking the same Moodle assignment ID twice inside one stream
CREATE UNIQUE INDEX IF NOT EXISTS uq_stream_assignments_stream_moodle
    ON public.stream_assignments (stream_id, moodle_assignment_id)
    WHERE moodle_assignment_id IS NOT NULL;

-- 2. Tighten email domain check and bound user metadata lengths before insert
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

    IF NOT (v_email LIKE '_%@kse.org.ua' OR v_allowed) THEN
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
    VALUES (
        NEW.id,
        v_email,
        left(COALESCE(v_full_name, ''), 200),
        left(v_avatar_url, 1000),
        'student',
        v_group_id
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$;

-- Idempotent local development seed (run automatically by `supabase db reset`).
-- Safe for repeated runs; NEVER executed against production Supabase Cloud.

-- 1. Whitelist local dev & E2E accounts so handle_new_auth_user() allows @pc.dev
INSERT INTO public.allowed_emails (email, note)
VALUES
    ('test_superadmin@pc.dev', 'Local dev superadmin'),
    ('test_teacher@pc.dev', 'Local dev teacher (AUDIT/G1)'),
    ('test_student@pc.dev', 'Local dev student (AUDIT/G1)'),
    ('test_listener@pc.dev', 'Local dev listener (unassigned)')
ON CONFLICT (email) DO NOTHING;

-- 2. Streams: AUDIT (teacher-owned) & TST-STRM (foreign stream for RBAC tests)
INSERT INTO public.streams (code, name, academic_term, content_slug, is_archived)
VALUES
    ('AUDIT', 'Бізнес Економіка — Audit', '2026-fall', 'be', FALSE),
    ('TST-STRM', 'Іноземний тестовий потік', '2026-fall', 'ebd', FALSE)
ON CONFLICT (code) DO NOTHING;

-- 3. Groups: G1 in AUDIT & G-EXT in TST-STRM
INSERT INTO public.groups (stream_id, name, is_active)
SELECT s.id, 'G1', TRUE
FROM public.streams s
WHERE s.code = 'AUDIT'
  AND NOT EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.stream_id = s.id AND lower(g.name) = lower('G1')
  );

INSERT INTO public.groups (stream_id, name, is_active)
SELECT s.id, 'G-EXT', TRUE
FROM public.streams s
WHERE s.code = 'TST-STRM'
  AND NOT EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.stream_id = s.id AND lower(g.name) = lower('G-EXT')
  );

-- 4. Starter assignment in AUDIT
INSERT INTO public.stream_assignments (stream_id, work_type, title, max_grade, sort_order, is_active)
SELECT s.id, 'Assignment', 'Практична №1 (Local Dev)', 100, 1, TRUE
FROM public.streams s
WHERE s.code = 'AUDIT'
  AND NOT EXISTS (
      SELECT 1 FROM public.stream_assignments a
      WHERE a.stream_id = s.id AND a.title = 'Практична №1 (Local Dev)'
  );

CREATE INDEX IF NOT EXISTS idx_profiles_email_norm
    ON public.profiles (lower(trim(email)));

CREATE INDEX IF NOT EXISTS idx_preassigned_email_norm
    ON public.preassigned_students (lower(trim(email)));

CREATE INDEX IF NOT EXISTS idx_allowed_emails_norm
    ON public.allowed_emails (lower(trim(email)));

CREATE INDEX IF NOT EXISTS idx_preassigned_group
    ON public.preassigned_students (group_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_groups_stream_lower_name
    ON public.groups (stream_id, lower(trim(name)));

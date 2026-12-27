# Backend Engineering Rules (FastAPI + PostgreSQL)

These rules apply strictly to everything inside `backend/` and `supabase/`.

---

## 1. Vertical Slice Architecture

- Every business domain lives in `backend/app/modules/<slice>/` (`auth`, `groups`, `defenses`, `users`, `courses`, `grading`).
- Each slice exposes a single `router: APIRouter` in `router.py` with a Resource-First prefix (`/auth`, `/streams`, `/groups`, `/defenses`, `/users`, `/courses`, `/grading`), registered in `app/main.py` under `/api/v1`.
- **Boundary Rule:** A slice MUST NOT import `repository.py` from another slice. Shared technical infrastructure (`config`, `db` pool, `auth`/`RBAC` dependencies, `moodle` client, `errors`) lives exclusively in `app/infra/`.
- Keep slice complexity proportional:
  - Simple read-mostly slices (`courses`, `users`): `router.py` + `schemas.py` (+ `repository.py`).
  - Transactional/integration slices (`defenses`, `groups`, `grading`): `router.py` → `service.py` → `repository.py`.
- **Clean Signatures & No Speculative Boilerplate:** Prefer short reusable dependency aliases (e.g., `DbConn`, `CurrentUserDep`) over repeating verbose `Annotated[..., Depends(...)]` in every route, and avoid generic base repositories or single-use wrapper classes.

---

## 2. Database & Concurrency Discipline (`psycopg3` Async)

- **No heavy ORM magic:** Use `psycopg` v3 async connection pool (compatible with Supabase PgBouncer Transaction Mode on port `6543`, `prepare_threshold=None`) with explicit parameterized SQL (`%s` / named params — NEVER f-string interpolation in SQL).
- **Ticket Queue Invariants (`defenses`):**
  - `1 work = 1 ticket` in `defense_bookings` referencing `stream_assignments(id)`.
  - Ticket allocation MUST lock the session row (`SELECT ... FROM defense_sessions WHERE id = %s FOR UPDATE`) inside an explicit transaction.
  - Occupied positions check `status <> 'cancelled'` (so `completed` or `failed` tickets NEVER free up low slot numbers during an open session).
  - Student endpoints MUST NEVER leak other students' bookings or specific free position numbers — only `available_tickets_count` and `my_bookings`.
  - Per-session student ticket cap (`max_tickets_per_student`) is validated inside `defenses/service.py` within the `FOR UPDATE` transaction.

---

## 3. Security, Auth & Moodle Token Handling

- **Zero-Trust Auth & RBAC:** Validate Supabase ES256/RS256 JWT via JWKS (`SUPABASE_URL`, `issuer` check, `leeway=30` — do NOT require legacy `SUPABASE_JWT_SECRET` in prod). Always load live `role` and `group_id` from `public.profiles` (never trust `user_id` or `role` from request bodies or JWT claims). Enforce `@kse.org.ua` + `allowed_emails`.
- **3 Student Membership States (No Self-Onboarding):** Never allow students to self-select groups (`POST /auth/onboarding` is removed). Distinguish cleanly between **Active** (`group != None` and `not is_archived`), **Archived Graduate** (`group.is_archived == True`, read-only history), and **Listener** (`group is None`).
- **Security Logging & Zero Secret Leakage:**
  - Log structured `WARNING` (`email`, `user_id`, `role`, `method`, `path`, `code`) on `403` authorization denials so unauthorized attempts are traceable in Vercel Logs.
  - NEVER log `Authorization` or `X-Moodle-Token` headers, request bodies containing tokens, or encrypted credentials.
  - Persistent Moodle token storage (`teacher_moodle_credentials`) is allowed ONLY when `consent_accepted == True` is explicitly passed, encrypted with `AES-256-GCM` / `Fernet` using `MOODLE_TOKEN_ENCRYPTION_KEY` from environment variables.
- **Moodle CSV Import (`P0-06a`):** KSE Moodle export uses `"First name","Last name","Email address",Groups`. Always decode with `utf-8-sig` (BOM-safe), normalize `email.strip().lower()`, and make re-imports 100% idempotent (`ON CONFLICT (email) DO UPDATE` + backfill existing `profiles.group_id`).
- **Strict Contracts & Mandatory Verification:**
  - Every endpoint MUST declare explicit Pydantic v2 `response_model` and raise structured `AppError(code, message, status_code)` matching `docs/API_CONTRACTS.md`.
  - Every admin/teacher slice MUST include a `pytest` RBAC matrix asserting `student → 403` and `teacher` scoped strictly to their `teacher_groups`.
  - Before reporting done, run `.\.venv\Scripts\ruff.exe check .` and `.\.venv\Scripts\pytest.exe -q` inside `backend/`. For `P0-08` concurrency tests, run against real PostgreSQL (never SQLite).

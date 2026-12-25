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

- **RBAC & Domain Guard:** Validate Supabase JWT signature in `app/infra/auth.py`, enforce `@kse.org.ua` + `allowed_emails`, and always load current `role` and `group_id` from `profiles` so role revocations take effect immediately.
- **Zero Secret Leakage:**
  - NEVER log `Authorization` or `X-Moodle-Token` headers, request bodies containing tokens, or encrypted credentials.
  - Persistent Moodle token storage (`teacher_moodle_credentials`) is allowed ONLY when `consent_accepted == True` is explicitly passed, encrypted with `AES-256-GCM` / `Fernet` using `MOODLE_TOKEN_ENCRYPTION_KEY` from environment variables.
- **Strict Contracts:** Every endpoint MUST declare explicit Pydantic v2 `response_model` and raise structured `AppError(code, message, status_code)` matching `docs/API_CONTRACTS.md`.

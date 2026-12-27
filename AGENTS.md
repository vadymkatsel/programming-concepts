# Workspace Agent Rules — Programming Concepts Platform

## 1. Source of Truth & Contract-First Workflow

Before implementing or modifying any feature, always read [`docs/BACKLOG.md`](./docs/BACKLOG.md) (living task queue & focus) and align with the canonical specifications in `docs/`:
- [`docs/BACKLOG.md`](./docs/BACKLOG.md) — **start here**: current wave, active queue, mandatory test gates, and completed history.
- [`docs/PRD.md`](./docs/PRD.md) — P0 → P3 requirements, user stories, Definition of Done (DoD), and Out-of-Scope boundaries.
- [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — hosting constraints ($0/mo: GH Pages + Vercel + Supabase), Auth/RBAC, Moodle token security, Quarto Markdown pipeline, Vertical Slice rules.
- [`docs/DB_SCHEMA.md`](./docs/DB_SCHEMA.md) — PostgreSQL 3NF schema, ticket model (`1 work = 1 ticket`), partial unique indexes.
- [`docs/API_CONTRACTS.md`](./docs/API_CONTRACTS.md) — FastAPI REST contracts, JSON payloads, error codes, privacy guarantees.

**Orchestrator & Execution Discipline:**
1. **Active working branch:** `v3-react` (orphan branch in `vadymkatsel/programming-concepts`; old Quarto `main` is untouched until MVP release).
2. **One focused task at a time:** Pick ONE roadmap item (`OPENAPI-SYNC`, `P0-05`, `P0-06a`, `P0-06b`, etc.) — never mix unrelated features (e.g., CSV import + onboarding tour) in one agent prompt.
3. **Standard Orchestrator Pipeline:**
   - Delegate backend slice to `backend-architect` → verify `ruff check .` + `pytest -q` (using `backend/.venv/Scripts/`).
   - Regenerate frontend API types (`OPENAPI-SYNC` / `npm run gen:api-types`) whenever backend schemas change.
   - Delegate UI to `frontend-architect` → verify `npx tsc -b` + `npx biome lint` on touched files.
   - Optionally spawn `code-critic` (read-only) to audit security, RBAC, and Anti-Slop compliance before presenting to the user.
4. **Communication:** Communicate with the user in concise Ukrainian (Tech Lead tone). Never commit without explicit user permission in the current turn.
5. **Pragmatic Simplicity (No Dogma Either Way):** Neither naive shortcuts that violate security, contracts, or slice boundaries, nor textbook abstractions "just in case". Prefer plain readable functions, flat control flow, and short reusable type aliases over speculative base classes, wrapper layers, or generic type gymnastics. Keep strict typing (`Literal`, Pydantic v2, OpenAPI-generated TS) where it enforces real contracts or prevents bugs.
6. **Windows Note:** Workspace `C:\Users\kacva\...` is a junction to `C:\Users\vadym\...`; `frontend/vite.config.ts` handles realpath alignment, and `backend/app/main.py` sets `WindowsSelectorEventLoopPolicy` for async `psycopg3`.
7. Scoped rules in [`frontend/AGENTS.md`](./frontend/AGENTS.md) and [`backend/AGENTS.md`](./backend/AGENTS.md) are mandatory when touching those directories.

---

## 2. Git Commit Convention

All commits MUST follow Conventional Commits:
`<type>(<scope>): <message>`

- **Allowed `<type>`:** `feat`, `fix`, `style`, `refactor`, `docs`, `test`, `chore`, `ci`.
- **Typical `<scope>`:** `backend`, `frontend`, `db`, `defenses`, `courses`, `auth`, `admin`, `pb-bridge`, `docs`, `agents`.
- **Strict Commit Permission Rule:** NEVER execute `git commit`, `git tag`, or `git push` unless the user explicitly instructs you to commit in the current turn.

---

## 3. Custom Agents Registry (`.agents/agents/`)

Use ONLY the registered specialist profiles below (do NOT invent ad-hoc agent personas or write temporary scratch/briefing files inside the repo):

1. **`backend-architect`** ([`.agents/agents/backend-architect.md`](./.agents/agents/backend-architect.md)) — FastAPI Vertical Slices, async `psycopg3` SQL transactions, RBAC/Auth guards, Moodle API proxy & PB-Bridge.
2. **`frontend-architect`** ([`.agents/agents/frontend-architect.md`](./.agents/agents/frontend-architect.md)) — React + Vite + TS Feature-Based architecture, strict Anti-Slop Design System (Tailwind CSS v4 `@theme` + Radix UI + CVA + CSS Modules), Quarto Markdown/Pyodide renderer, TanStack Query.
3. **`code-critic`** ([`.agents/agents/code-critic.md`](./.agents/agents/code-critic.md)) — Read-only security, SQL concurrency, slice-boundary, and UI anti-slop reviewer. Spawn as an independent subagent (`invoke_subagent`) to review completed `P0-XX` tasks against DoD.

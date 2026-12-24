# Workspace Agent Rules — Programming Concepts Platform

## 1. Source of Truth & Contract-First Workflow

Before implementing or modifying any feature, always align with the canonical specifications in `docs/`:
- [`docs/PRD.md`](./docs/PRD.md) — P0 → P3 requirements, user stories, Definition of Done (DoD), and Out-of-Scope boundaries.
- [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — hosting constraints, Auth/RBAC, Moodle token security, Quarto-compatible Markdown pipeline, Vertical Slice rules.
- [`docs/DB_SCHEMA.md`](./docs/DB_SCHEMA.md) — PostgreSQL 3NF schema, ticket model (`1 work = 1 ticket`), partial unique indexes.
- [`docs/API_CONTRACTS.md`](./docs/API_CONTRACTS.md) — FastAPI REST contracts, JSON payloads, error codes, privacy guarantees.

**Execution Discipline:**
1. Build **one roadmap item (`P0-XX`) at a time** — never scaffold half the application in one giant unreviewable dump.
2. Any change to database tables or REST payloads MUST update `docs/DB_SCHEMA.md` / `docs/API_CONTRACTS.md` and regenerate frontend OpenAPI TypeScript types.
3. Scoped rules in [`frontend/AGENTS.md`](./frontend/AGENTS.md) and [`backend/AGENTS.md`](./backend/AGENTS.md) are mandatory when touching those directories.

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

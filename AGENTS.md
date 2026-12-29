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
- **Technical `<scope>` (excluded from student `Update log`):** `backend`, `frontend`, `db`, `defenses`, `courses`, `auth`, `admin`, `pb-bridge`, `docs`, `agents`.
- **Student-Facing Course `<scope>` (filtered into Home `Update log` via `^(feat|fix|docs)\((ebd-course|be-course|math-course)\):`):**
  - `be-course`, `ebd-course`, `math-course` — use with `feat` (new module, practical session, major section), `fix` (meaningful bug/content fix in tasks), or `docs` (notable material update).
  - Never use `feat` for minor edits. Route tiny cosmetic tweaks (typos, dashes, spacing) through `style(...)`, `refactor(...)`, or `chore(...)` so they do not clutter the student `Update log`.
- **Strict Commit Permission Rule:** NEVER execute `git commit`, `git tag`, or `git push` unless the user explicitly instructs you to commit in the current turn.

---

## 3. Custom Agents & Skills Registry (`.agents/`)

Use ONLY the registered specialist profiles below (do NOT invent ad-hoc agent personas or write temporary scratch/briefing files inside the repo):

### Platform Engineering Agents
1. **`backend-architect`** ([`.agents/agents/backend-architect.md`](./.agents/agents/backend-architect.md)) — FastAPI Vertical Slices, async `psycopg3` SQL transactions, RBAC/Auth guards, Moodle API proxy & PB-Bridge.
2. **`frontend-architect`** ([`.agents/agents/frontend-architect.md`](./.agents/agents/frontend-architect.md)) — React + Vite + TS Feature-Based architecture, strict Anti-Slop Design System (Tailwind CSS v4 `@theme` + Radix UI + CVA + CSS Modules), Quarto Markdown/Pyodide renderer, TanStack Query.
3. **`code-critic`** ([`.agents/agents/code-critic.md`](./.agents/agents/code-critic.md)) — Read-only security, SQL concurrency, slice-boundary, and UI anti-slop reviewer. Spawn as an independent subagent (`invoke_subagent`) to review completed `P0-XX` tasks against DoD.

### Course Content Agents & Skills
Authoring guidelines live in `.agents/content/` (`global_context.md`, `pedagogical_flow.md`, `markdown_standards.md`, `practice_template.md`) so they load on demand only when authoring course materials:
4. **`curriculum-orchestrator`** ([`.agents/agents/curriculum-orchestrator.md`](./.agents/agents/curriculum-orchestrator.md)) — Multi-practice dependency DAG orchestrator, wave execution, cross-module coherence, and atomic `content/courses.yaml` registration.
5. **`educational-designer`** ([`.agents/agents/educational-designer.md`](./.agents/agents/educational-designer.md)) — Ukrainian-first pedagogical content generator for `standard-coding` and `tooling-setup` `.md` modules.
6. **`educational-critic`** ([`.agents/agents/educational-critic.md`](./.agents/agents/educational-critic.md)) — Read-only pedagogical, AST backtick, minimal YAML, `{pyodide}`, and TOC/search structure auditor.
7. **Skills:** [`/generate-practice`](./.agents/skills/generate-practice/SKILL.md) (single `.md` module lifecycle) and [`/batch-generate-practice`](./.agents/skills/batch-generate-practice/SKILL.md) (multi-practice DAG wave orchestration).

**Mandatory Subagent Invocation & Proportional Build Policy:**
- **Never simulate critics inline:** When executing `/generate-practice`, `/batch-generate-practice`, or code/content audits, always spawn `educational-critic` / `code-critic` as an independent read-only subagent via `invoke_subagent`. Simulating a critic inside the main turn is strictly forbidden.
- **Proportional build verification for course content:** Do NOT run full `npm run build` after trivial wording, typo, or spacing edits inside an existing `.md` file. Run `npm run gen:courses && npm run build` (from `frontend/`) when adding/removing modules, editing `content/courses.yaml`, changing YAML frontmatter, or finishing a batch.

<div align="center">

<img src="./docs/assets/logo.svg" alt="Programming Concepts" width="88" height="88" />

# Programming Concepts Platform

Web platform for KSE's Introduction to Programming courses (`BE`, `EBD`, `Math`): Markdown course reader, defense queue, and group administration.

![React](https://img.shields.io/badge/frontend-React_19-D95500?style=flat-square&labelColor=242731)
![FastAPI](https://img.shields.io/badge/backend-FastAPI_3.11+-0F766E?style=flat-square&labelColor=242731)
![Supabase](https://img.shields.io/badge/db-Supabase_PostgreSQL-334155?style=flat-square&labelColor=242731)
![Pyodide](https://img.shields.io/badge/runtime-Pyodide_WASM-334155?style=flat-square&labelColor=242731)
![pytest](https://img.shields.io/badge/tests-111_passed-15803D?style=flat-square&labelColor=242731)

</div>

---

## Features

- **Course Reader (`BE`, `EBD`, `Math`)**: Renders Quarto-style Markdown (callouts, tabsets, columns, KaTeX, Mermaid, Shiki), generates the catalog from `content/courses.yaml`, supports dark and light themes.
- **In-Browser Python (Pyodide)**: Runs inside an isolated Web Worker (15 s timeout, `Stop`, `stdin`, Matplotlib), auto-loads imported packages, and supports lazy scroll-triggered `#| autorun: true` cells via a FIFO queue.
- **Search & PDF Export**: Client-side `Ctrl+K` / `Ctrl+Л` search (`MiniSearch` + build-time index, 0 API requests) and light A4 Print-to-PDF.
- **Defense Queue (`/defenses`)**: Atomic `1 work = 1 ticket` booking via `SELECT ... FOR UPDATE`, student privacy (only open ticket counts and own bookings), teacher queue table (`manual`, `transfer`, `reorder`/swap), student assignment progress, and Google Calendar / `.ics` export.
- **Admin Panel (`/admin`)**: Streams, assignments, groups, idempotent Moodle CSV import (`utf-8-sig`, `dry_run`), bulk detach, roles & whitelist, and a Beta tab for module visibility/order overrides over `courses.yaml` (`s-maxage=120` CDN cache).

## Stack & Constraints

| Layer | Technologies | Hosting |
| :--- | :--- | :--- |
| Frontend | React 19, Vite, TypeScript, Tailwind v4, Radix UI, TanStack Query | GitHub Pages |
| Backend | FastAPI, async `psycopg3` (`app/infra` + `modules/*`) | Vercel Serverless |
| DB & Auth | PostgreSQL 3NF, Google OAuth (ES256 JWKS) | Supabase Free |
| Content | Markdown in Git (`content/courses.yaml` + `.md`) | GitHub |

**Current constraints:**
- Sign-in is restricted to `@kse.org.ua` and `allowed_emails`; group assignment happens only via CSV import or the admin panel (no self-onboarding).
- Course structure, section names, and module titles live in Git; `/admin?tab=modules` (Beta) manages only visibility and order within sections.
- Designed around free-tier quotas: no aggressive polling, static assets stay on GitHub Pages, public module overrides are Edge-cached.

## Local Setup

### Frontend (`frontend/`)

```bash
cd frontend
npm install
npm run dev              # generates manifest + search-index, starts localhost:5173
```

Other commands:

```bash
npm run gen:api-types    # sync TS types from FastAPI OpenAPI schema
npx tsc -b && npm run build
```

### Backend (`backend/`)

```bash
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1   # Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload  # localhost:8000
```

Lint and tests (run offline without a live database):

```bash
ruff check .
pytest -q
```

Environment variables: see `frontend/.env.example` and `backend/.env.example`.

## Repository Structure & Docs

```text
├── .github/workflows/       # GH Pages deploy, backend tests (postgres:16), keep-alive
├── content/courses/         # Course materials (be, ebd, math) + courses.yaml
├── docs/                    # Specifications, DB schema, API contracts, backlog
├── frontend/                # React + Vite SPA (app, pages, features, shared)
├── backend/                 # FastAPI (Vertical Slice: infra + modules/*)
├── supabase/migrations/     # SQL schema and index migrations
└── e2e/                     # Playwright E2E audit (.env.e2e)
```

- [BACKLOG.md](./docs/BACKLOG.md) — current wave and task queue
- [PRD.md](./docs/PRD.md) — `P0 → P3` requirements and DoD
- [ARCHITECTURE.md](./docs/ARCHITECTURE.md) — architecture, security, and quota guardrails
- [DB_SCHEMA.md](./docs/DB_SCHEMA.md) — PostgreSQL schema and indexes
- [API_CONTRACTS.md](./docs/API_CONTRACTS.md) — FastAPI REST contracts and error codes
- [DIAGRAMS.md](./docs/DIAGRAMS.md) — UML and sequence diagrams

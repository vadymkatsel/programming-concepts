# Programming Concepts Platform

Монорепозиторій нової веб-платформи для курсів **"Основи програмування"** (`BE`, `EBD`, `Math`) — рефакторинг статичного Quarto-сайту у повноцінний React SPA + FastAPI + Supabase застосунок.

## Стек

- **Frontend:** React + Vite + TypeScript (хостинг: GitHub Pages за адресою `vadymkatsel.github.io/programming-concepts`)
- **Backend:** Python + FastAPI (хостинг: Vercel Python Serverless)
- **Database & Auth:** Supabase (PostgreSQL + Google OAuth з обмеженням домену `@kse.org.ua`)
- **Course Content:** Markdown/MDX у GitHub (Single Source of Truth) + кастомний парсер Quarto-директив (callouts, tabsets, mermaid, lazy Pyodide)

## Структура репозиторію

```text
├── .github/workflows/       # CI/CD: деплой фронту на GH Pages, keep-alive пінг Supabase
├── docs/                    # Специфікації, архітектура, схема БД, API-контракти
│   ├── PRD.md               # Вимоги до продукту (MVP, P1, P2, P3)
│   ├── ARCHITECTURE.md      # Загальна та низькорівнева архітектура, безпека, UI
│   ├── DB_SCHEMA.md         # Схема PostgreSQL, нормалізація, транзакції, індекси
│   └── API_CONTRACTS.md     # Контракти FastAPI (ендпоінти, DTO, помилки)
├── content/courses/         # Навчальні матеріали курсів (be, ebd, math)
├── frontend/                # React + Vite SPA (Feature-Based: app, pages, features, shared)
├── backend/                 # FastAPI бекенд (Vertical Slice: infra + modules/*)
└── supabase/migrations/     # Версіоновані SQL-міграції
```

## Документація

1. [BACKLOG.md](./docs/BACKLOG.md) — поточний статус, список ключових файлів на рев'ю та черга наступних хвиль.
2. [PRD.md](./docs/PRD.md) — продуктове бачення, ролі, флоу користувачів, етапи P0 (MVP) → P1 → P2 → P3.
2. [ARCHITECTURE.md](./docs/ARCHITECTURE.md) — високорівнева та низькорівнева архітектура, хостинг під 60–120 студентів, Auth/RBAC, Moodle token security, міграція Quarto-фіч.
3. [DB_SCHEMA.md](./docs/DB_SCHEMA.md) — нормалізована схема БД (групи, сесії захисту, черги, мульти-роботи) і SQL-транзакції без race conditions.
4. [API_CONTRACTS.md](./docs/API_CONTRACTS.md) — REST-контракти між фронтендом і FastAPI.
5. [DIAGRAMS.md](./docs/DIAGRAMS.md) — UML-діаграми залежностей, анатомії слайсу та sequence-флоу.

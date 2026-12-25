# Project Backlog & Tech Lead Context Handoff

> **Навіщо цей файл:** щоб не заходити щоразу в контекст із нуля. Тут зафіксовано поточний стан, короткий список ключових файлів на твоє рев'ю/апрув (замість усіх 80 файлів) та чергу наступних хвиль розробки.

---

## 1. Поточний статус (Де ми зараз)

- **Wave 0 (`P0-01`, `P0-02`, `P0-03`) — ЗАВЕРШЕНО І ЗАКОМІЧЕНО:**
  - **PyCharm Islands UI (Варіант A):** `TopBar` (`56px`), ліва рейка `64px` із підписами (`Хаб`, `Курс`, `Захист`, `Адмін`, `Автори`, `GitHub`) + мобільний `Bottom Tab Bar`, чиста нейтральна матово-обсидіанова палітра (`#07080a` / `rgba(15, 16, 20, 0.78)`), повітря `20px`.
  - **Головна (`/` — 100vh без скролу):** 3 фірмові картки курсів (`BE`, `EBD`, `Math`), 50/50 середній ряд (спокійний скролюваний `Update log` + `Швидкий доступ` із `Продовжити`, `Захисти`, `KSE Moodle`, `Eolymp`) та окремий острівець `TerminalFacts`.
  - **3-острівцевий рідер курсу (`/courses/:slug/*`):** `Project` (на повну висоту, кастомний заокруглений дропдаун перемикання курсу, секції згорнуті `collapse-level: 1`), чиста читалка з вирівняними `48px` хедерами, розумним розширенням тексту при згортанні панелей (`820px → 980px → 1100px`), і робочий `На цій сторінці` TOC (згорнуті `h3`-підрозділи + кнопка `Завантажити PDF` з контрастним `@media print`).
  - **Markdown/Quarto + Ізольований Pyodide:** мігровано **61 `.md` модуль** (`BE`: 32, `EBD`: 17, `Math`: 12) та **20 медіафайлів**; `PyodideCell` винесено у **Web Worker** (`pyodide.worker.ts`) із кнопкою `Stop`, таймаутом `15 с`, багаторядковим `stdin`, дружніми українськими помилками, `CodeMirror 6` (`line-height: 1.68`, `github-dark/light`), `loadPackagesFromImports` і вбудованим PNG-рендером графіків Matplotlib (`Agg`).
  - **Світла тема, Liquid Glass та Мобайл:** тепла паперова світла тема (`#F0EDE8` / `#FAF8F4` + `#D95500`), делікатний liquid glass на плаваючих барах, пройдено мобільний аудит (`360px` / `375px`, `0px` горизонтального overflow, згорнутий `Update log` на мобайлі), оновлено дизайн-правила у `frontend/AGENTS.md` і `.agents/agents/frontend-architect.md`.
  - **Спеки синхронізовано:** `PRD.md`, `DB_SCHEMA.md` (`streams` + `stream_assignments` + 8-таблична ER-діаграма), `API_CONTRACTS.md` (Resource-First REST), `ARCHITECTURE.md` (`app/infra/` + незалежні слайси).
- **Наступний крок:** **Wave 1** — інфраструктура (Supabase, Google OAuth, Vercel), SQL-міграція `001_initial_schema.sql`, FastAPI каркас + Auth/RBAC + Групи/CSV (`P0-04`, `P0-05`, `P0-06`).

---

## 2. Твій список на рев'ю / Approve (тільки ключові файли!)

Не треба читати весь фронтенд — ось **9 опорних файлів**, яких достатньо, щоб тримати повний контроль над архітектурою і зв'язками:

### Контракти й спеки (джерело правди)
- [ ] [`docs/PRD.md`](./PRD.md) — фінальний скоуп **P0 → P3** і DoD.
- [ ] [`docs/DB_SCHEMA.md`](./DB_SCHEMA.md) — модель «1 робота = 1 тікет», `course_assignments`, індекси без гонок.
- [ ] [`docs/API_CONTRACTS.md`](./API_CONTRACTS.md) — ендпоінти FastAPI, приватність черги, таблиця викладача + Moodle.

### Точки зв'язку в коді (Wave 0)
- [ ] [`frontend/vite.config.ts`](../frontend/vite.config.ts) — збірка, base path під GH Pages, фікс Windows junction.
- [ ] [`frontend/src/app/App.tsx`](../frontend/src/app/App.tsx) + [`frontend/src/app/AppShell.tsx`](../frontend/src/app/AppShell.tsx) — роутинг і єдина IDE-оболонка (100vh на Головній, читалка в курсах).
- [ ] [`frontend/src/shared/styles/tokens.css`](../frontend/src/shared/styles/tokens.css) — усі дизайн-токени Dark/Light.
- [ ] [`frontend/src/shared/courses/manifest.ts`](../frontend/src/shared/courses/manifest.ts) — структура курсів (`BE`, `EBD`, `Math`) + lazy `import.meta.glob`.
- [ ] [`frontend/src/shared/markdown/preprocessQuarto.ts`](../frontend/src/shared/markdown/preprocessQuarto.ts) — як `.qmd` перетворюються в callouts, tabsets, посилання й картинки.
- [ ] [`frontend/src/shared/markdown/PyodideCell.tsx`](../frontend/src/shared/markdown/PyodideCell.tsx) — інтерактивний Python у браузері (`CodeMirror 6` + `loadPackagesFromImports`).

---

## 3. Активний беклог (Наступні кроки)

### Завершення Wave 0
- [x] **W0-COMMIT:** Закомічено Wave 0 (`feat(frontend): implement Wave 0 PyCharm Islands UI, Quarto engine, and courses`).
- [ ] **W0-CSV (від тебе):** Підкинути 1 приклад реального CSV-експорту студентів із KSE Moodle (заголовки колонок) перед стартом `P0-06`.

### UI/UX & Reading Polish Backlog
- [x] **UX-01 — Лівий сайдбар курсів:** секції згорнуті за замовчуванням (`collapse-level: 1`), авто-розкривається лише активна секція, панель `Project` витягнута на повну висоту екрана врівень із рейкою.
- [x] **UX-02 — Єдина підсвітка коду (Pyodide ↔ Shiki) + Matplotlib:** `CodeMirror 6` на темі `github-dark-default` / `github-light-default`, автозавантаження пакетів (`loadPackagesFromImports`) і вбудований PNG-рендер графіків Matplotlib (`Agg`).
- [x] **UX-03 — Правий Table of Contents (`CourseToc`):** `rehypeHeadingIds` (фікс StrictMode), плавний клік-перехід, scroll-spy, згорнуті `h3`-підрозділи за замовчуванням і кнопка `Завантажити PDF` (`@media print`).
- [x] **UX-04 — Фінальна візуальна поліровка, мобайл і світла тема:** тонкі хедери клітинок/колаутів, вирівняні `48px` шапки трьох острівців, тепла паперова світла тема, стриманий liquid glass, дружні помилки + Web Worker Pyodide, українізація UI та мобільний аудит (`360px`/`375px`, 0 overflow).

### Wave 1 — Інфраструктура, БД та Auth (`P0-04`, `P0-05`, `P0-06`)
- [ ] **INFRA-01:** Створити проєкт у **Supabase** (отримати URL, `anon key`, `service_role`, PgBouncer URI) + налаштувати **Google OAuth** у Google Cloud Console (`@kse.org.ua`).
- [ ] **INFRA-02:** Підключити **Vercel** для `backend/` та вирішити деплой `frontend/` у `vadymkatsel/programming-concepts` (GitHub Pages).
- [ ] **P0-04 (DB + Auth):** Написати `supabase/migrations/001_initial_schema.sql`, каркас FastAPI (`backend/app/main.py`, `core/db.py`, `core/auth.py`, `core/errors.py`), доменний блок `@kse.org.ua` + кнопку входу на фронті.
- [ ] **P0-05 & P0-06 (Admin + Groups + Onboarding):** Слайси `modules/admin/` і `modules/groups/` (ролі, групи, `teacher_groups`, Moodle CSV батч-імпорт) + екран онбордингу студента.

### Wave 2 — Сервіс «Запис на захист» (`P0-07`, `P0-08`)
- [ ] **P0-07 (Teacher Defenses):** Довідник `course_assignments`, CRUD сесій захисту, компактна таблиця черги зі зміною статусів (`active / completed / failed`) та авто-`completed` при закритті.
- [ ] **P0-08 (Student Defenses):** Приватна «лотерея» (`available_tickets_count` + `my_bookings`), атомарний `FOR UPDATE` запис 1–2 тікетів, вихід без зсувів, Google Calendar URL + `.ics`, `pytest` тест конкурентності.
- [ ] **OPENAPI-SYNC:** Налаштувати `openapi-typescript` для генерації `frontend/src/shared/lib/api-types.ts` з FastAPI `/openapi.json`.

### Wave 3 — P1 (Moodle у таблиці, PB-Bridge, Модулі, Пошук)
- [ ] **P1-01:** Порядок і вкл/викл модулів курсу з панелі викладача через БД.
- [ ] **P1-02 & P1-03:** Поле non-persistent Moodle-токена над таблицею захисту (підтягування сабмітів + 1-клік оцінка в Moodle) + інтеграція PB-Bridge + opt-in дисклеймер для шифрованого збереження.
- [ ] **P1-04 & P1-05:** Повнотекстовий пошук по курсах + повноцінний PDF-експорт модулів (розглянути Typst або готовий MD→PDF конвертер замість сирого браузерного `Ctrl+P`).

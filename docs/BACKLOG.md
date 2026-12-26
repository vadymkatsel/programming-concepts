# Backlog — Programming Concepts Platform

> Живий трекер без Jira: один погляд зверху вниз показує, що зараз у фокусі, що чекає на тебе (`[Ти]`), а що готові робити агенти (`[Агент]`).

---

## Поточний фокус

- **Етап:** старт **Wave 1** (Інфраструктура, БД, Auth, Групи).
- **Головна ціль:** підняти Supabase + Google OAuth (`@kse.org.ua`), застосувати схему БД `001_initial_schema.sql` та запустити каркас FastAPI з RBAC і групами.
- **Опорні контракти:** [`PRD.md`](./PRD.md) · [`DB_SCHEMA.md`](./DB_SCHEMA.md) · [`API_CONTRACTS.md`](./API_CONTRACTS.md) · [`ARCHITECTURE.md`](./ARCHITECTURE.md)

---

## Активна черга

### Wave 1 — Інфраструктура, БД, Auth & Групи (`P0-04`, `P0-05`, `P0-06`)
- [x] **[Агент] `TOOL-01` Лінтери та каркас бекенду:** налаштовано `Biome` (`frontend/biome.json`), `Ruff` (`backend/pyproject.toml`), SQL-міграцію `001_initial_schema.sql`, каркас FastAPI (`app/infra/*`, `vercel.json`, `api/index.py`, `tests/`) і туторіал [`INFRA_SETUP.md`](./INFRA_SETUP.md).
- [ ] **[Ти] `INFRA-01` Supabase + Google OAuth:** створити проєкт у Supabase (URL, `anon key`, `service_role`, PgBouncer URI) та налаштувати Google OAuth у Google Cloud Console (домен `@kse.org.ua`).
- [ ] **[Ти] `INFRA-02` Хостинг:** підключити `backend/` до Vercel та узгодити деплой `frontend/` на GitHub Pages (`vadymkatsel/programming-concepts`).
- [ ] **[Ти] `W1-CSV` Приклад CSV із Moodle:** підкинути 1 реальний експорт списку студентів із KSE Moodle (назви колонок) перед імплементацією батч-імпорту.
- [ ] **[Агент] `P0-04` Auth + підключення фронту:** завершити слайс `modules/auth/` (`GET /auth/me`), підключити `@supabase/supabase-js` + кнопку «Увійти через Google (`@kse.org.ua`)» + згорнутий вхід за паролем (для тест-ролей) на фронті.
- [ ] **[Агент] `P0-05` Адмінка ролей, потоків і груп:** слайси `modules/users/`, `modules/streams/`, `modules/groups/` (CRUD потоків `streams`, груп, `teacher_groups`, `stream_assignments`, керування ролями `student / teacher / superadmin`).
- [ ] **[Агент] `P0-06` Moodle CSV-імпорт + онбординг-гайди:** батч-імпорт студентів із CSV Moodle (`preassigned_students` + оновлення існуючих `profiles`), гостьовий онбординг, статус «Слухач без групи» та 3-кроковий тур по захистах (без самостійного вибору групи).

### Wave 2 — Сервіс «Запис на захист» (`P0-07`, `P0-08`)
- [ ] **[Агент] `P0-07` Панель викладача (`/defenses`):** створення/редагування сесій захисту, компактна таблиця черги (`#`, `~час`, студент, група, робота, статус `active / completed / failed`), авто-`completed` при закритті.
- [ ] **[Агент] `P0-08` Запис студента (`/defenses`):** приватна «лотерея» (`available_tickets_count` + `my_bookings`), атомарний `FOR UPDATE` запис 1–2 тікетів, вихід без зсувів, Google Calendar URL + `.ics`, `pytest` тест конкурентності.
- [ ] **[Агент] `OPENAPI-SYNC`:** налаштувати `openapi-typescript` для автогенерації `frontend/src/shared/lib/api-types.ts` з FastAPI `/openapi.json`.

### Wave 3 — P1 (Moodle у таблиці, Грейдинг, Модулі, Пошук, PDF)
- [ ] **[Агент] `P1-01` Керування модулями курсу:** порядок і вкл/викл модулів (`course_modules`) із панелі викладача.
- [ ] **[Агент] `P1-02` Moodle у таблиці захисту:** поле non-persistent Moodle-токена (в пам'яті React), підтягування сабмітів студентів і виставлення оцінки в 1 клік через `app/infra/moodle.py`.
- [ ] **[Агент] `P1-03` Вбудований Moodle-грейдинг:** перенести логіку автоматизованого оцінювання в адмін-панель (`modules/grading/`) + opt-in дисклеймер для зашифрованого збереження токена.
- [ ] **[Агент] `P1-04` Пошук (`Ctrl+K`):** повнотекстовий пошук по модулях курсів.
- [ ] **[Агент] `P1-05` PDF-експорт:** оцінити Typst або готовий MD→PDF конвертер замість браузерного `Ctrl+P`.
- [ ] **[Агент] `P1-06` Картка оцінок студента:** перелік асайментів поруч із захистами на `/defenses` (статус захисту + оцінка).

### P2 / Ідеї на потім
- [ ] `P2-01` Прогрес студента та аналітика по вивчених модулях і задачах.
- [ ] `P2-02` Опційна інтерактивна клітинка перевірки задач усередині практик.
- [ ] `OPT-01` Сезонний декор (гірлянда/сніг із перемикачем, як на старому сайті).

---

<details>
<summary><strong>Завершено — Wave 0 (UI-оболонка, Quarto-рушій, 61 модуль, поліровка, мобайл)</strong></summary>

- [x] **Архітектура та спеки:** `PRD.md`, `DB_SCHEMA.md` (8-табличне ядро P0), `API_CONTRACTS.md` (Resource-First REST), `ARCHITECTURE.md` (`app/infra/` + вертикальні слайси), правила агентів (`AGENTS.md`, `frontend/AGENTS.md`, `backend/AGENTS.md`, `.agents/agents/*`).
- [x] **`P0-01` PyCharm Islands UI:** `TopBar` + `ToolRail` (делікатний liquid glass), 100vh Головна (`BE`, `EBD`, `Math`, `Update log`, `Швидкий доступ`, `TerminalFacts`), `Автори`, темна (матовий обсидіан) + тепла паперова світла тема.
- [x] **`P0-02` & `P0-03` Markdown/Quarto + Міграція:** 61 `.md` модуль + 20 медіафайлів; `callouts`, `panel-tabset`, `columns`, `KaTeX`, `Mermaid`, `Shiki`, `На цій сторінці` TOC, розширення читалки (`820 → 980 → 1100px`), вирівняні `48px` хедери, `@media print`.
- [x] **Ізольований Pyodide + UX/Mobile поліровка:** Web Worker (`pyodide.worker.ts`), `Stop` + 15 с таймаут, багаторядковий `stdin`, дружні українські помилки, `CodeMirror 6` (`line-height: 1.68`) + `Matplotlib`, пройдено мобільний аудит (`360px`/`375px`, 0 overflow).

</details>

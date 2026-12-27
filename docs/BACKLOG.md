# Backlog — Programming Concepts Platform

> Живий трекер без Jira: один погляд зверху вниз показує, що зараз у фокусі, що чекає на тебе (`[Ти]`), а що готові робити агенти (`[Агент]`).

---

## Поточний фокус

- **Етап:** **Wave 1** — фінішна пряма (`P0-06b` 3-кроковий онбординг-тур).
- **Готово в Wave 1:** ✅ Інфраструктура ($0/міс: Supabase + Google OAuth + Vercel + GitHub Actions), ✅ Лінтери (`Ruff` + `Biome`), ✅ **`P0-04` Auth**, ✅ **`OPENAPI-SYNC`** (`gen:api-types`), ✅ **`P0-05` Адмінка**, ✅ **`P0-06a` Moodle CSV-імпорт + Bulk-Detach** (`groups/repositories/` спліт, `dry_run=true`, `group_mapping`, `GROUP_MISMATCH`, 75/75 `pytest`, `CsvImportModal`, пошук у складі групи).
- **Опорні контракти:** [`PRD.md`](./PRD.md) · [`DB_SCHEMA.md`](./DB_SCHEMA.md) · [`API_CONTRACTS.md`](./API_CONTRACTS.md) · [`ARCHITECTURE.md`](./ARCHITECTURE.md)

---

## Активна черга

### Wave 1 — Інфраструктура, БД, Auth & Групи (`P0-04`, `P0-05`, `P0-06`)
- [x] **[Агент] `TOOL-01` Лінтери та каркас бекенду:** налаштовано `Biome` (`frontend/biome.json`), `Ruff` (`backend/pyproject.toml`), SQL-міграцію `001_initial_schema.sql`, каркас FastAPI (`app/infra/*`, `vercel.json`, `api/index.py`, `tests/`) і туторіал [`INFRA_SETUP.md`](./INFRA_SETUP.md).
- [x] **[Ти] `INFRA-01` Supabase + Google OAuth:** створено проєкт у Supabase, застосовано `001_initial_schema.sql`, налаштовано Google OAuth (`@kse.org.ua`) + локальні `.env`.
- [x] **[Ти] `INFRA-02` Хостинг:** гілка `v3-react` на GitHub, `backend/` задеплоєний на Vercel (`programming-concepts-api.vercel.app`), додано GitHub Actions (`deploy-frontend.yml`, `keepalive-supabase.yml`).
- [x] **[Ти] `W1-CSV` Приклад CSV із Moodle:** зафіксовано реальний формат колонок KSE Moodle (`"First name","Last name","Email address",Groups`, ~122 студенти; підтримка UTF-8 BOM і колонки `Groups`).
- [x] **[Агент] `P0-04` Auth + підключення фронту:** реалізовано слайс `modules/auth/` (`GET /api/v1/auth/me` з `is_archived`/`has_active_group`, JWKS ES256 + `leeway=30`, 13/13 `pytest`), підключено `@supabase/supabase-js`, `AuthContext`, `LoginModal` у `TopBar`, розмитий фон `/defenses` та 2-колонковий `/profile` із детермінованим mesh-банером і монограмою.
- [x] **[Агент] `OPENAPI-SYNC`:** офлайн-генератор `frontend/scripts/gen-api-types.mjs` (`openapi-typescript` з `defaultNonNullable: false`) → `frontend/src/shared/lib/api-types.ts` + вимкнення `/docs`, `/redoc`, `/openapi.json` у `production`/`staging` (Варіант A).
- [x] **[Агент] `P0-05` Адмінка ролей, потоків і груп:** слайси `modules/groups/` і `modules/users/`, централізований `infra/permissions.py` (`ROLE_PERMISSIONS`, `TEACHER_SCOPE_POLICY`, `ensure_can_manage_student`), `psycopg.sql` (0 SQL f-strings), централізований `403` security-лог у `app_error_handler` (62/62 `pytest`, RBAC-матриця + `preassigned_students` регресії), та `/admin` UI (`TanStack Query`, Radix `Select`/`Modal`/`ConfirmModal`, рік+терм, автопідказки студентів, `Assignment / Проєкт / Інший...`, `sticky`-скрол).
- [x] **[Агент] `P0-06a` Moodle CSV-імпорт + Bulk-Detach:** `POST /groups/{id}/import-csv`, `POST /streams/{id}/import-csv` (`dry_run=true`, `group_mapping`, `Permission.CSV_CREATE_GROUPS`, `GROUP_MISMATCH` при імпорті з колонкою `Groups`), `POST /groups/{id}/students/bulk-detach`, `groups/repositories/{streams,assignments,groups,roster}.py`, O(1) batch SQL (`ANY`/`unnest`), `CsvImportModal` (`+ В Whitelist`, 2-колонковий мапінг, зафіксований футер, типографіка адмінки), пошук у складі групи, 75/75 `pytest`.
- [ ] **[Агент] `P0-06b` 3-кроковий онбординг-тур (окремий таск):** короткий інтерактивний гайд по захистах для залогіненого студента з активною групою.

### Wave 2 — Сервіс «Запис на захист» (`P0-07`, `P0-08`)
- [ ] **[Агент] `P0-07` Панель викладача (`/defenses`):** створення/редагування сесій захисту, компактна таблиця черги (`#`, `~час`, студент, група, робота, статус `active / completed / failed`), авто-`completed` при закритті.
- [ ] **[Агент] `P0-08` Запис студента (`/defenses`):** приватна «лотерея» (`available_tickets_count` + `my_bookings`), атомарний `FOR UPDATE` запис 1–2 тікетів, вихід без зсувів, Google Calendar URL + `.ics`. *Обов'язковий тест-гейт:* `pytest` тест конкурентності саме по **реальному PostgreSQL** (не SQLite!) в явній транзакції, сумісній із Supabase Transaction Pooler (`:6543`).

### Wave 3 — P1 (Moodle у таблиці, Грейдинг, Модулі, Пошук, PDF)
- [ ] **[Агент] `P1-01` Керування модулями курсу:** порядок і вкл/викл модулів (`course_modules`) із панелі викладача.
- [ ] **[Агент] `P1-02` Moodle у таблиці захисту:** поле non-persistent Moodle-токена (в пам'яті React), підтягування сабмітів студентів і виставлення оцінки в 1 клік через `app/infra/moodle.py`.
- [ ] **[Агент] `P1-03` Вбудований Moodle-грейдинг:** перенести логіку автоматизованого оцінювання в адмін-панель (`modules/grading/`) + opt-in дисклеймер для зашифрованого збереження токена.
- [ ] **[Агент] `P1-04` Пошук (`Ctrl+K`):** build-time індекс `search-index.json` на GitHub Pages + клієнтський `MiniSearch` (0 запитів до API, фільтрація за видимими модулями).
- [ ] **[Агент] `P1-05` PDF-експорт:** build-time генерація `.pdf` у GitHub Actions через **Pandoc + Typst** (препроцесор `{pyodide-python}` → звичайні `python`-блоки + Quarto callouts/формули), пряме скачування статики з GitHub Pages (0 запитів до API).
- [ ] **[Агент] `P1-06` Картка оцінок студента:** перелік асайментів поруч із захистами на `/defenses` (статус захисту + оцінка).

### P2 / Ідеї на потім
- [ ] `P2-01` Прогрес студента та аналітика по вивчених модулях і задачах.
- [ ] `P2-02` Опційна інтерактивна клітинка перевірки задач усередині практик.
- [ ] `P2-03` **Pre-assign викладачів до першого входу:** окрема таблиця `preassigned_roles` + підтримка в тригері `handle_new_user`, щоб викладачів можна було призначати (і коректно розпізнавати в CSV-імпорті) ще до їхнього першого Google OAuth логіну. *Поточне обмеження:* викладач 1 раз логіниться через Google → `superadmin` призначає роль і групи у `/admin`.
- [ ] `OPS-01` Політика очищення БД (Data Retention): автоочищення або кнопка в адмінці для старих `preassigned_students` архівних потоків, `cancelled` тікетів (> 90 днів), покинутих `draft` сесій та неактивних слухачів без групи (> 1 року).
- [ ] `OPT-01` Сезонний декор (гірлянда/сніг із перемикачем, як на старому сайті).

---

<details>
<summary><strong>Завершено — Wave 0 (UI-оболонка, Quarto-рушій, 61 модуль, поліровка, мобайл)</strong></summary>

- [x] **Архітектура та спеки:** `PRD.md`, `DB_SCHEMA.md` (8-табличне ядро P0), `API_CONTRACTS.md` (Resource-First REST), `ARCHITECTURE.md` (`app/infra/` + вертикальні слайси), правила агентів (`AGENTS.md`, `frontend/AGENTS.md`, `backend/AGENTS.md`, `.agents/agents/*`).
- [x] **`P0-01` PyCharm Islands UI:** `TopBar` + `ToolRail` (делікатний liquid glass), 100vh Головна (`BE`, `EBD`, `Math`, `Update log`, `Швидкий доступ`, `TerminalFacts`), `Автори`, темна (матовий обсидіан) + тепла паперова світла тема.
- [x] **`P0-02` & `P0-03` Markdown/Quarto + Міграція:** 61 `.md` модуль + 20 медіафайлів; `callouts`, `panel-tabset`, `columns`, `KaTeX`, `Mermaid`, `Shiki`, `На цій сторінці` TOC, розширення читалки (`820 → 980 → 1100px`), вирівняні `48px` хедери, `@media print`.
- [x] **Ізольований Pyodide + UX/Mobile поліровка:** Web Worker (`pyodide.worker.ts`), `Stop` + 15 с таймаут, багаторядковий `stdin`, дружні українські помилки, `CodeMirror 6` (`line-height: 1.68`) + `Matplotlib`, пройдено мобільний аудит (`360px`/`375px`, 0 overflow).

</details>

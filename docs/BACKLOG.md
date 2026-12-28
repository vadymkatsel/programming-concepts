# Backlog — Programming Concepts Platform

> Живий трекер без Jira: один погляд зверху вниз показує, що зараз у фокусі, що чекає на тебе (`[Ти]`), а що готові робити агенти (`[Агент]`).

---

## Поточний фокус

- **Етап:** **Wave 2** — сервіс «Запис на захист» (`P0-07` / `P0-08`).
- **Завершено:** ✅ **Wave 0** (UI-оболонка, Quarto-рушій, 61 модуль, Pyodide Worker, мобайл) · ✅ **Wave 1** (інфраструктура, `P0-04` Auth, `OPENAPI-SYNC`, `P0-05` Адмінка, `P0-06a` CSV-імпорт + Bulk-Detach, `P0-06b` референс-гайд, естетична поліровка й нова `AuthorsPage`).
- **Опорні контракти:** [`PRD.md`](./PRD.md) · [`DB_SCHEMA.md`](./DB_SCHEMA.md) · [`API_CONTRACTS.md`](./API_CONTRACTS.md) · [`ARCHITECTURE.md`](./ARCHITECTURE.md)

---

## Активна черга

### Wave 2 — Сервіс «Запис на захист» (`P0-07`, `P0-08`)
- [ ] **[Агент] `P0-07` Панель викладача (`/defenses`):** створення/редагування сесій захисту (лише автор `teacher` + `superadmin` із фільтром «Мої сесії» за замовчуванням), таблиця черги (`#`, `~час`, студент, група, робота, статус `active / completed / failed`, оцінка/нотатка, авто-`completed` при виставленні оцінки), плюс ручні дії викладача: `+ Додати в чергу`, `Перенести в іншу сесію` (вкл. `draft` на пріоритетний `#1`), `Змінити # / Своп` та `Прибрати з черги`.
- [ ] **[Агент] `P0-08` Запис студента (`/defenses`):** приватна «лотерея» (`available_tickets_count` + `my_bookings`), атомарний `FOR UPDATE` запис 1–2 тікетів (`open` і `now < ends_at`), самостійний вихід без зсувів (`open` і `now < starts_at`), Google Calendar URL + `.ics`. *Обов'язковий тест-гейт:* `pytest` тест конкурентності саме по **реальному PostgreSQL** (не SQLite!) в явній транзакції, сумісній із Supabase Transaction Pooler (`:6543`).

### Wave 3 — P1 (Moodle у таблиці, Грейдинг, Модулі, Пошук, PDF)
- [ ] **[Агент] `P1-01` Керування модулями курсу:** порядок і вкл/викл модулів (`course_modules`) із панелі викладача.
- [ ] **[Агент] `P1-02` Moodle у таблиці захисту:** поле non-persistent Moodle-токена (в пам'яті React), підтягування сабмітів студентів і виставлення оцінки в 1 клік через `app/infra/moodle.py`.
- [ ] **[Агент] `P1-03` Вбудований Moodle-грейдинг:** перенести логіку автоматизованого оцінювання в адмін-панель (`modules/grading/`) + opt-in дисклеймер для зашифрованого збереження токена.
- [ ] **[Агент] `P1-04` Пошук (`Ctrl+K`):** build-time індекс `search-index.json` на GitHub Pages + клієнтський `MiniSearch` (0 запитів до API, фільтрація за видимими модулями).
- [ ] **[Агент] `P1-05` PDF-експорт:** build-time генерація `.pdf` у GitHub Actions через **Pandoc + Typst** (препроцесор `{pyodide-python}` → звичайні `python`-блоки + Quarto callouts/формули), пряме скачування статики з GitHub Pages (0 запитів до API).
- [ ] **[Агент] `P1-06` Картка оцінок студента:** перелік асайментів поруч із захистами на `/defenses` (статус захисту + оцінка).
- [ ] **[Агент] `P1-07` Інтерактивний spotlight-онбординг (студент + викладач):** затемнення фону, анімована підсвітка реальних кнопок і секцій на `/defenses` та `/admin` із покроковими підказками окремо для студента й викладача (після готовності Wave 2).

### P2 / Ідеї на потім
- [ ] `P2-01` Прогрес студента та аналітика по вивчених модулях і задачах.
- [ ] `P2-02` Опційна інтерактивна клітинка перевірки задач усередині практик.
- [ ] `P2-03` **Pre-assign викладачів до першого входу:** окрема таблиця `preassigned_roles` + підтримка в тригері `handle_new_user`, щоб викладачів можна було призначати (і коректно розпізнавати в CSV-імпорті) ще до їхнього першого Google OAuth логіну. *Поточне обмеження:* викладач 1 раз логіниться через Google → `superadmin` призначає роль і групи у `/admin`.
- [ ] `OPS-01` Політика очищення БД (Data Retention): автоочищення або кнопка в адмінці для старих `preassigned_students` архівних потоків, `cancelled` тікетів (> 90 днів), покинутих `draft` сесій та неактивних слухачів без групи (> 1 року).
- [ ] `ARCH-02` Feature flags потоку (`streams.features JSONB`, напр. `{defenses: true, pyodide: false}`) для вмикання/вимикання сервісів під конкретний курс.
- [ ] `CONTENT-01` Автододавання курсів: build-time генерація реєстру курсів і модулів із `content/courses/<slug>/` замість тимчасового ручного `manifest.ts` (можна поєднати зі скриптом індексу пошуку `P1-04`).
- [ ] `OPT-01` Сезонний декор (гірлянда/сніг із перемикачем, як на старому сайті).
- [ ] `OPT-02` **«Про ресурс» та «Музей версій» (v1 → v4):** перейменування розділу `/authors` у «Про ресурс» із галереєю скриншотів та історією еволюції всіх 4 версій сайту (потрібен доступ до гілки `main` / історії старого Quarto-репо для рендеру v1–v3).

---

<details>
<summary><strong>Завершено — Wave 1 (Інфраструктура, Auth, Адмінка, CSV-імпорт, UI-поліровка)</strong></summary>

- [x] **`TOOL-01` / `INFRA-01` / `INFRA-02` / `W1-CSV`:** `Biome` + `Ruff`, Supabase + Google OAuth (`001_initial_schema.sql`), Vercel API + GitHub Actions, зафіксований формат KSE Moodle CSV.
- [x] **`P0-04` Auth + `OPENAPI-SYNC`:** слайс `modules/auth/` (JWKS ES256, `GET /api/v1/auth/me`), `LoginModal`, `/profile`, офлайн `gen:api-types` та вимкнення prod Swagger.
- [x] **`P0-05` Адмінка ролей, потоків і груп:** слайси `modules/groups/` + `modules/users/`, `infra/permissions.py`, `403` security-лог, `/admin` UI (Radix + TanStack Query).
- [x] **`P0-06a` Moodle CSV-імпорт + Bulk-Detach:** `groups/repositories/{streams,assignments,groups,roster}.py`, `dry_run=true`, `group_mapping`, `GROUP_MISMATCH`, `CsvImportModal`, пошук у складі групи, 75/75 `pytest`.
- [x] **`P0-06b` Референс-гайд по захистах + UI-поліровка:** `OnboardingModal` (ручний запуск), grid-free ambient-градієнти + `--reader-glow`, GPU-мікроанімації (`opacity`/`transform`, `prefers-reduced-motion`, фікс Tailwind v4 `translate`/`scale`), нова сторінка `AuthorsPage`.
- [x] **`TECH-01` & індекси перед Wave 2:** `VITE_ALLOWED_DOMAIN` (`shared/lib/config.ts`, `.env.example`, GitHub Actions), перевірка помилок домену за кодом (`FORBIDDEN_DOMAIN` / `42501`) замість `includes('kse.org.ua')`, `002_indexes.sql`, (`idx_groups_stream_lower_name`, `ON CONFLICT DO NOTHING`), перейменовано `ProfilePage.tsx` та `DefensesPage.tsx`.

</details>

<details>
<summary><strong>Завершено — Wave 0 (UI-оболонка, Quarto-рушій, 61 модуль, поліровка, мобайл)</strong></summary>

- [x] **Архітектура та спеки:** `PRD.md`, `DB_SCHEMA.md` (8-табличне ядро P0), `API_CONTRACTS.md` (Resource-First REST), `ARCHITECTURE.md` (`app/infra/` + вертикальні слайси), правила агентів (`AGENTS.md`, `frontend/AGENTS.md`, `backend/AGENTS.md`, `.agents/agents/*`).
- [x] **`P0-01` PyCharm Islands UI:** `TopBar` + `ToolRail` (делікатний liquid glass), 100vh Головна (`BE`, `EBD`, `Math`, `Update log`, `Швидкий доступ`, `TerminalFacts`), `Автори`, темна (матовий обсидіан) + тепла паперова світла тема.
- [x] **`P0-02` & `P0-03` Markdown/Quarto + Міграція:** 61 `.md` модуль + 20 медіафайлів; `callouts`, `panel-tabset`, `columns`, `KaTeX`, `Mermaid`, `Shiki`, `На цій сторінці` TOC, розширення читалки (`820 → 980 → 1100px`), вирівняні `48px` хедери, `@media print`.
- [x] **Ізольований Pyodide + UX/Mobile поліровка:** Web Worker (`pyodide.worker.ts`), `Stop` + 15 с таймаут, багаторядковий `stdin`, дружні українські помилки, `CodeMirror 6` (`line-height: 1.68`) + `Matplotlib`, пройдено мобільний аудит (`360px`/`375px`, 0 overflow).

</details>

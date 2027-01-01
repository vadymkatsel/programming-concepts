# Backlog — Programming Concepts Platform

> Живий трекер без Jira: один погляд зверху вниз показує, що зараз у фокусі, що в черзі й що вже завершено.

---

## Поточний фокус

- **Етап:** **Wave 5 — Post-MVP Аудит, Рефакторинг та Ізоляція середовищ** (гілка `refactor/post-mvp-audit`) — **Batches 1–5 завершено й перевірено фінальним `code-critic` та 8/8 E2E (`qa01-audit.mjs`); готово до злиття у `v3-react`. Далі: `OPS-02` та фінальний `P1-03`.**
- **Завершено:** ✅ **Wave 0** (UI-оболонка, Quarto-рушій, 61 модуль, Pyodide Worker, мобайл) · ✅ **Wave 1** (інфраструктура, `P0-04` Auth, `OPENAPI-SYNC`, `P0-05` Адмінка, `P0-06a` CSV-імпорт + Bulk-Detach, `P0-06b` референс-гайд, нова `AuthorsPage`) · ✅ **Wave 2** (`P0-07`, `P0-08`, `QA-01`, фікси пулу Supavisor + CORS-safe `500`) · ✅ **Wave 3** (`CONTENT-01`, `CONTENT-02`, `P1-04`, `P1-05`, `P1-06`, `P1-01 Beta`, Pyodide `#| autorun`, `README.md`, «Про сайт / Музей версій») · ✅ **Wave 4** (`P1-02`, `P1-07` закомічено `c148e44` / `ade5e06`; з `P1-03` лишилось лише опційне AI-автооцінювання).
- **Опорні контракти:** [`PRD.md`](./PRD.md) · [`DB_SCHEMA.md`](./DB_SCHEMA.md) · [`API_CONTRACTS.md`](./API_CONTRACTS.md) · [`ARCHITECTURE.md`](./ARCHITECTURE.md)

---

## Активна черга

### Wave 4 — P1 (Moodle, Spotlight-онбординг)
- [x] **`P1-02` Moodle у таблиці захисту (Етапи A–D):** RAM-only `MoodleTokenContext` + опційне Fernet-збереження, `moodle_course_id` на потоках + синк завдань, збагачення `GET /table` (4 батч-запити, graceful fallback), `SubmissionPreviewModal`, компактна `TeacherNoteModal`, двостороння синхронізація `moodle-push` / `moodle-pull` (`defense_booking_moodle_sync`), SSRF-безпечний streaming-проксі `GET /moodle-file`, фікси за `code-critic`.
- [~] **`P1-03` Вбудований Moodle-грейдинг:** готовий фундамент `modules/grading/` (`/token/*`, `/moodle/courses/*`), Fernet vault та `B2` автоімпорт груп/студентів із Moodle API (`POST /streams/{id}/import-moodle`); залишилось лише опційне AI-автооцінювання.
- [x] **`P1-07` Інтерактивний spotlight-онбординг + Dia Welcome:** декларативний рушій `shared/tour/` (`SpotlightOverlay`, `WelcomeCurtain` з монохромним frosted-glass ефектом), реєстр `app/onboarding/tours.ts` (4 незалежні тури: `site_home`, `student_defenses`, `teacher_defenses`, `teacher_admin`), auto-skip відсутніх якорів `data-tour`, версіонована `localStorage`-мапа (`pc_tours_seen_v1`, автоматично обробляє перехід `слухач → викладач`), fallback на `OnboardingModal` для студентів на `< 768px`, тимчасовий DEV-only перемикач `DEV · Тури`.

### Wave 5 — Post-MVP Аудит, Рефакторинг та Ізоляція середовищ
- [x] **Batch 1 — Безпека та стабільність бекенду (`372c0d8`):** `autocommit=True` у `db.py`, `StreamingResponse` на `moodle-file`, JWT `aud="authenticated"` + `HS256` prod guard, міграція `004_batch1_hardening.sql` (`uq_stream_assignments_stream_moodle`, `left(..., 200/1000)`), `FOR UPDATE` + `role='student'`, pure ASGI `Cache-Control` middleware, `ILIKE` escape + `limit`, інваріанти `bookings`/`sessions`.
- [x] **Batch 2 — 80/20 оптимізація фронтенду (`479da93`):** `React.lazy` роути + `PyodideCell` (`ErrorBoundary` + `registerPrintTask`) + `manualChunks` (`716 → 277 kB gzip` на `/`), `MoodleAuthBridge` (0 зворотних імпортів + wipe при зниженні `isStaff`), фікс `parseMoodleTokenInput`, `UpdateLog` → TanStack Query, заміна `filter: blur(...)` на радіальні градієнти, чистка `@codemirror/theme-one-dark` і мертвих `DateTimeInput`-утиліт.
- [x] **Batch 3 — Тестовий фундамент (`f41104e`):** `backend/tests/conftest.py` із `FakeAsyncConnection(tx_writes)`, заміна mock-echo тестів, `DELETE /sessions`, `401/403` матриця, `MoodleClient` + `caplog`, JWKS ES256, `vitest` на фронті для 5 чистих утиліт.
- [x] **Batch 4 — DRY і декомпозиція монолітів (`a8cc98b`, `656ba9b`):** `4A` (`AlertBanner`, `apiFetchRaw`/`buildQuery`, `computeAssignmentMetrics`, `MoodleTokenInput`, `lastModule`) + точковий `4B` (`QueueRow`, `StreamFormModal`, `AssignmentFormModal`).
- [x] **Batch 5 — Прибирання мертвого коду й синхронізація доків (`656ba9b`):** видалено `require_moodle_token`, `ErrorCode.ALREADY_ONBOARDED`, `require_roles` (+ тест), мертві onboarding-хелпери, спрощено гілку `mine is False` у `defenses/services/sessions.py`, синхронізовано `DB_SCHEMA.md`, `API_CONTRACTS.md`, `BACKLOG.md`; перевірено `ruff`, `knip` та **8/8 E2E** (`qa01-audit.mjs`).
- [x] **`OPS-02` Ізоляція Dev / Prod БД (без спалювання 2-го слоту Supabase Cloud):** локальний стек `supabase start` (Docker: Postgres 17 + GoTrue Auth + Studio) із `supabase/config.toml`, `supabase/seed.sql`, `e2e/seed-local-auth.mjs` (`localhost`-guard) і резервними копіями `*.prod.local`. Перевірено `supabase db reset` (`001`–`004`), 4/4 реальних Postgres concurrency-тестів і локальний JWT.

### P2 — Студентський досвід та інтерактивність
- [ ] `P2-01` **Прогрес, закладки та аналітика (студент + викладач):** чекпоінти пройдених модулів, прогрес-бари по розділах у сайдбарі, особисті закладки ⭐ перед захистом/екзаменом, історія захистів і зведений прогрес груп (`GET /analytics/me`, `GET /analytics/groups?group_id=`).
- [ ] `P2-02` **Автотестовані вправи (Pyodide, `$0/міс`) + мікро-квізи перед захистом:** згорнута клітинка перевірки прямо всередині практик (`pyodide.worker.ts`, відкриті `stdin/stdout`-тести, збереження в `student_task_attempts`) та 3–5 швидких теоретичних self-check питань у кінці модуля (описуються в `.md`, 0 запитів до API).
- [ ] `P2-03` **Python Playground (`/playground`):** окрема повноекранна міні-IDE на базі нашого `CodeMirror 6 + Pyodide Worker + Matplotlib + stdin` зі збереженням сніпетів для швидкого тестування коду на парі чи з планшета без PyCharm.
- [ ] `P2-04` **Інтеграція з Eolymp Space API:** легкий проксі `app/infra/eolymp.py` (без `iframe`) — показ статусу задач Eolymp (`4/5 AC ✅`) студенту в кабінеті та викладачу прямо в таблиці захисту поруч із Moodle.
- [ ] `P2-05` **Лекції та презентації (Markdown-слайди) + роль `lecturer`:** стандартний `.md` із `type: slides` у шапці та розділювачем слайдів `---` (як у Marp / Slidev / Reveal.js) поверх нашого `MarkdownRenderer` (Shiki, KaTeX, Mermaid, Pyodide); легкий `SlideDeck.tsx` (стрілки `←`/`→`, fullscreen `F`, перемикач «Слайди / Конспект», автоматична індексація в пошуку `Ctrl+K`, 0 бінарників у Git). Єдиним батчем додається проміжна роль **`lecturer`** (`ALTER TYPE user_role`, таблиця `stream_lecturers`, проміжні права між `teacher` і `superadmin`: створення/ведення власних потоків і груп, призначення `teacher`, керування лекціями).

### P3 — Інфраструктура, масштабування та Nice-to-have
- [ ] `P3-01` **Eolymp-like модуль оцінюваних задач (Server Sandbox Judge):** окремий слайс `modules/judge/` (`coding_problems`, `problem_test_cases`, `problem_submissions`) та гібридний flow: «Запустити» на відкритих прикладах у браузері (Pyodide), «Надіслати (Submit)» → серверний ізольований sandbox (Piston / Judge0 у Docker на окремому VPS, якщо KSE виділить бюджет) із прихованими `stdin/stdout`-тестами та вердиктами (`AC / WA / TLE / RE`).
- [ ] `P3-02` **Міні-редактор `.md` та GitHub API-синхронізація структури:** швидкі текстові правки в модулях (`POST /courses/{slug}/modules/{module_id}/commit`) і Етап 2 для `P1-01` (перейменування розділів/модулів у UI + коміт оновленого `content/courses.yaml`).
- [ ] `P3-03` **Адмін-розширення (`preassigned_roles`, заміни, Audit Log):** pre-assign викладачів/лекторів (після батчу `P2-05`) до першого Google OAuth логіну, гостьові захисти (заміни колег) та журнал критичних дій адмінів (`Audit Log`).
- [ ] `P3-04` **Інфра та гнучкість (`OPS-01`, `ARCH-02`):** політика очищення БД (`Data Retention`: старі `preassigned_students`, `cancelled` тікети > 90 днів, покинуті `draft`, неактивні слухачі > 1 року) та feature flags потоку (`streams.features JSONB`).
- [ ] `P3-05` **Косметика (`OPT-01`):** сезонний декор (гірлянда/сніг із перемикачем).

---

<details>
<summary><strong>Завершено — Wave 3 (Контент-рушій, Пошук, PDF, Картка оцінок, P1-01 Beta, Музей версій)</strong></summary>

- [x] **`CONTENT-01` Автододавання курсів (Quarto-style `content/courses.yaml`):** build-time генератор `manifest.generated.ts`, автопідхоплення невписаних `.md` як прихованих чернеток, без хардкоду `'be' | 'ebd' | 'math'`.
- [x] **`CONTENT-02` Адаптація контент-агентів і скілів (`.agents/`):** перенесено й адаптовано `curriculum-orchestrator`, `educational-designer`, `educational-critic` (read-only), `/generate-practice`, `/batch-generate-practice` та `.agents/content/*` під `.md`, мінімальний YAML, `{pyodide}`, `sources/` і `content/courses.yaml`.
- [x] **`P1-04` Пошук (`Ctrl+K` / `Ctrl+Л`):** build-time `search-index.json` (912 записів, `154.1 KB` gzip) + лінивий `MiniSearch` (0 запитів до API, ре-ранкінг, групування по модулях до 2 підрозділів).
- [x] **`P1-06` Картка оцінок і прогресу робіт студента:** перелік `stream_assignments` із `my_status` та `my_grade` на `/defenses` (`StudentAssignmentsProgress`).
- [x] **`P1-05` PDF-експорт (Editorial Client Print-to-PDF):** `printMode.ts` (`useSyncExternalStore` + `registerPrintTask`), світла A4-тема, print-only `Зміст`, розгортання `callout`/`code`/`tabset`, статичний `PyodideCell` + output, єдина `PDF`-кнопка в `.editorBar`.
- [x] **`P1-01` *(Beta / Lite)* Керування видимістю та порядком модулів:** слайс `modules/courses/` (`GET`, `PATCH /reorder`, `DELETE /overrides`, сортування проти deadlock, `skipAuth: true` + `s-maxage=120`) та вкладка «Модулі (Beta)» в `/admin`.
- [x] **Поліровка перед MVP:** ледачий `#| autorun: true` у `PyodideCell` (FIFO-черга + `IntersectionObserver`, 26 існуючих клітинок), курсовий glow у читалці, згруповані вкладки в `/admin`, англомовний `README.md` + `docs/assets/logo.svg`, оновлений `AGENTS.md` (скоупи `Update log`, заборона симулювати критиків, пропорційний білд).
- [x] **`OPT-02` «Про сайт» і Музей версій (`/about`):** журнальний макет, оновлений блок команди, 9 легких `.webp` (`v0`–`v3` dark), scrubbable-шкала `v0 → v0.5 → v1 → v2 → v3`, інтерактивний Before/After слайдер (`1..99%`), браузерна рамка з glow та Radix lightbox (`AuthorsPage` видалено, `/authors` редіректить на `/about`).

</details>

<details>
<summary><strong>Завершено — Wave 2 (Запис на захист P0-07 / P0-08, UX-поліровка, QA-01)</strong></summary>

- [x] **`P0-07` Панель викладача (`/defenses`):** бекенд `modules/defenses/` (`services/{sessions,bookings}.py`, `repositories/{sessions,bookings}.py`, `DbConn` / `DbConnDep`, TOCTOU-захищені транзакції, 3-кроковий swap, deadlock-free transfer, `backend-tests.yml` з `postgres:16`); фронтенд `TeacherDefensesWorkspace`, `SessionFormModal` (необов'язкова назва + пресети пар KSE 1–8), `Активні`/`Архів` із фільтром дат, `TeacherQueueTable` з інлайн-статусом/оцінкою/нотаткою та `Manual`/`Transfer`/`Reorder` модалками.
- [x] **`P0-08` Запис студента (`/defenses`):** приватна «лотерея» (`available_tickets_count` + `my_bookings`), атомарний `FOR UPDATE` запис, самостійний вихід без зсувів до `starts_at`, `BookTicketsModal`, `StudentTicketCard` (пілюля `#N`, `~HH:MM орієнтовно`, Google Calendar + `.ics`), оновлений `ProfilePage` (картки груп + deep-link `/admin?tab=groups&group=<id>`).
- [x] **Адмін UX та надійність БД:** `confirm_reassign` (`409 ALREADY_IN_GROUP` + `ConfirmModal`), `StreamsTab` кнопка `Приховати роботу`/`Показати` та inline quick-action на `409`, харденінг `AsyncConnectionPool` (`check_connection`, `max_idle=60`, `max_lifetime=300`, TCP keepalives) і CORS-safe `unhandled_error_handler` (`88 passed, 1 skipped`).
- [x] **`QA-01` E2E-аудит (Playwright, 3 ізольовані контексти):** `e2e/qa01-audit.mjs` (`.env.e2e` у `.gitignore`) — 5/5 `PASS` у потоці `AUDIT` (`G1`) із повним `finally`-прибиранням (RBAC, CSV BOM + ідемпотентність + `bulk-detach`, `Promise.all` + приватність, «Мадам Умна», часові вікна скасування).

</details>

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

# Architecture & Technical Specification

Цей документ описує високорівневу та низькорівневу архітектуру платформи **Programming Concepts**, вибір стеку, хостинг на безкоштовних тарифах під навантаження до 120 студентів, безпеку (Auth + Moodle token) та стратегію міграції контенту з Quarto.

---

## 1. Стек технологій та хостинг (\$0/міс)

| Шар | Технологія | Хостинг | Обґрунтування |
| :--- | :--- | :--- | :--- |
| **Frontend** | React 19 + Vite + TypeScript | **GitHub Pages** | Зберігається адреса `vadymkatsel.github.io/programming-concepts`. Безлімітна статика, 0 навантаження на бекенд під час читання курсів і запуску Pyodide. |
| **Backend API** | Python 3.12 + FastAPI + Pydantic v2 | **Vercel (Python Serverless)** | Знайома екосистема Python, суворі OpenAPI-контракти, швидкий холодний старт (~0.5–1.5 с замість 30–50 с у Render Free), автоматичне масштабування під пік 120 одночасних кліків. |
| **Database** | PostgreSQL 15+ | **Supabase Free Tier** | 500 MB сховища, повноцінні ACID-транзакції (`FOR UPDATE`) для черг. *Захист від паузи після 7 днів неактивності:* GitHub Actions cron-пінг раз на 3 дні. |
| **Auth** | Google OAuth 2.0 | **Supabase Auth** | Готовий OAuth + автооновлення сесій (Refresh Token) без постійного вильоту логіну. |
| **Course Content** | Markdown + Quarto-сумісні директиви | **GitHub Repo (`content/`)** | Single Source of Truth, версіонування, PR-и, нульове навантаження на БД. |

---

## 2. Високорівнева архітектура

```text
                       ┌──────────────────────────────────────┐
                       │    Browser (Student / Teacher / Admin)│
                       └──────────┬──────────────────┬────────┘
                                  │ Static + Pyodide │ HTTPS + Bearer JWT
                                  ▼                  ▼
             ┌──────────────────────────────┐  ┌──────────────────────────┐
             │  GitHub Pages (Static SPA)   │  │  Vercel (FastAPI API)    │
             │  - React App Shell           │  │  - JWT Verify + RBAC     │
             │  - Compiled Course Markdown  │  │  - Defense Booking Tx    │
             │  - Lazy Pyodide Runtime      │  │  - Groups & CSV Import   │
             └──────────────────────────────┘  │  - Module Order/Toggle   │
                                               │  - PB-Bridge Proxy (P1)  │
                                               └─────┬──────────────┬─────┘
                                                     │ SQL / Pool   │ HTTPS (P1)
                                                     ▼              ▼
                                        ┌──────────────────┐  ┌─────────────┐
                                        │    Supabase      │  │ Moodle API  │
                                        │  - Auth (Google) │  │ (KSE)       │
                                        │  - PostgreSQL    │  └─────────────┘
                                        └──────────────────┘
```

### Ключовий принцип розділення навантаження
- **Читання лекцій / запуск Python (90% трафіку):** 100% клієнтська сторона (GitHub Pages + WebAssembly Pyodide). Бекенд виконує лише 1 легкий запит `GET /api/v1/courses/{slug}/modules` для отримання актуального порядку та прапорців видимості модулів (кешується на клієнті).
- **Динаміка (10% трафіку):** авторизація, запис на захист, керування групами, PB-Bridge, трекінг прогресу.

### SPA-роутинг на GitHub Pages
Оскільки GitHub Pages обслуговує лише статику без серверного rewrite, для чистих URL (`/courses/be/loops`, `/defenses`) використовуємо стандартний SPA fallback через `404.html` (або `HashRouter`, якщо хочемо нульові редиректи на підшляху `/programming-concepts/`). Рекомендовано: `BrowserRouter` з `basename="/programming-concepts"` + `404.html` redirect-скрипт (вже знайомий патерн із `programming-concepts-stub`).

---

## 3. Авторизація, Сесії та Безпека

### 3.1. Чому JWT + Refresh Token і чому сесія не злітає
- Фронт (`github.io`) та бек (`vercel.app`) працюють на різних доменах, тому `HttpOnly` cookies будуть блокуватися сучасними браузерами як third-party cookies.
- Supabase Auth видає короткий **Access Token (JWT, ~1 год)** + **Refresh Token** із ротацією. Офіційний `@supabase/supabase-js` SDK на фронті прозоро оновлює access token у фоні — студенту не потрібно логінитись кожні 2 дні.
- **Миттєве застосування змін ролі:** FastAPI перевіряє підпис JWT (через JWKS / JWT Secret Supabase), але `role` та `group_id` читає з таблиці `profiles` у Postgres. Якщо `superadmin` зняв роль `teacher`, доступ закривається на наступному ж запиті.

### 3.2. Доменне обмеження (`@kse.org.ua`)
Захист на трьох рівнях (Defense in Depth):
1. **Google OAuth hint:** параметр `queryParams: { hd: 'kse.org.ua' }` показує лише університетські акаунти.
2. **Database Trigger / Supabase Auth Hook:** при створенні нового користувача перевіряється `email LIKE '%@kse.org.ua'` OR наявність email у таблиці `allowed_emails` (whitelist). Інші акаунти блокуються.
3. **FastAPI Dependency (`get_current_user`):** повторна перевірка домену/whitelist перед доступом до будь-якого захищеного ендпоінту.

### 3.3. Безпека Moodle-токена для PB-Bridge (P1)
> **Важливо про хешування:** хешувати (SHA-256) Moodle-токен перед збереженням не можна, бо хеш односторонній — бекенд не зможе відновити оригінальний токен для запиту до Moodle API. А шифрування на клієнті перед записом у `sessionStorage` не захищає від XSS, бо ключ шифрування теж доступний у JS.

Тому приймаємо наступну архітектуру безпеки:
1. **За замовчуванням — In-Memory Only (React Context / `useRef`):**
   - Токен **не записується** ні в `localStorage`, ні в `sessionStorage`, ні в БД.
   - Живе виключно в оперативній пам'яті відкритої вкладки; при перезавантаженні чи закритті вкладки автоматично зникає.
   - Передається на FastAPI тільки по HTTPS у заголовку `X-Moodle-Token`.
   - FastAPI проксує запити до Moodle API і **ніколи не логує** цей заголовок.
2. **Опційно (якщо викладачам знадобиться «Запам'ятати токен»):**
   - **Явна згода та дисклеймер (Opt-In Consent):** чекбокс «Запам'ятати токен на сервері» за замовчуванням вимкнений. Перед збереженням UI показує чітке повідомлення-попередження з обов'язковим підтвердженням:
     - токен дає програмний доступ до Moodle API від імені викладача;
     - токен зберігатиметься в БД у зашифрованому вигляді (`AES-256-GCM` / `Fernet`), ключ шифрування зберігається окремо в Environment Variables сервера;
     - викладач може видалити токен із платформи в 1 клік (а також відкликати його в налаштуваннях Moodle у будь-який момент);
     - відмова від відповідальності (disclaimer): збереження токена є добровільною опцією для зручності, викладач усвідомлює ризики стороннього зберігання облікових даних і за бажанням завжди може користуватися режимом без збереження (in-memory).
   - Токен один раз відправляється на FastAPI разом із прапорцем `consent_accepted: true`, шифрується на сервері ключем `MOODLE_TOKEN_ENCRYPTION_KEY`, що зберігається виключно у Vercel Environment Variables (поза БД).
   - У БД зберігається лише шифротекст та timestamp/версія прийнятої згоди; фронтенд ніколи не може прочитати токен назад, лише видалити (`DELETE`).

---

## 4. Контент-пайплайн: Міграція з Quarto в React

Аналіз існуючих `.qmd` файлів у `programming-concepts-course` виявив точний набір фіч, які необхідно зберегти при переході на React:

| Quarto-конструкція | Приклад у поточних курсах | Реалізація в React / Vite |
| :--- | :--- | :--- |
| **Callouts** | `::: {.callout-note title="..." collapse="true" appearance="minimal"}` (`note`, `tip`, `warning`, `important`, `caution`) | Кастомний `remark` плагін (`remark-quarto-blocks`) → компонент `<Callout variant title collapsible appearance />`. |
| **Tabsets** | `::: {.panel-tabset}` із заголовками вкладок | `remark-quarto-blocks` → компонент `<TabSet>` (збереження активної вкладки, перемикання без стрибків лейауту). |
| **Columns** | `::: {.column...}` | `remark-quarto-blocks` → CSS Grid `<Columns>`. |
| **Pyodide cells** | ```` ```{pyodide} ```` | Компонент `<PyodideCell />`: показує підсвічений код миттєво, а Pyodide WASM завантажує **лише після першого кліку «Run»** (singleton worker на всю сесію). |
| **Mermaid diagrams** | ```` ```{mermaid} ```` | Компонент `<MermaidDiagram />` (lazy import `mermaid`, синхронізація з dark/light темою). |
| **Math / LaTeX** | `$...$`, `$$...$$` | `remark-math` + `rehype-katex`. |
| **Code highlighting** | `python`, `json`, `bash`, `csv`, `markdown`, `text` | `shiki` (build-time або async highlight) + кнопка «Copy». |
| **Optional Auto-Check (P2)** | `::: {.practice-check id="task-1"}` | Згорнута плашка `<PracticePlayground taskId />` → розгортається редактор + прогін Python unit-тестів у Pyodide → `POST /api/v1/progress/tasks`. |

### Як працює поєднання GitHub + БД для модулів
1. Усі файли курсів зберігаються в `content/courses/{be,ebd,math}/.../*.md`.
2. Під час білду фронтенду (Vite) генерується статичний маніфест доступних `.md` файлів (`slug`, `file_path`, заголовки для TOC, індекс для пошуку).
3. У Supabase у таблиці `course_modules` зберігаються `order_index`, `section_title` та `is_visible`.
4. При відкритті курсу React мерджить статичний контент із актуальним порядком/видимістю з API. Якщо модуль прихований (`is_visible = false`), студенти його не бачать, а викладач бачить із бейджем «Приховано».

---

## 5. Дизайн-система, стилізація та об'єднання UI

Зберігаємо існуючу візуальну ідентичність із поточних `index.html` та `style.css`, побудувавши її на **4-рівневій розширюваній системі стилізації**:

1. **Токени (`frontend/src/shared/styles/tokens.css` + Tailwind CSS v4 `@theme`):** єдине джерело правди для всіх кольорів, шрифтів, радіусів (`6px / 10px / 14px`) і dark/light режимів.
   - **Dark Mode (default):** фон `#08090d`, картки `#0c0e17`, скляні панелі `rgba(13, 16, 25, 0.72)`, текст `#f1f5f9` / `#94a3b8`, акцент `#FF6500` + ambient grid (`36–48px`) та м'який aurora radial glow.
   - **Light Mode:** фон `#FCF7F8`, текст `#413C3A` / `#656d76`, акцент `#F97316`, код `#EEE7E9`.
   - **Типографіка:** UI/заголовки — `SF Pro / System UI`, основний текст — `Ubuntu`, технічний chrome, бейджі, табличні числа (`tabular-nums`) та код — `JetBrains Mono`.
2. **Базові примітиви (`frontend/src/shared/ui/`):** ~8–10 перевикористовуваних компонентів (`Button`, `GlassPanel`, `Input`, `Select`, `Modal`, `Tabs`, `Badge`, `StatusPill`, `DataTable`) на **Radix UI** (доступність) + **`CVA`** (`class-variance-authority`) + `cn()` (`clsx` + `tailwind-merge`) escape hatch для гнучкого розширення без дублювання.
3. **Унікальні фічі (`frontend/src/features/<name>/`):** композиція з `shared/ui/` + Tailwind для розкладки та опційний локальний `*.module.css` для складних унікальних ефектів (наприклад, кастомний hover `CourseCard`), що читає ті самі `var(--...)` токени.
4. **Контент курсів (`frontend/src/shared/markdown/prose.css`):** окремий ізольований CSS для рендеру `.md` лекцій (Quarto-колаути, табсети, формули KaTeX, таблиці, код).

### Єдина оболонка в стилі PyCharm Islands UI
Весь сайт побудований як набір скляних «острівців» (`islands`) із зазором `8px` на темному фоні `#08090d` (або `#FCF7F8` у світлій темі):
- **Top Header (`44px`):** `[>] Programming Concepts` зліва (повертає на `/`), у `/admin/*` — кнопка `← До сайту`; справа — `Шукати... (Ctrl+K)`, перемикач теми (`Dark/Light`), бейдж групи/ролі та аватар профілю (`/profile`).
- **Left Tool Window Rail (`64px` із міні-підписами):** фізично відокремлює глобальні сервіси від дерева курсу. Зверху: `Хаб` (`/`), `Курс` (відкриває останній/активний курс або згортає/розгортає панель `Project`), `Захист` (`/defenses`); знизу: `Адмін` (`/admin`), `Автори` (`/authors`), `GitHub`. На мобілці (`< 768px`) перетворюється на нижній `Bottom Tab Bar`.
- **Головна (`/` — Welcome Island):** 3 сталі картки-контейнери контенту (`be`, `ebd`, `math` — плашка `Активний` визначається автоматично наявністю хоч одного неархівного потоку `streams` із відповідним `content_slug`), 50/50 середній ряд (`Update log` + `Швидкий доступ`) та окремий острівець `TerminalFacts` знизу.
- **Дефолтний курс по кліку `Курс` на рейці:** пріоритет вибору — 1) останній відкритий юзером (`localStorage`), 2) `content_slug` потоку залогіненого студента (`GET /auth/me`), 3) перший активний курс, 4) останній курс у маніфесті.
- **Курс (`/courses/:slug/*`):** 3 острівці — **Left `Project` Island** (дропдаун перемикання курсу `BE / EBD / MATH` прямо в шапці `Project`, згорнуті секції `collapse-level: 1`, кнопка згортання `◂`), **Center Reader Island** (`max-w-[820px]`, хлібні крихти, `.course-prose`, `Pyodide` з темою `github-dark/light`), **Right `On this page` TOC Island** (власний скрол, клік-перехід, scroll-spy, кнопка згортання `▸`).
- **Сервіси (`/defenses`, `/profile`, `/admin/*`):** чистий головний острівець без зайвих бокових панелей.

---

## 6. Механіка запису на захист, тікетів та інтеграції таблиці викладача з Moodle

### Модель «1 робота = 1 тікет у черзі»
1. Кожен рядок у `defense_bookings` — це **1 конкретна робота (`assignment_id` з `course_assignments`) + 1 місце `queue_position`**.
2. На фронтенді студент може обрати одразу кілька робіт (до `session.max_tickets_per_student`) і натиснути «Записатися» один раз — бекенд в **одній PostgreSQL-транзакції** (`SELECT * FROM defense_sessions WHERE id = :session_id FOR UPDATE`) виділяє відповідну кількість окремих тікетів.
3. Перевірки домену всередині транзакції:
   - сесія має статус `open`;
   - `student.group_id` прив'язаний до `defense_session_groups` цієї сесії;
   - `existing_student_tickets + len(assignment_ids) <= session.max_tickets_per_student`;
   - жоден з обраних `assignment_id` ще не має у цього студента статусу `active` або `completed`;
   - кількість вільних місць у сесії `>= len(assignment_ids)`.
4. Пошук `K` найнижчих вільних позицій від `1` до `max_tickets` (де слот вважається зайнятим для всіх нескасованих статусів `status <> 'cancelled'`, щоб завершений під час пари тікет `#1` не ставав «вільним»):
   ```sql
   SELECT gs.pos
   FROM generate_series(1, :max_tickets) AS gs(pos)
   LEFT JOIN defense_bookings db
     ON db.session_id = :session_id
    AND db.queue_position = gs.pos
    AND db.status <> 'cancelled'
   WHERE db.id IS NULL
   ORDER BY gs.pos ASC
   LIMIT :requested_count;
   ```
5. **Приватність («лотерея»):** студентський API ніколи не повертає чужі імена або конкретні вільні номери — лише `available_tickets_count` та власні тікети студента. При скасуванні одного тікета номери інших студентів **не зсуваються**.

### Розрахунок приблизного часу (`estimated_start_at`)
Оскільки 1 позиція в черзі = 1 робота = `avg_duration_min`, формула для тікета на позиції `P` стабільна й лінійна:
$$\text{estimated\_start\_at} = \text{session.starts\_at} + (P - 1) \times \text{session.avg\_duration\_min}$$

### Єдина таблиця проведення захисту + опційний Moodle Token (P0 → P1)
- У **P0** викладач працює з компактною таблицею черги (`#`, `~Час`, `Студент`, `Група`, `Робота`, `Статус: active / completed / failed`). При закритті сесії всі `active`-тікети за замовчуванням переходять у `completed`, а тим, хто не здав, викладач ставить `failed` (що розблоковує їм перезапис на наступну сесію).
- У **P1** прямо над цією ж таблицею додається поле вводу **Moodle Token** (in-memory на поточну сесію за замовчуванням):
  - якщо токена немає — колонки Moodle приховані, показується ненав'язлива плашка *«Paste Moodle token to load submissions & push grades»*;
  - якщо токен введено і в `course_assignments` задано `moodle_assignment_id` — у таблиці вмикаються колонки **«Сабміт (Moodle)»** (текст, лінк на Google Doc / GitHub, файл або бейдж відсутності сабміту) та **«Оцінка → Moodle»** (інпут балу + кнопка *«Виставити»*, яка одним запитом пушить оцінку в Moodle API і переводить тікет у `completed`).

---

## 7. Архітектура коду (ADR): Vertical Slice (FastAPI) & Feature-Based (React)

Відмовляємось від важкої Clean Architecture (зайві шари інтерфейсів і маперів) та класичної «горизонтальної» 3-шарової структури на користь **вертикальних зрізів по бізнес-фічах**.

### 7.1. Бекенд (FastAPI) — Vertical Slice Modular Monolith

```text
backend/app/
├── main.py                # Збірка FastAPI app + реєстрація роутерів слайсів
├── infra/                 # Технічна інфраструктура: config, db (psycopg3), auth (JWT/RBAC), moodle (P1), errors
└── modules/               # Вертикальні бізнес-слайси (1 ресурс = 1 префікс = 1 папка)
    ├── auth/              # /auth (me, onboarding)
    ├── groups/            # /streams, /groups (потоки, групи, довідник робіт, CSV імпорт)
    ├── defenses/          # /defenses (сесії, тікети, таблиця захисту)
    ├── users/             # /users (ролі, переведення студентів — superadmin)
    ├── courses/           # /courses (порядок і видимість модулів, P1)
    └── grading/           # /grading (вбудоване пакетне автооцінювання Moodle, P1)
```

#### Як стандартизувати слайси в Python без C#-бойлерплейту (`IEndpoint` / `IService`)
У Python замість жорсткої ієрархії класів та інтерфейсів контрактом виступає **конвенція модуля + типізація Pydantic + `Depends()`**:

1. **Єдина точка входу слайсу (`router.py`):** кожен модуль у `app/modules/<slice>/` експортує `router: APIRouter` зі своїм ресурсно-орієнтованим префіксом. Головний `app/main.py` підключає їх під `/api/v1` — додавання нового сервісу не змінює жодного існуючого слайсу (OCP).
2. **Суворий контракт I/O (`schemas.py`):** кожен ендпоінт приймає типізовані Pydantic v2 моделі й повертає явний `response_model=...`. Це замінює C#-івські DTO-контракти, валідує дані в рантаймі й автоматично генерує `/openapi.json` для TypeScript.
3. **Адаптивна внутрішня структура (без штучних файлів):**
   - *Простий слайс* (`courses`, `users`): `router.py` + `schemas.py` (+ `repository.py`).
   - *Середній/складний слайс* (`defenses`, `groups`, `grading`): `router.py` (HTTP + `Depends`) → `service.py` (доменні бізнес-правила) → `repository.py` (чистий параметризований SQL на `psycopg3`).
4. **Чітка межа між `infra/` та `modules/`:** уся технічна інфраструктура (БД-пул, перевірка JWT, клієнт Moodle `infra/moodle.py`, глобальні помилки) живе в `app/infra/`. Слайси `defenses/` і `grading/` обидва незалежно користуються `app/infra/moodle.py` і нічого не знають одне про одного.
5. **Межі між слайсами:** слайс А не імпортує `repository.py` слайсу Б. Якщо для тестів потрібен формальний контракт як `interface` у C# — використовуємо `typing.Protocol`.

### 7.2. Фронтенд (React + TypeScript) — Feature-Based + TanStack Query

```text
frontend/src/
├── app/                   # Router, Providers (Auth, Theme, QueryClient), Unified AppShell
├── pages/                 # Тонкі сторінки-композитори під URL-роути
├── features/              # Вертикальні фічі (кожна: components/, api.ts, hooks.ts)
│   ├── auth/              # Login, Onboarding, RoleGuard
│   ├── courses/           # CourseSidebar, ModuleView, CourseHub
│   ├── defenses/          # SessionList, BookingForm, QueueCard, CalendarButton
│   ├── teacher/           # SessionManager, QueueTable, ModuleOrder (P1), PbBridge (P1)
│   └── admin/             # UsersTable, GroupsManager, CsvImportModal
└── shared/
    ├── ui/                # Базовий UI-кіт (Button, Card, Modal, Badge)
    ├── markdown/          # Remark-плагін (Quarto callouts/tabsets), PyodideCell, Mermaid
    ├── lib/               # API-клієнт, Supabase client, Google Calendar URL/.ics, generated OpenAPI types
    └── styles/            # tokens.css (дизайн-система)
```

- **Server State:** `TanStack Query` (кеш, рефетч, інвалідація після мутацій).
- **Client UI State:** `React Context` (тема, сесія, in-memory Moodle token).
- **Синхронізація контрактів:** `openapi-typescript` генерує TS-типи прямо з `/openapi.json` FastAPI, тому будь-яка зміна полів у `schemas.py` миттєво підсвічується компілятором TypeScript на фронті.

### 7.3. Зафіксовані архітектурні рішення та межі (ADR-нотатки)

1. **Форматні парсери та рушій імпорту (`modules/groups/roster_import/`):** рознесені на окремі чисті модулі (`types.py`, `csv_parser.py`, `moodle_parser.py`, `engine.py`) за тим самим принципом, що й `repositories/` — без базових класів і зайвої абстракції.
2. **Розбиття SQL-шару слайсу:** якщо `repository.py` слайсу обслуговує кілька підресурсів і переростає ~500 рядків, розбиваємо його на пакет `repositories/<subresource>.py` (як у `modules/groups/repositories/{streams,assignments,groups,roster}.py`) із прямими імпортами модулів — без ORM, без barrel-ре-експортів і без зайвих generic-інтерфейсів (`IRepository<T>`).
3. **Централізований RBAC та 403-аудит:** усі дозволи та скоуп-гарди зосереджені в `app/infra/permissions.py` (перемикання прав ролі, як-от `CSV_CREATE_GROUPS`, в 1 рядок), а глобальне логування відмов `403` — у `app/infra/errors.py`.
4. **Конкурентність та відсутність зовнішніх черг:** під `$0/міс` (Vercel Serverless + Supabase Free Tier) немає Redis / Celery / RabbitMQ — запити серіалізує сам PostgreSQL через ACID-транзакції, `SELECT ... FOR UPDATE` (пік 120 студентів на запис у чергу захисту), `ON CONFLICT`, часткові `UNIQUE`-індекси та SQL-гард `AND p.role = 'student'`. На фронті гонки асинхронних запитів (як-от `dry_run` + whitelist у `CsvImportModal`) відсікаються через монотонний лічильник `requestSeqRef` (last-request-wins) і блокування `isBusy`. Індекси нормалізованого email (`lower(trim(email))`) та `preassigned_students(group_id)` додані в `supabase/migrations/002_indexes.sql`, а case-insensitive унікальний індекс `idx_groups_stream_lower_name` на `public.groups (stream_id, lower(trim(name)))` — у `supabase/migrations/002_indexes.sql` (`create_group_if_missing` використовує `ON CONFLICT DO NOTHING`).
5. **Глобальна роль + скоуп через `teacher_groups` (модель «1 курс = 1 інстанс»):** `profiles.role` (`student` / `teacher` / `superadmin`) задає роль користувача в межах платформи, а видимість і доступ викладача до конкретних потоків/груп обмежуються таблицею `teacher_groups` і політикою `TEACHER_SCOPE_POLICY` у `permissions.py`. **Чому так:** платформа створена як легкий компаньйон для *одного курсу* (паралельні треки `BE` / `EBD` / `Math` одного предмету), а не як загальноуніверситетський Moodle. У межах одного предмету людина не буває одночасно першокурсником-студентом і викладачем; натомість колишнього студента можна в 1 клік перевести в `teacher` (історія його захистів зберігається, зі студентських списків він автоматично виключається). Для іншого предмету (наприклад, статистики) розгортається окремий інстанс платформи зі своєю БД. Це свідомо усуває зайву складність подвійних ролей в БД і перемикачів режимів в UI (`/defenses`, `/admin`).

### 7.4. Відомі обмеження (свідомий скоуп: один заклад, один курс-інстанс)

Платформа — компаньйон поверх Moodle, а не заміна LMS: Moodle лишається джерелом правди для журналу оцінок і зарахувань. Нижче — свідомі межі скоупу, які за потреби закриваються точковими міграціями (`supabase/migrations/00X_*.sql`), а не зміною архітектурного стилю.

1. **Домен закладу в БД-тригері:** фронт (`VITE_ALLOWED_DOMAIN` у `shared/lib/config.ts`, розпізнавання помилок за кодами `FORBIDDEN_DOMAIN` / `42501`) і бекенд (`ALLOWED_EMAIL_DOMAIN`) уже конфігуруються через env (`TECH-01` виконано); при клонуванні під інший заклад достатньо замінити 1 рядок домену в тригері `handle_new_auth_user()`.
2. **Немає повного циклу оцінювання:** оцінка живе на тікеті захисту (`defense_bookings.grade`); журнал з вагами, рубрики, дедлайни й сабміти не реалізуються — оцінки пушаться в Moodle (`P1-02`).
3. **Немає вмикання/вимикання сервісів на рівні потоку:** захисти, Pyodide тощо доступні всім потокам однаково. За потреби закривається через `streams.features JSONB` (`ARCH-02`).
4. **Мультикурсовий режим в одному інстансі (поза скоупом):** оскільки ролі глобальні (див. §7.3 п. 5), сценарій «одна людина одночасно студент потоку A і викладач потоку B в одній БД» свідомо не підтримується; якщо колись знадобиться об'єднати різні предмети в одному інстансі, перехід робиться через `stream_members(stream_id, user_id, role)`.
5. **Керування контентом і структурою (`CONTENT-01` + `P1-01 Lite/Beta` vs CMS):**
   - **Поточне рішення (Docs-as-Code + оперативні оверрайди):** тексти `.md`, структура курсів і назви розділів живуть у Git (`content/courses.yaml` + YAML frontmatter у `.md`; невписані `.md` автопідхоплюються як приховані чернетки). Слайс `P1-01` свідомо обмежений **оперативним** керуванням у `public.course_modules` — перемиканням видимості (`is_visible`) та порядком (`order_index`) з Edge CDN-кешем (`s-maxage=120`), без перейменування розділів/модулів у БД.
   - **Чому обмежились цим (а не Git-CMS прямо зараз):** зміна видимості за хвилину до пари має працювати без 2–3 хв перезбірки GitHub Actions і без засмічення `git log` технічними комітами `hide/show`. Для CS-викладачів редагування `.md` в IDE зручніше й надійніше.
   - **План на майбутнє (якщо знадобиться додавання/правка контенту з браузера без IDE):** дві безболісні опції без переписування архітектури й без перенесення текстів у БД — (а) вбудований слайс `P3-02` (2-колонковий `CodeMirror 6` + live-прев'ю `MarkdownRenderer` поверх GitHub Contents API), або (б) zero-code Git-backed CMS на кшталт `Pages CMS` (`.pages.yml` у корені репо) для редагування `.md` і `courses.yaml` напряму в Git.

### 7.5. Червоні лінії `$0/міс` бюджету (Free-Tier Guardrails)

Для 120 активних студентів + 5 викладачів поточний стек витрачає < 5% безкоштовних лімітів (Vercel Hobby, Supabase Free 500 MB / 5 GB egress, GitHub Pages 100 GB). Щоб нові фічі ніколи не спалили квоти, діють 4 жорсткі правила:
1. **Жодного агресивного polling:** не ставити `refetchInterval < 30s` і завжди тримати `refetchIntervalInBackground: false`; покладатись на `staleTime` (30–120 с), Edge CDN-кеш (`s-maxage=120` для публічних GET) та інвалідацію після мутацій.
2. **Жодних записів у БД «на кожен клік/скрол»:** у майбутніх `P2-01` / `P2-02` писати в БД лише значущі події («модуль пройдено», «задача здана `passed`»), а не кожен запуск Pyodide.
3. **Уся важка статика — тільки на GitHub Pages:** зображення курсів, `search-index.json`, PDF-модулі (`P1-05`) ніколи не роздаються через Vercel API чи Supabase Storage.
4. **Батчинг для зовнішніх API (Moodle `P1-02`/`P1-03`):** через таймаути Vercel Serverless (10–60 с) уникати послідовних циклів на 100+ HTTP-запитів; використовувати батч-методи Moodle (`mod_assign_save_grades` — 1 запит на всю відомість сесії) або чанки по 5–10 студентів із прогрес-баром на фронті.

### 7.6. Життєвий цикл сутностей та закриття семестру

Загальне правило: **порожнє / тестове можна видалити фізично (`DELETE`), усе з історією — мʼяко закривається/архівується**, щоб не втрачати оцінки й записи.

| Сутність | Мʼяке закриття | Фізичний `DELETE` | Що відбувається |
| :--- | :--- | :--- | :--- |
| **Потік** (`streams`) | `is_archived = true` («Архівувати потік») | Лише якщо немає груп і сесій | Нові сесії/записи блокуються; студенти переходять у read-only архів (історія та курси лишаються); групи зникають із робочого профілю викладача. |
| **Група** (`groups`) | `is_active = false` (вимкнути «Активна група») | Лише якщо немає зареєстрованих `profiles` і сесій (`preassigned_students` видаляються каскадом) | Для розформованої/злитої групи посеред семестру: зникає з активних списків і закриває новий запис на захисти (`g.is_active = TRUE` у API), історія оцінок зберігається. |
| **Робота потоку** (`stream_assignments`) | `is_active = false` («Приховати роботу») | Лише якщо на неї немає записів | Нові записи на цю роботу блокуються, старі оцінки й рядки в таблицях лишаються цілими. |
| **Сесія захисту** (`defense_sessions`) | `status = 'closed'` | Лише якщо 0 нескасованих записів | Запис зупиняється, сесія переходить в «Архів», статуси тікетів не чіпаються (можна доставити оцінки / запушити в Moodle / перенести `active`). |
| **Студент** (`profiles` / `preassigned_students`) | `detach` / `bulk-detach` (`group_id = NULL`, «Слухач») | `preassigned_students` видаляються каскадом разом із групою | Історія захистів зберігається, нові захисти закриті. У кінці семестру вручну відкріплювати студентів **не потрібно** — достатньо архівувати потік. |

**Чекліст кінця семестру (3 кроки):**
1. Закрити останні відкриті сесії захисту (`open` → `closed`) і допушити оцінки в Moodle.
2. Архівувати потік (`Архівувати потік`) — усі його групи та студенти автоматично перейдуть у read-only архів.
3. На новий семестр створити новий потік → привʼязати курс Moodle → запустити **`Імпорт із Moodle`**.

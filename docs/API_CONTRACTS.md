# API Contracts (FastAPI)

**Base URL (prod):** `https://<api-project>.vercel.app/api/v1`  
**Формат:** JSON (`application/json`), UTF-8, ISO-8601 UTC timestamps (`2026-12-20T12:00:00Z`).  
**Авторизація:** заголовок `Authorization: Bearer <supabase_access_token>` для всіх захищених ендпоінтів.  
**Автогенерація типів:** FastAPI генерує `/openapi.json`, з якого фронтенд генерує TypeScript-клієнт/типи (`openapi-typescript`).

---

## 1. Єдиний формат помилок

```json
{
  "error": {
    "code": "SESSION_FULL",
    "message": "У цій сесії захисту вже немає вільних місць.",
    "details": {}
  }
}
```

Стандартні коди помилок:
- `401 UNAUTHORIZED` — відсутній або невалідний JWT.
- `403 FORBIDDEN_DOMAIN` — email не належить до дозволеного домену / whitelist.
- `403 FORBIDDEN_ROLE` — недостатньо прав (`teacher` / `superadmin`).
- `403 GROUP_NOT_ALLOWED` — студент намагається записатися в сесію чужої групи/викладача.
- `409 ALREADY_BOOKED` — студент уже має активний запис у цій сесії.
- `409 SESSION_FULL` — досягнуто `max_students`.
- `409 SESSION_NOT_OPEN` — сесія у статусі `draft` або `closed`.
- `422 INVALID_WORK_ITEMS` — перевищено `max_assignments_per_booking` або недопустимий `work_type`.

---

## 2. Auth & Onboarding (MVP)

### `GET /me`
Повертає поточний профіль, роль, групу (якщо студент) або список закріплених груп (якщо викладач), та прапорець `needs_onboarding`.
- **Auth:** будь-який авторизований користувач.
- **Response `200`:**
```json
{
  "id": "uuid",
  "email": "student@kse.org.ua",
  "full_name": "Олена Коваленко",
  "avatar_url": "https://...",
  "role": "student",
  "group": {
    "id": "uuid",
    "name": "BE-1",
    "course_slug": "be",
    "teachers": [{ "id": "uuid", "full_name": "Вадим Кацель" }]
  },
  "needs_onboarding": false
}
```

### `GET /onboarding/groups`
Список активних груп із їхніми викладачами для екрана першого вибору групи студентом.
- **Auth:** `student` (коли `group_id IS NULL`).
- **Response `200`:** масив `{ id, name, course_slug, course_title, teachers: [{ id, full_name }] }`.

### `POST /me/onboarding`
Прив'язує нового студента до обраної групи (одноразово; подальші зміни робить `superadmin`).
- **Auth:** `student` (тільки якщо `group_id IS NULL`, інакше `409 ALREADY_ONBOARDED`).
- **Request:**
```json
{
  "group_id": "uuid",
  "full_name": "Олена Коваленко"
}
```
- **Response `200`:** оновлений об'єкт профілю (`GET /me`).

---

## 3. Courses & Modules (MVP + P1)

### `GET /courses`
Публічний список опублікованих курсів для Головної сторінки та навбару.
- **Auth:** публічний (опціонально JWT).
- **Response `200`:** `[{ id, slug, title, description, sort_order }]`.

### `GET /courses/{slug}/modules`
Повертає впорядкований список модулів курсу для сайдбару.
- Для `guest` / `student`: лише модулі з `is_visible = true`.
- Для `teacher` / `superadmin`: усі модулі включно з прихованими (`is_visible: false`).
- **Response `200`:**
```json
{
  "course_slug": "be",
  "modules": [
    {
      "id": "uuid",
      "slug": "loops/for-loops-ps",
      "section_title": "Цикли: while та for",
      "title": "Цикл for",
      "file_path": "content/courses/be/loops/for-loops-ps.md",
      "order_index": 4,
      "is_visible": true
    }
  ]
}
```

### `PATCH /teacher/courses/{slug}/modules/reorder` *(P1)*
Масове оновлення порядку та видимості модулів курсу.
- **Auth:** `teacher` | `superadmin`.
- **Request:**
```json
{
  "modules": [
    { "id": "uuid", "order_index": 0, "is_visible": true },
    { "id": "uuid", "order_index": 1, "is_visible": false }
  ]
}
```
- **Response `200`:** оновлений список модулів.

---

## 4. Defense Sessions & Queue (MVP)

### 4.1. Student Endpoints

#### `GET /defenses/sessions`
Список сесій захисту, доступних поточному студенту (фільтрується за `student.group_id` і статусом `open`, або показує також сесії, де у студента вже є активний запис).
- **Auth:** `student` (з призначеною групою).
- **Response `200`:**
```json
{
  "sessions": [
    {
      "id": "uuid",
      "title": "Захист практичних #3–4",
      "description": "Приготуйте запущений IDE та файл рішення",
      "teacher": { "id": "uuid", "full_name": "Вадим Кацель" },
      "location_or_link": "https://zoom.us/j/...",
      "starts_at": "2026-12-20T12:00:00Z",
      "ends_at": "2026-12-20T14:00:00Z",
      "avg_duration_min": 10,
      "max_students": 12,
      "active_bookings_count": 5,
      "max_assignments_per_booking": 2,
      "allowed_work_types": ["Практика", "Домашка"],
      "status": "open",
      "my_booking": {
        "id": "uuid",
        "queue_position": 3,
        "estimated_start_at": "2026-12-20T12:30:00Z",
        "items": [
          { "work_type": "Практика", "work_label": "Практична №4" }
        ],
        "created_at": "2026-12-19T10:15:00Z"
      }
    }
  ]
}
```

#### `POST /defenses/sessions/{session_id}/bookings`
Атомарно записує студента на **найнижче доступне порядкове місце** (`queue_position`).
- **Auth:** `student`.
- **Request:**
```json
{
  "items": [
    { "work_type": "Практика", "work_label": "Практична №3" },
    { "work_type": "Практика", "work_label": "Практична №4" }
  ]
}
```
- **Response `201`:**
```json
{
  "id": "uuid",
  "session_id": "uuid",
  "queue_position": 2,
  "estimated_start_at": "2026-12-20T12:10:00Z",
  "items": [
    { "work_type": "Практика", "work_label": "Практична №3" },
    { "work_type": "Практика", "work_label": "Практична №4" }
  ],
  "status": "active",
  "created_at": "2026-12-19T10:20:00Z"
}
```

#### `DELETE /defenses/bookings/{booking_id}`
Вихід студента з черги (`status = 'cancelled'`). Номери інших студентів у черзі **не зсуваються**.
- **Auth:** `student` (власник запису).
- **Response `204`:** No Content.

---

### 4.2. Teacher Endpoints

#### `GET /teacher/defenses/sessions`
Усі сесії поточного викладача (або всі сесії для `superadmin`), із лічильниками записів.
- **Auth:** `teacher` | `superadmin`.

#### `POST /teacher/defenses/sessions`
Створення нової сесії захисту для обраних груп викладача.
- **Auth:** `teacher` (тільки для груп із `teacher_groups`) | `superadmin`.
- **Request:**
```json
{
  "title": "Захист практичних #3–4",
  "description": "Приготуйте код і Eolymp",
  "group_ids": ["uuid-be-1", "uuid-be-2"],
  "location_or_link": "https://zoom.us/j/...",
  "starts_at": "2026-12-20T12:00:00Z",
  "ends_at": "2026-12-20T14:00:00Z",
  "avg_duration_min": 10,
  "max_students": 12,
  "max_assignments_per_booking": 2,
  "allowed_work_types": ["Практика", "Домашка"],
  "status": "open"
}
```
- **Response `201`:** створена сесія.

#### `PATCH /teacher/defenses/sessions/{session_id}`
Оновлення параметрів сесії або зміна статусу (`draft` ↔ `open` ↔ `closed`).
- **Auth:** `teacher` (власник сесії) | `superadmin`.

#### `GET /teacher/defenses/sessions/{session_id}/queue`
Повна впорядкована черга активних записів сесії (плюс приблизний час для кожного студента).
- **Auth:** `teacher` (власник сесії) | `superadmin`.
- **Response `200`:**
```json
{
  "session_id": "uuid",
  "queue": [
    {
      "booking_id": "uuid",
      "queue_position": 1,
      "estimated_start_at": "2026-12-20T12:00:00Z",
      "student": {
        "id": "uuid",
        "full_name": "Іван Петренко",
        "email": "ipetrenko@kse.org.ua",
        "group_name": "BE-1"
      },
      "items": [
        { "work_type": "Практика", "work_label": "Практична №4" }
      ],
      "created_at": "2026-12-19T10:01:02Z"
    }
  ]
}
```

#### `DELETE /teacher/defenses/sessions/{session_id}`
Видалення сесії (дозволено для `draft` або `superadmin`).

---

## 5. Admin Endpoints (`superadmin`, MVP)

### `GET /admin/users?role=&group_id=&q=`
Список користувачів із фільтрацією та пошуком.

### `PATCH /admin/users/{user_id}`
Зміна ролі (`student` / `teacher` / `superadmin`) та/або переведення студента в іншу групу (`group_id`).
- **Request:**
```json
{
  "role": "teacher",
  "group_id": null
}
```

### `GET /admin/groups` & `POST /admin/groups` & `PATCH /admin/groups/{group_id}`
CRUD навчальних груп та прив'язка викладачів (`teacher_ids: uuid[]`).

### `POST /admin/groups/{group_id}/import-csv`
Масовий імпорт студентів із експортованого CSV Moodle (`multipart/form-data` файл `.csv`).
- Парсить колонку email (автодетекція стандартних заголовків Moodle: `Email address`, `Електронна адреса`, `email`) та ПІБ.
- Для вже зареєстрованих користувачів одразу оновлює `profiles.group_id`.
- Для ще незареєстрованих робить `UPSERT` у `preassigned_students`.
- **Response `200`:**
```json
{
  "group_id": "uuid",
  "updated_existing_profiles": 18,
  "preassigned_new_emails": 14,
  "skipped_rows": 0,
  "errors": []
}
```

---

## 6. Майбутні контракти (P1 / P2 — Placeholder Specs)

### 6.1. PB-Bridge Integration *(P1)*
Усі запити приймають заголовок `X-Moodle-Token: <token>` (не логується) або використовують серверно зашифрований токен, якщо тічер його зберіг.
- `POST /teacher/pb-bridge/courses` — отримати список курсів/завдань із Moodle.
- `POST /teacher/pb-bridge/grade-batch` — запустити автоперевірку/оцінювання вибраного завдання Moodle за логікою PB-Bridge.
- `POST /teacher/pb-bridge/token` — опційне зашифроване збереження токена на сервері (у body обов'язково `{ "token": "...", "consent_accepted": true, "consent_version": "v1" }`; без `consent_accepted: true` повертає `422`).
- `DELETE /teacher/pb-bridge/token` — негайне видалення збереженого токена з БД.

### 6.2. Міні-редактор контенту *(P2)*
- `POST /teacher/courses/{slug}/modules/{module_id}/commit` — дрібна правка `.md` із прямим комітом у GitHub через GitHub API (у body: `content`, `commit_message`).

### 6.3. Прогрес і Аналітика *(P2)*
- `PUT /progress/modules/{module_id}` — відмітити модуль як прочитаний/пройдений (`is_completed: bool`).
- `POST /progress/tasks` — зберегти результат прогону опційної Pyodide-задачі (`module_id`, `task_key`, `passed`).
- `GET /analytics/me` — аналітика студента (% вивчених модулів, розв'язані задачі, кількість захистів).
- `GET /analytics/teacher?group_id=` — зведена аналітика викладача по групах.

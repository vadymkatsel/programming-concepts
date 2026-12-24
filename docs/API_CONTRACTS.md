# API Contracts (FastAPI)

**Base URL (prod):** `https://<api-project>.vercel.app/api/v1`  
**Формат:** JSON (`application/json`), UTF-8, ISO-8601 UTC timestamps (`2026-12-20T12:00:00Z`).  
**Авторизація:** `Authorization: Bearer <supabase_access_token>`.  
**Moodle Token (P1, non-persistent by default):** опційний заголовок `X-Moodle-Token: <token>` у викладацьких запитах (ніколи не логується сервером).  
**Автогенерація типів:** FastAPI віддає `/openapi.json` → фронтенд генерує TS-типи через `openapi-typescript`.

---

## 1. Єдиний формат помилок

```json
{
  "error": {
    "code": "ASSIGNMENT_ALREADY_COMPLETED",
    "message": "Ви вже захистили цю роботу раніше.",
    "details": { "assignment_id": "uuid" }
  }
}
```

Стандартні коди помилок:
- `401 UNAUTHORIZED` — відсутній або невалідний JWT.
- `403 FORBIDDEN_DOMAIN` — email поза `@kse.org.ua` та `allowed_emails`.
- `403 FORBIDDEN_ROLE` — недостатньо прав (`teacher` / `superadmin`).
- `403 GROUP_NOT_ALLOWED` — студент намагається записатися в сесію чужої групи/викладача.
- `409 SESSION_NOT_OPEN` — сесія у статусі `draft` або `closed`.
- `409 NOT_ENOUGH_TICKETS` — у сесії менше вільних місць, ніж студент обрав робіт.
- `409 STUDENT_SESSION_LIMIT_EXCEEDED` — перевищено `max_tickets_per_student` для цієї сесії.
- `409 ASSIGNMENT_ALREADY_BOOKED` — студент уже має `active`-тікет на цей асаймент.
- `409 ASSIGNMENT_ALREADY_COMPLETED` — студент уже успішно захистив (`completed`) цей асаймент.
- `424 MOODLE_TOKEN_REQUIRED` / `502 MOODLE_UPSTREAM_ERROR` — помилки проксі до Moodle API (P1).

---

## 2. Auth & Onboarding (P0)

### `GET /me`
Поточний профіль, роль, група студента (або список груп викладача) та `needs_onboarding`.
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
Список активних груп із їхніми викладачами для першого вибору студентом (`group_id IS NULL`).

### `POST /me/onboarding`
Одноразова прив'язка нового студента до обраної групи (подальші переведення виконує `superadmin`).
- **Request:** `{ "group_id": "uuid", "full_name": "Олена Коваленко" }`

---

## 3. Courses, Modules & Assignments (P0 + P1)

### `GET /courses`
Публічний список опублікованих курсів.

### `GET /courses/{slug}/modules`
Впорядкований список модулів курсу (`guest`/`student` бачать лише `is_visible = true`; `teacher`/`superadmin` — усі).

### `PATCH /teacher/courses/{slug}/modules/reorder` *(P1)*
Масове оновлення `order_index` та `is_visible` модулів курсу.

### `GET /courses/{slug}/assignments`
Список активних робіт курсу (`course_assignments`). Для авторизованого студента додатково повертає його поточний статус по кожній роботі (`none | active | completed | failed`), щоб UI одразу дизейблив уже захищені роботи.
- **Response `200`:**
```json
{
  "assignments": [
    {
      "id": "uuid-a1",
      "work_type": "Практика",
      "title": "Практична №1: Змінні та операції",
      "max_grade": 100,
      "moodle_assignment_id": 4512,
      "my_status": "completed"
    },
    {
      "id": "uuid-a2",
      "work_type": "Практика",
      "title": "Практична №2: Цикли",
      "max_grade": 100,
      "moodle_assignment_id": 4589,
      "my_status": "none"
    }
  ]
}
```

### `POST /teacher/courses/{slug}/assignments` & `PATCH /teacher/assignments/{assignment_id}`
Створення та редагування робіт у довіднику курсу (включно з опційним `moodle_assignment_id`).

---

## 4. Defense Sessions & Ticket Queue (P0 + P1 Moodle Enrichment)

### 4.1. Student Endpoints (Приватна «лотерея»)

> **Гарантія приватності:** студентські ендпоінти **ніколи** не повертають список інших студентів у черзі й не розкривають, які саме порядкові номери зараз вільні. Студент бачить лише кількість вільних тікетів (`available_tickets_count`) і власні тікети (`my_bookings`).

#### `GET /defenses/sessions`
Сесії захисту своєї групи (`status = 'open'` або де студент має власні тікети).
- **Response `200`:**
```json
{
  "sessions": [
    {
      "id": "uuid-s1",
      "course_slug": "be",
      "title": "Захист практичних #1–3",
      "description": "Приготуйте запущений IDE",
      "teacher": { "id": "uuid", "full_name": "Вадим Кацель" },
      "location_or_link": "https://zoom.us/j/...",
      "starts_at": "2026-12-26T12:00:00Z",
      "ends_at": "2026-12-26T14:00:00Z",
      "avg_duration_min": 10,
      "max_tickets": 12,
      "available_tickets_count": 4,
      "max_tickets_per_student": 2,
      "status": "open",
      "my_bookings": [
        {
          "id": "uuid-b1",
          "queue_position": 3,
          "estimated_start_at": "2026-12-26T12:20:00Z",
          "status": "active",
          "assignment": {
            "id": "uuid-a2",
            "work_type": "Практика",
            "title": "Практична №2: Цикли"
          }
        }
      ]
    }
  ]
}
```

#### `POST /defenses/sessions/{session_id}/bookings`
Атомарно видає по 1 окремому тікету (`queue_position`) на кожен обраний `assignment_id` (від 1 до `max_tickets_per_student` у сумі з уже активними тікетами студента в цій сесії). Кожен тікет сідає на найнижче вільне місце (`status <> 'cancelled'`).
- **Request:**
```json
{
  "assignment_ids": ["uuid-a2", "uuid-a3"]
}
```
- **Response `201`:**
```json
{
  "tickets": [
    {
      "id": "uuid-b1",
      "session_id": "uuid-s1",
      "queue_position": 2,
      "estimated_start_at": "2026-12-26T12:10:00Z",
      "assignment": { "id": "uuid-a2", "work_type": "Практика", "title": "Практична №2: Цикли" },
      "status": "active"
    },
    {
      "id": "uuid-b2",
      "session_id": "uuid-s1",
      "queue_position": 5,
      "estimated_start_at": "2026-12-26T12:40:00Z",
      "assignment": { "id": "uuid-a3", "work_type": "Практика", "title": "Практична №3: Списки" },
      "status": "active"
    }
  ]
}
```

#### `DELETE /defenses/bookings/{booking_id}`
Вихід студента з черги по конкретному тікету (`status = 'cancelled'`). Інші номери в черзі не зсуваються; другий тікет студента (якщо був) лишається на своєму місці.
- **Response `204`:** No Content.

---

### 4.2. Teacher Endpoints (Таблиця захисту + Опційна інтеграція з Moodle)

#### `GET /teacher/defenses/sessions` & `POST /teacher/defenses/sessions` & `PATCH /teacher/defenses/sessions/{session_id}`
CRUD сесій захисту для груп викладача.
- При переведенні сесії у `status: "closed"` можна передати прапорець `auto_complete_active: true` (за замовчуванням `true`), щоб усі незавершені `active`-тікети стали `completed` без ручного проклацування кожного рядка.

#### `GET /teacher/defenses/sessions/{session_id}/table`
Дані для **єдиної таблиці проведення захисту** викладача.
- **Режим без Moodle-токена (P0 базовий):** повертає всі тікети сесії (`#`, `~час`, `студент`, `група`, `робота`, `статус`, `локальна оцінка`), а поле `moodle_enriched: false` підказує UI сховати колонки Moodle і показати компактну плашку *«Вставте Moodle-токен, щоб бачити сабміти та виставляти оцінки в Moodle»*.
- **Режим із заголовком `X-Moodle-Token` (або збереженим токеном, P1):** бекенд паралельно підтягує з Moodle API сабміти студентів по відповідних `moodle_assignment_id` (текст, лінк на Google Doc / GitHub, файл або відсутність сабміту) і повертає `moodle_enriched: true`.
- **Response `200`:**
```json
{
  "session_id": "uuid-s1",
  "moodle_enriched": true,
  "rows": [
    {
      "booking_id": "uuid-b1",
      "queue_position": 1,
      "estimated_start_at": "2026-12-26T12:00:00Z",
      "student": {
        "id": "uuid",
        "full_name": "Іван Петренко",
        "email": "ipetrenko@kse.org.ua",
        "group_name": "BE-1"
      },
      "assignment": {
        "id": "uuid-a2",
        "work_type": "Практика",
        "title": "Практична №2: Цикли",
        "max_grade": 100,
        "moodle_assignment_id": 4589
      },
      "status": "active",
      "grade": null,
      "moodle_submission": {
        "has_submission": true,
        "submitted_at": "2026-12-25T21:14:00Z",
        "online_text_snippet": "https://docs.google.com/document/d/...",
        "extracted_links": ["https://docs.google.com/document/d/..."],
        "files": []
      }
    }
  ]
}
```

#### `PATCH /teacher/defenses/bookings/{booking_id}`
Оновлення рядка в таблиці викладача: зміна статусу (`active` ↔ `completed` ↔ `failed`), збереження оцінки та (якщо передано `push_to_moodle: true` + є `X-Moodle-Token`) **миттєва відправка оцінки в Moodle API одним кліком**.
- **Headers:** `Authorization: Bearer <jwt>`, опційно `X-Moodle-Token: <token>`.
- **Request:**
```json
{
  "status": "completed",
  "grade": 95.0,
  "teacher_note": "Все чітко, добре пояснив цикл while",
  "push_to_moodle": true
}
```
- **Response `200`:**
```json
{
  "booking_id": "uuid-b1",
  "status": "completed",
  "grade": 95.0,
  "moodle_pushed": true
}
```

---

## 5. Admin Endpoints (`superadmin`, P0)

- `GET /admin/users?role=&group_id=&q=` — список користувачів із фільтрацією.
- `PATCH /admin/users/{user_id}` — зміна ролі (`student` / `teacher` / `superadmin`) або ручне переведення студента в іншу групу (`group_id`).
- `GET /admin/groups`, `POST /admin/groups`, `PATCH /admin/groups/{group_id}` — CRUD груп та прив'язка викладачів (`teacher_ids`).
- `POST /admin/groups/{group_id}/import-csv` — батч-імпорт студентів із CSV Moodle (`updated_existing_profiles` + `preassigned_new_emails`).

---

## 6. Додаткові контракти P1 / P2

### 6.1. PB-Bridge Batch Autograding & Moodle Token *(P1)*
- `POST /teacher/pb-bridge/courses` — список курсів/завдань Moodle (через `X-Moodle-Token`).
- `POST /teacher/pb-bridge/grade-batch` — пакетна автоперевірка завдання Moodle за логікою PB-Bridge.
- `POST /teacher/pb-bridge/token` — опційне серверне збереження токена (обов'язково `{ "token": "...", "consent_accepted": true, "consent_version": "v1" }`; без `consent_accepted: true` повертає `422`).
- `DELETE /teacher/pb-bridge/token` — негайне видалення збереженого токена з БД.

### 6.2. Міні-редактор контенту та Аналітика *(P2)*
- `POST /teacher/courses/{slug}/modules/{module_id}/commit` — дрібна правка `.md` із комітом у GitHub через GitHub API.
- `PUT /progress/modules/{module_id}` & `POST /progress/tasks` — прогрес модулів і результати опційних Pyodide-задач.
- `GET /analytics/me` & `GET /analytics/teacher?group_id=` — аналітика студента та викладача.

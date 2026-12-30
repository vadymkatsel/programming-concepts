# API Contracts (FastAPI — Resource-First REST)

**Base URL (prod):** `https://<api-project>.vercel.app/api/v1`  
**Формат:** JSON (`application/json`), UTF-8, ISO-8601 UTC timestamps (`2026-12-20T12:00:00Z`).  
**Авторизація:** `Authorization: Bearer <supabase_access_token>`. Права доступу перевіряються через `Depends(require_role(...))` — URL групуються **виключно за ресурсами** (`1 ресурс = 1 префікс = 1 слайс`).  
**Moodle Token (P1, non-persistent by default):** опційний заголовок `X-Moodle-Token: <token>` (обробляється через `app/infra/moodle.py`, ніколи не логується).  
**Автогенерація типів:** FastAPI `/openapi.json` → `openapi-typescript` → `frontend/src/shared/lib/api-types.ts`.

---

## 1. Єдиний формат помилок (`app/infra/errors.py`)

```json
{
  "error": {
    "code": "ASSIGNMENT_ALREADY_COMPLETED",
    "message": "Ви вже захистили цю роботу раніше.",
    "details": { "assignment_id": "uuid" }
  }
}
```

Стандартні коди (`class ErrorCode(str, Enum)`):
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

## 2. Слайс `auth/` (`/auth`, P0)

### `GET /auth/me`
Поточний профіль, роль, група студента (або список груп викладача) та прапорець `has_group` (якщо `false` у `student` — режим «Слухач»: профіль і майбутній прогрес доступні, але захисти закриті до призначення групи адміном).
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
    "stream_id": "uuid",
    "content_slug": "be",
    "teachers": [{ "id": "uuid", "full_name": "Вадим Кацель" }]
  },
  "has_group": true
}
```

*(Самостійного `POST /auth/onboarding` з вибором групи немає з міркувань безпеки: прив'язка студентів до груп виконується виключно через Moodle CSV-імпорт або адмін-панель `superadmin`).*

---

## 3. Слайс `groups/` (`/streams` та `/groups`, P0)

### Потоки та довідник робіт (`/streams`)
- `GET /streams?archived=false` — список потоків (авторизований).
- `POST /streams` & `PATCH /streams/{stream_id}` — створення, редагування та архівування (`is_archived`) потоку (`superadmin`).
- `GET /streams/{stream_id}/assignments` — список активних робіт потоку (`stream_assignments`). Для студента додатково повертає `my_status` (`none | active | completed | failed`) та `my_grade` (`P1-06`):
```json
{
  "assignments": [
    {
      "id": "uuid-a1",
      "work_type": "Практика",
      "title": "Практична №1: Змінні та операції",
      "max_grade": 100,
      "moodle_assignment_id": 4512,
      "my_status": "completed",
      "my_grade": 95.0
    }
  ]
}
```
- `POST /streams/{stream_id}/assignments` & `PATCH /streams/assignments/{assignment_id}` — CRUD робіт потоку з опційним `moodle_assignment_id` (`teacher` | `superadmin`).
- `POST /streams/{stream_id}/assignments/sync-moodle` — атомарне створення або привʼязка `stream_assignments` до завдань Moodle (`teacher` у межах своїх потоків | `superadmin`). Захищає від перехресних колізій `target_assignment_id` та дублікатів `moodle_assignment_id` (`409 CONFLICT`).

### Групи та CSV-імпорт (`/groups`)
- `GET /groups?active=true&stream_id=` — список груп із викладачами (використовується і для онбордингу студента, і для адмінки).
- `POST /groups` & `PATCH /groups/{group_id}` — CRUD груп і прив'язка викладачів `teacher_ids` (`superadmin`).
- `POST /groups/{group_id}/import-csv` — батч-імпорт студентів із CSV Moodle (`superadmin` / `teacher` у межах своїх груп; оновлює існуючі `profiles` + робить `UPSERT` у `preassigned_students`).
- `POST /streams/{stream_id}/import-moodle` — автоімпорт груп і активних студентів із привʼязаного курсу Moodle (`core_enrol_get_enrolled_users`, фільтрує викладачів/менеджерів/`suspended`, перевикористовує `import_roster` з `dry_run`, `group_mapping` і `Cache-Control: private, no-store`).

---

## 4. Слайс `defenses/` (`/defenses`, P0 + P1 Moodle Enrichment)

### `GET /defenses/sessions`
Роль-адаптивний список сесій захисту:
- **Для `student`:** лише відкриті сесії його групи (або де він має власні тікети). **Приватна «лотерея»:** ніколи не повертає чужі прізвища чи вільні номери — лише `available_tickets_count` та власні `my_bookings`:
```json
{
  "sessions": [
    {
      "id": "uuid-s1",
      "stream_id": "uuid",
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
- **Для `teacher` / `superadmin`:** сесії захисту (включно з `draft`/`closed`) із лічильниками зайнятих тікетів. `teacher` бачить лише власні сесії (`teacher_id == user.id`); `superadmin` може фільтрувати за `?mine=true|false&teacher_id=&stream_id=&status=` (у UI за замовчуванням `mine=true`).

### `POST /defenses/sessions`, `PATCH /defenses/sessions/{session_id}`, `DELETE /defenses/sessions/{session_id}`
CRUD сесій захисту (лише автор `teacher_id == user.id` для своїх груп | `superadmin`). Закриття (`status: "closed"`) зупиняє запис студентів і **не** змінює статуси тікетів (`active`-записи залишаються видимими для ручного перенесення або оцінювання).

### `POST /defenses/sessions/{session_id}/bookings`
Атомарний запис студента (`FOR UPDATE`): видає по 1 окремому тікету (`queue_position`) на кожен обраний `assignment_id` (у межах `max_tickets_per_student`). Дозволено, доки `status == 'open'` і `now < ends_at`.
- **Auth:** `student`.
- **Request:** `{ "assignment_ids": ["uuid-a2", "uuid-a3"] }`
- **Response `201`:** `{ "tickets": [ ... ] }`

### `DELETE /defenses/bookings/{booking_id}`
Вихід студента з черги по конкретному тікету (`status = 'cancelled'`, номери інших не зсуваються).
- **Auth:** `student` (власник тікета, лише доки `status == 'open'` і `now < starts_at`) або автор сесії (`teacher`) / `superadmin` (у будь-який час).
- **Response `204`:** No Content.

### `GET /defenses/sessions/{session_id}/table`
Дані для **єдиної таблиці проведення захисту** викладача (`Cache-Control: private, no-store`, автор сесії `teacher` | `superadmin`):
- Без токена Moodle: `moodle_enriched: false`, базові колонки (`#`, `~час`, студент, група, робота, статус, локальна оцінка, нотатка).
- Із `X-Moodle-Token` або збереженим Fernet-токеном (P1, через `app/infra/moodle.py`): 4 паралельні батч-запити (`enrolled_users`, `submissions`, `grades`, `course_assignments`), `moodle_enriched: true`, кожен рядок містить `moodle` (статус сабміту, посилання, token-free файли, `text_preview`, `moodle_grade`, `grader_url`, `sync_status`). При помилці Moodle повертається `200 OK` із `moodle_enriched: false` та `moodle_error` (graceful fallback).

### `POST /defenses/sessions/{session_id}/moodle-push`
Батч-відправка вибраних оцінок (`completed`) у Moodle (`mod_assign_save_grades`, автор сесії `teacher` | `superadmin`).
- **Request:** `{ "booking_ids": ["uuid"], "include_comments": false, "overwrite_conflicts": false }`
- **Правила:** пропускає `failed` (нулі не пушаться), пропускає конфлікти без `overwrite_conflicts: true`, передає `teacher_note` лише при `include_comments: true`. При частковому падінні наступного завдання маркери вже відправлених батчів зберігаються в `defense_booking_moodle_sync`, а `details.pushed_booking_ids` містить їхні ID.

### `POST /defenses/sessions/{session_id}/moodle-pull`
Підтягування оцінок із Moodle у `defense_bookings` та `defense_booking_moodle_sync` (автор сесії `teacher` | `superadmin`, транзакція `FOR UPDATE` із повторною перевіркою живого статусу проти TOCTOU-воскресіння `cancelled` тікетів; `active` переводиться в `completed`).
- **Request:** `{ "booking_ids": ["uuid"] }`

### `GET /defenses/moodle-file?url=<encoded_pluginfile_url>`
SSRF-безпечний автентифікований проксі для завантаження файлів сабмітів (`DEFENSES_MANAGE`).
- Дозволяє лише `scheme`/`host` із `MOODLE_BASE_URL` (без `@`), шлях `/webservice/pluginfile.php/...`, без `..`/`\` (включно з подвійним URL-декодуванням), `follow_redirects=False`, потокове обмеження **25 MB**, примусовий `application/octet-stream` для активних MIME (`html`/`svg`/`xml`/`js`), `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`.

### `POST /defenses/sessions/{session_id}/bookings/manual`
Ручне додавання студента в чергу викладачем (автор сесії `teacher` | `superadmin`, може обходити `max_tickets_per_student`; опційний `queue_position` або авто-наступний вільний слот у межах `FOR UPDATE`).
- **Request:** `{ "student_id": "uuid", "assignment_id": "uuid", "queue_position": 5 | null }`

### `POST /defenses/bookings/{booking_id}/transfer`
Атомарне перенесення тікета в іншу сесію (`draft` або `open`) того самого викладача (або будь-яку для `superadmin`): у єдиній транзакції поточний тікет → `cancelled`, у цільовій сесії (`FOR UPDATE`) видається перший вільний слот (`#1`, `#2`... або заданий `queue_position`).
- **Request:** `{ "target_session_id": "uuid", "queue_position": null }`

### `POST /defenses/sessions/{session_id}/bookings/reorder`
Атомарна зміна позиції тікета на інший вільний слот або swap двох тікетів місцями в межах сесії (`FOR UPDATE`, автор сесії `teacher` | `superadmin`).
- **Request:** `{ "booking_id": "uuid", "target_position": 4 }` *(якщо `target_position` зайнятий іншим активним тікетом — виконується транзакційний swap).*

### `PATCH /defenses/bookings/{booking_id}`
Оновлення рядка в таблиці викладача (автор сесії `teacher` | `superadmin`): зміна `status` (`active | completed | failed | cancelled`), `grade`, `teacher_note` та опційний `push_to_moodle: true` (1 клік — пуш оцінки в Moodle API + переведення в `completed`). Якщо передано `grade` для `active`-тікета без явного `status` — автоматично переходить у `completed` (`graded_at = now()`).

---

## 5. Слайс `users/` (`/users`, P0)

- `GET /users?role=&group_id=&q=` — список користувачів із фільтрацією (`superadmin`).
- `PATCH /users/{user_id}` — зміна ролі (`student` / `teacher` / `superadmin`) або ручне переведення студента в іншу групу `group_id` (`superadmin`).

---

## 6. Слайс `courses/` (`/courses`, P1 + P2)

- `GET /courses/{slug}/modules?fresh=false` — публічний (без `Authorization`), повертає sparse-оверрайди (`slug`, `order_index`, `is_visible`, `updated_at`) поверх `content/courses.yaml`. Ставить `Cache-Control: public, s-maxage=120, stale-while-revalidate=300` (або `no-store` при `?fresh=true` для адмінки); фільтрація відображення прихованих модулів за роллю виконується на фронтенді.
- `PATCH /courses/{slug}/modules/reorder` *(P1, Beta)* — атомарний batch upsert `order_index` та `is_visible` (`superadmin` або `teacher` у межах своїх активних неархівних груп цього `content_slug`), `Cache-Control: no-store`.
- `DELETE /courses/{slug}/modules/overrides` *(P1, Beta)* — скидає всі оверрайди курсу назад до `courses.yaml` (`204 No Content`, `Cache-Control: no-store`, ті самі права доступу).
- `POST /courses/{slug}/modules/{module_id}/commit` *(P2)* — дрібна правка `.md` із прямим комітом у GitHub через GitHub API (`teacher` | `superadmin`).

---

## 7. Слайс `grading/` (`/grading`, P1 — Токен та метадані Moodle)

Використовує спільний клієнт `app/infra/moodle.py` та `app/infra/crypto.py` (доступ `Permission.GRADING_MANAGE`: `teacher` | `superadmin`, усі ендпоінти ставлять `Cache-Control: no-store` / `private, no-store`):
- `GET /grading/token/status` — метадані збереженого токена (`configured`, `encryption_available`, `consent_version`, `updated_at`) без ciphertext.
- `POST /grading/token/verify` — перевірка `X-Moodle-Token` або збереженого токена через `core_webservice_get_site_info`.
- `POST /grading/token` — перевірка, Fernet-шифрування та збереження Moodle-токена (`{ "token": "...", "consent_accepted": true, "consent_version": "v1" }`, інакше `422`; ніколи не повертає raw-токен).
- `DELETE /grading/token` — миттєве видалення збереженого токена з БД (`204 No Content`).
- `GET /grading/moodle/courses` — список курсів Moodle для привʼязки потоку (`X-Moodle-Token` або збережений токен).
- `GET /grading/moodle/courses/{course_id}/assignments` — список `mod_assign` завдань курсу Moodle.
- `POST /grading/run` *(майбутнє розширення)* — пакетне автооцінювання (розглядається per-student loop оркестрація з браузера).

---

## 8. Аналітика та прогрес *(P2)*
- `PUT /progress/modules/{module_id}` & `POST /progress/tasks` — прогрес модулів і результати опційних Pyodide-задач (`student`).
- `GET /analytics/me` (`student`) & `GET /analytics/groups?group_id=` (`teacher` | `superadmin`).

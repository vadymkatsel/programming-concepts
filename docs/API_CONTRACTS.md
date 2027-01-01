# API Contracts (FastAPI — Resource-First REST)

**Base URL (prod):** `https://<api-project>.vercel.app/api/v1`  
**Формат:** JSON (`application/json`), UTF-8, ISO-8601 UTC timestamps (`2026-12-20T12:00:00Z`).  
**Авторизація:** `Authorization: Bearer <supabase_access_token>` (`aud="authenticated"`, `ES256`/`RS256` JWKS з `issuer` і `leeway=30`; `HS256` вимкнено в `production`/`staging`). Права перевіряються через `get_current_user` та `require_permission(Permission.*)` (`app/infra/permissions.py`) — URL групуються за ресурсами.  
**Moodle Token (P1):** опційний заголовок `X-Moodle-Token: <token>` (пріоритетніший за збережений зашифрований токен у `teacher_moodle_credentials`). Ніколи не логується й не повертається у відповідях.  
**Кешування (`DefaultNoStoreCacheMiddleware`):** для всіх `/api/v1/*` за замовчуванням ставиться `Cache-Control: private, no-store`, якщо роут не встановив власний заголовок (публічний `GET /courses/{slug}/modules` без `?fresh=true` ставить `public, s-maxage=120, stale-while-revalidate=300`).  
**Автогенерація типів:** FastAPI `/openapi.json` → `openapi-typescript` → `frontend/src/shared/lib/api-types.ts`.

---

## 1. Єдиний формат помилок (`app/infra/errors.py`)

```json
{
  "error": {
    "code": "ASSIGNMENT_ALREADY_COMPLETED",
    "message": "One of the selected assignments is already completed.",
    "details": { "assignment_id": "uuid" }
  }
}
```

Актуальний `class ErrorCode(StrEnum)`:
- `BAD_REQUEST` (`400`) — некоректний запит / порушення бізнес-правила (напр. `grade > max_grade`).
- `VALIDATION_ERROR` (`422`) — помилка Pydantic / FastAPI валідації (`details.errors`).
- `UNAUTHORIZED` (`401`) — відсутній, прострочений або невалідний JWT, чи профіль не знайдено.
- `FORBIDDEN` (`403`) — загальна відмова доступу.
- `FORBIDDEN_DOMAIN` (`403`) — email поза дозволеним доменом (`@kse.org.ua`) та `allowed_emails`.
- `FORBIDDEN_ROLE` (`403`) — недостатньо прав для дії або чужа сесія/група.
- `GROUP_NOT_ALLOWED` (`403`) — студент намагається записатися в сесію чужої групи.
- `NOT_FOUND` (`404`) — ресурс не знайдено.
- `CONFLICT` (`409`) — конфлікт зі станом ресурсу (дублікат, зайнятий слот, `max_tickets`, архівний потік).
- `SESSION_NOT_OPEN` (`409`) — сесія не у статусі `open` або час скасування/запису минув.
- `NOT_ENOUGH_TICKETS` (`409`) — менше вільних слотів, ніж обрано робіт.
- `STUDENT_SESSION_LIMIT_EXCEEDED` (`409`) — перевищено `max_tickets_per_student`.
- `ASSIGNMENT_ALREADY_BOOKED` (`409`) — студент уже має `active`-тікет на цей асаймент.
- `ASSIGNMENT_ALREADY_COMPLETED` (`409`) — студент уже захистив (`completed`) цей асаймент.
- `MOODLE_TOKEN_REQUIRED` (`424`) — відсутній `X-Moodle-Token` і немає збереженого токена.
- `MOODLE_UPSTREAM_ERROR` (`502`) — помилка зв'язку або відповіді Moodle Web Services.
- `INTERNAL_SERVER_ERROR` (`500`) — непередбачена помилка (без витоку traceback; CORS headers лише для дозволених origins).

---

## 2. Системний ендпоінт

### `GET /health`
Публічна перевірка стану сервісу та з'єднання з БД.
- **Response `200`:** `{ "status": "ok", "env": "production", "db": "connected" | "not_configured" | "error" }`

---

## 3. Слайс `auth/` (`/auth`)

### `GET /auth/me`
Повертає актуальні профіль, роль, групу студента, `teacher_groups` (для `teacher`/`superadmin`), а також прапорці `has_group` та `has_active_group`.
- **Auth:** будь-який авторизований користувач.
- **Response `200` (`AuthMeResponse`):**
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
    "stream_name": "Бізнес Економіка (Осінь 2026)",
    "content_slug": "be",
    "is_archived": false,
    "teachers": [{ "id": "uuid", "full_name": "Вадим Кацель" }]
  },
  "teacher_groups": [],
  "has_group": true,
  "has_active_group": true
}
```
*(Самостійної реєстрації в групу немає навмисно: прив'язка студентів виконується лише через імпорт або адмінку).*

---

## 4. Слайс `users/` (`/users` та `/allowed-emails`)

### `/users`
- `GET /users?role=&group_id=&stream_id=&q=&unassigned_only=false&limit=500` — список користувачів (`Permission.USERS_READ`; `limit` ∈ `[1, 1000]`; пошук `q` до 200 символів екранує `\`, `%`, `_` для `ILIKE ... ESCAPE '\'`).
- `PATCH /users/{user_id}` — оновлення `role` (лише `superadmin`), `group_id` або `full_name` (синхронізує `preassigned_students`).

### `/allowed-emails` (`Permission.ALLOWED_EMAILS_MANAGE`, лише `superadmin`)
- `GET /allowed-emails` — список дозволених зовнішніх email (`{ "items": [...] }`).
- `POST /allowed-emails` — додати `{ "email": "...", "note": "" }` (`201 Created`).
- `DELETE /allowed-emails?email=<email>` — видалити зовнішній email із білого списку (`204 No Content`).

---

## 5. Слайс `groups/` (`/streams` та `/groups`)

### Потоки та роботи потоку (`/streams`)
- `GET /streams?include_archived=false` — список потоків у межах прав користувача (`STREAMS_READ`). Кожен елемент містить `moodle_course_id`, `groups_count`, `students_count`.
- `POST /streams` (`201`) & `PATCH /streams/{stream_id}` — створення, редагування (`code`, `name`, `academic_term`, `content_slug`, `moodle_course_id`, `is_archived`) потоку (`STREAMS_WRITE`, `superadmin`).
- `DELETE /streams/{stream_id}` (`204`) — фізичне видалення невикористовуваного потоку (`STREAMS_DELETE`, `superadmin`).
- `GET /streams/{stream_id}/assignments?include_inactive=false` — список робіт потоку. Для студента додає `my_status` (`none | active | completed | failed`) та `my_grade`.
- `POST /streams/{stream_id}/assignments` (`201`) — створення роботи (`ASSIGNMENTS_WRITE`; API default `work_type: "Assignment"`, `max_grade: 100.0`, `sort_order: 0`, `is_active: true`).
- `POST /streams/{stream_id}/assignments/sync-moodle` — пакетне створення або прив'язка `stream_assignments` до завдань Moodle (`{ "items": [{ "moodle_assignment_id", "title", "work_type", "max_grade", "target_assignment_id" }] }`, `ASSIGNMENTS_WRITE`). Захищає від колізій `target_assignment_id` та дублікатів `moodle_assignment_id` (`uq_stream_assignments_stream_moodle`).
- `PATCH /streams/assignments/{assignment_id}` — редагування роботи (`ASSIGNMENTS_WRITE`).
- `DELETE /streams/assignments/{assignment_id}` (`204`) — видалення невикористовуваної роботи (`ASSIGNMENTS_DELETE`, `superadmin`).

### Імпорт студентів у потік
- `POST /streams/{stream_id}/import-csv` — multipart-імпорт (`file`, `dry_run=true`, `group_mapping` JSON) CSV Moodle на весь потік (`STUDENTS_MANAGE`, макс. `MAX_CSV_BYTES`, `utf-8-sig`, ідемпотентний).
- `POST /streams/{stream_id}/import-moodle` — імпорт груп і активних студентів із прив'язаного курсу Moodle (`{ "dry_run": true, "group_mapping": {} }`, `X-Moodle-Token` або збережений токен, `STUDENTS_MANAGE`, `Cache-Control: private, no-store`).

### Групи та склади груп (`/groups`)
- `GET /groups?stream_id=&include_inactive=false` — список груп у межах прав користувача (`GROUPS_READ`).
- `POST /groups` (`201`) & `PATCH /groups/{group_id}` — створення/оновлення групи та повна заміна `teacher_ids` (`GROUPS_WRITE`, `superadmin`).
- `DELETE /groups/{group_id}` (`204`) — видалення групи без студентів і сесій (`GROUPS_DELETE`, `superadmin`).
- `GET /groups/{group_id}/students` — зареєстровані (`registered`) та очікувані (`preassigned`) студенти групи (`USERS_READ`).
- `POST /groups/{group_id}/students` — ручне додавання або переведення студента (`{ "email", "full_name", "confirm_reassign": false }`, `STUDENTS_MANAGE`).
- `DELETE /groups/{group_id}/students?email=<email>` (`204`) — відкріплення студента від групи (переводить у «Слухача», зберігає історію захистів; `STUDENTS_MANAGE`).
- `POST /groups/{group_id}/import-csv` — multipart-імпорт Moodle CSV в одну групу (`file`, `dry_run=true`, `STUDENTS_MANAGE`).
- `POST /groups/{group_id}/students/bulk-detach` — атомарне масове відкріплення (`{ "emails": [...] }`, до 500 email, `STUDENTS_MANAGE`).

---

## 6. Слайс `defenses/` (`/defenses`)

### `GET /defenses/sessions?mine=&teacher_id=&stream_id=&status=`
- **Для `student`:** лише відкриті сесії його групи (або де він має власні тікети). **Приватна «лотерея»:** жодних чужих імен або зайнятих номерів — лише `occupied_tickets_count`, `available_tickets_count` та власні `my_bookings`.
- **Для `teacher` (IDOR-правило):** **завжди** обмежено `effective_teacher_id = user.id`, незалежно від `?mine=false` чи `?teacher_id=...`.
- **Для `superadmin`:** `?mine=true` → лише власні; інакше (`mine=false` або `mine` не передано) фільтрується за `teacher_id` (якщо задано) або повертає всі сесії.

### `POST /defenses/sessions` (`201`), `PATCH /defenses/sessions/{session_id}`, `DELETE /defenses/sessions/{session_id}` (`204`)
CRUD сесій (`DEFENSES_MANAGE`; `teacher` керує лише власними сесіями й власними групами, `superadmin` — усіма). `DELETE` дозволено лише за відсутності нескасованих броней. `max_tickets` не можна зменшити нижче максимальної зайнятої `queue_position`.

### `POST /defenses/sessions/{session_id}/bookings` (`201`)
Атомарний запис студента (`FOR UPDATE`, `DEFENSES_BOOK`): `{ "assignment_ids": ["uuid"] }` → `{ "tickets": [...] }`. Перевіряє `status == 'open'`, `now < ends_at`, `max_tickets_per_student`, відсутність `active`/`completed` на ці асайменти та наявність вільних слотів.

### `DELETE /defenses/bookings/{booking_id}` (`204`)
Скасування тікета (`status = 'cancelled'`, інші номери не зсуваються): `student` може скасувати лише власний `active`-тікет, доки `status == 'open'` і `now < starts_at`; автор сесії (`teacher`) / `superadmin` — у будь-який час.

### `GET /defenses/sessions/{session_id}/table`
Таблиця проведення захисту (`DEFENSES_MANAGE`, `Cache-Control: private, no-store`). За наявності `X-Moodle-Token` або збереженого токена виконує best-effort збагачення з Moodle (4 батч-запити: `enrolled_users`, `submissions`, `grades`, `course_assignments`); у разі збою повертає `200 OK` із `moodle_enriched: false` та `moodle_error`.

### `POST /defenses/sessions/{session_id}/moodle-push`
Батч-відправка вибраних оцінок (`completed`) у Moodle (`mod_assign_save_grades`, `DEFENSES_MANAGE`).
- **Request:** `{ "booking_ids": ["uuid"], "include_comments": false, "overwrite_conflicts": false }`
- **Response:** `{ "pushed_count": int, "pushed_booking_ids": ["uuid"], "skipped": [...] }`

### `POST /defenses/sessions/{session_id}/moodle-pull`
Підтягування оцінок із Moodle у `defense_bookings` та `defense_booking_moodle_sync` (`DEFENSES_MANAGE`, транзакція `FOR UPDATE` із повторною перевіркою живого статусу).
- **Request:** `{ "booking_ids": ["uuid"] }`
- **Response:** `{ "pulled_count": int, "pulled_booking_ids": ["uuid"], "skipped": [...] }`

### `GET /defenses/moodle-file?url=<encoded_pluginfile_url>`
SSRF-безпечний streaming-проксі файлів сабмітів Moodle (`DEFENSES_MANAGE`): перевіряє origin із `MOODLE_BASE_URL`, шлях `/webservice/pluginfile.php/...`, блокує traversal/redirects, ліміт 25 MB, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`.

### `PATCH /defenses/bookings/{booking_id}`
Оновлення тікета викладачем (`DEFENSES_MANAGE`).
- **Request (`BookingUpdateRequest`):** `{ "status"?: "active" | "completed" | "failed" | "cancelled", "grade"?: float | null, "teacher_note"?: string }` *(поля `push_to_moodle` немає — відправка в Moodle виконується через `POST /moodle-push`).*
- **Правила:**
  - `grade` валідується як `<= assignment.max_grade` (інакше `400 BAD_REQUEST`).
  - Встановлення `grade` на `active`-тікеті автоматично переводить його у `completed` (`graded_at = now()`); очищення `grade: null` на оціненому `completed`-тікеті повертає статус `active`.
  - Відновлення `cancelled -> active | completed | failed` перевіряє `queue_position <= session.max_tickets` (інакше `409 CONFLICT`) і скидає `cancelled_at = null`.
  - Конфлікт унікального індексу `uq_occupied_queue_position` повертає `409 CONFLICT`, `uq_student_assignment_active_or_completed` — `409 ASSIGNMENT_ALREADY_BOOKED`.

### `POST /defenses/sessions/{session_id}/bookings/manual` (`201`)
Ручне додавання студента в чергу (`DEFENSES_MANAGE`, обходить `max_tickets_per_student`, дотримується `max_tickets`): `{ "student_id", "assignment_id", "queue_position"?: int | null, "teacher_note"?: "" }`.

### `POST /defenses/bookings/{booking_id}/transfer` (`201`)
Атомарне перенесення `active`-тікета в іншу сесію (`draft`/`open`) того самого потоку (`DEFENSES_MANAGE`): `{ "target_session_id", "queue_position"?: int | null }`.

### `POST /defenses/sessions/{session_id}/bookings/reorder`
Атомарне переміщення на вільний слот або swap двох активних тікетів (`DEFENSES_MANAGE`): `{ "booking_id", "target_position" }`.

---

## 7. Слайс `courses/` (`/courses`)

- `GET /courses/{slug}/modules?fresh=false` — публічний (без `Authorization`), повертає sparse-оверрайди з `public.course_modules` (`{ "content_slug", "overrides": [{ "slug", "order_index", "is_visible", "updated_at" }] }`). `Cache-Control: public, s-maxage=120, stale-while-revalidate=300` (або `no-store` при `fresh=true`).
- `PATCH /courses/{slug}/modules/reorder` — атомарний batch upsert `{ "items": [...] }` (`COURSES_MANAGE` + перевірка доступу до курсу через `ensure_can_manage_course`, `Cache-Control: no-store`).
- `DELETE /courses/{slug}/modules/overrides` (`204`) — видаляє всі оверрайди курсу (`COURSES_MANAGE` + `ensure_can_manage_course`, `Cache-Control: no-store`).

---

## 8. Слайс `grading/` (`/grading`)

Усі ендпоінти вимагають `Permission.GRADING_MANAGE` (`teacher` | `superadmin`) і ставлять `Cache-Control: no-store` / `private, no-store`:
- `GET /grading/token/status` — метадані збереженого Fernet-токена без секрету.
- `POST /grading/token/verify` — перевірка `X-Moodle-Token` або збереженого токена через `core_webservice_get_site_info`.
- `POST /grading/token` — перевірка, Fernet-шифрування та збереження (`{ "token", "consent_accepted": true, "consent_version": "v1" }`).
- `DELETE /grading/token` (`204`) — видалення збереженого токена.
- `GET /grading/moodle/courses` — курси Moodle, доступні токену.
- `GET /grading/moodle/courses/{course_id}/assignments` — завдання `mod_assign` курсу Moodle.

---

## 9. Заплановані ендпоінти (P2 / P3, ще НЕ реалізовані)
- `POST /courses/{slug}/modules/{module_id}/commit` — правка `.md` через GitHub API.
- `PUT /progress/modules/{module_id}`, `POST /progress/tasks`, `GET /analytics/me`, `GET /analytics/groups?group_id=`.
- `POST /grading/run` — пакетне AI-автооцінювання.

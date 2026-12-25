# Інфраструктура за $0/міс — Покроковий туторіал

Уся платформа працює на безкоштовних тарифах (`Free Tier`) і спокійно тримає пік до **120 студентів**:

| Компонент | Сервіс | Вартість | Навіщо |
| :--- | :--- | :--- | :--- |
| **Frontend** | **GitHub Pages** | $0 | Статика React + Pyodide WASM на адресі `vadymkatsel.github.io/programming-concepts` |
| **Database + Auth** | **Supabase** | $0 | PostgreSQL (500 MB) + Google OAuth із автооновленням сесій (Refresh Token) |
| **OAuth Provider** | **Google Cloud** | $0 | Кнопка «Увійти через Google (`@kse.org.ua`)» |
| **Backend API** | **Vercel (Python)** | $0 | FastAPI Serverless (~0.5–1.5 с старт, без 50-секундного сну як у Render Free) |

---

## Крок 1. Supabase (База даних + Auth)

1. Перейди на [supabase.com](https://supabase.com/) → увійди через GitHub → натисни **New project**.
2. Налаштування проєкту:
   - **Name:** `programming-concepts`
   - **Database Password:** згенеруй надійний пароль і збережи його (він знадобиться для `DATABASE_URL`).
   - **Region:** `Central EU (Frankfurt)` — найменший пінг для України/Європи.
   - **Plan:** `Free` ($0/mo).
3. Після створення проєкту дістань 3 значення (кнопка **Connect** зверху):
   - **`SUPABASE_URL`** (`Connect → Framework → .env`) — наприклад `https://xxxxxx.supabase.co`
   - **`VITE_SUPABASE_PUBLISHABLE_KEY`** (`Connect → Framework → .env`) — публічний ключ `sb_publishable_...` (для фронтенду)
   - **`DATABASE_URL`** (`Connect → Direct / Connection string → Transaction pooler`, порт **`6543`**, формат `postgresql://postgres.[ref]:[PASSWORD]@aws-0-eu-central-1.pooler.supabase.com:6543/postgres`)
   - *(Примітка про JWT: нові проєкти Supabase використовують асиметричні **JWT Signing Keys (ES256 / JWKS)** замість застарілого `JWT Secret`. Наш FastAPI автоматично перевіряє їх через `SUPABASE_URL`, тому `SUPABASE_JWT_SECRET` у `backend/.env` можна залишити порожнім!)*
4. **Застосуй схему БД:**
   - Відкрий **SQL Editor** у лівому меню Supabase → **New query**.
   - Скопіюй весь вміст файлу [`supabase/migrations/001_initial_schema.sql`](../supabase/migrations/001_initial_schema.sql) → натисни **Run**.
   - У **Table Editor** має з'явитися 11 таблиць (`streams`, `groups`, `profiles`, `defense_sessions`, `defense_bookings`, тощо).
5. **Зроби себе `superadmin` (після першого входу через Google):**
   ```sql
   UPDATE public.profiles
   SET role = 'superadmin'
   WHERE email = 'твій_email@kse.org.ua';
   ```
   *(Якщо твій акаунт не `@kse.org.ua`, спершу додай його в `allowed_emails`: `INSERT INTO public.allowed_emails (email, note) VALUES ('твій@gmail.com', 'Owner');`)*

> **Захист від 7-денної паузи Supabase Free:** пізніше додамо GitHub Actions cron раз на 3 дні, який шле `GET /api/v1/health` (0 грн, БД ніколи не засинає).

---

## Крок 2. Google Cloud Console (Вхід через Google OAuth)

Google Cloud OAuth **повністю безкоштовний** (банківська картка НЕ потрібна).

1. Відкрий [console.cloud.google.com](https://console.cloud.google.com/) → створи новий проєкт **`programming-concepts`**.
2. У лівому меню: **APIs & Services → OAuth consent screen**:
   - **User Type:** `External` (якщо акаунт звичайний Gmail) або `Internal` (якщо створюєш під KSE Workspace). Для `External` просто натисни **Publish App** після налаштування — поки просимо лише `email` і `profile`, верифікація Google не потрібна!
   - **App name:** `Programming Concepts (KSE)`
   - **User support email / Developer email:** твій email.
   - **Scopes:** `.../auth/userinfo.email`, `.../auth/userinfo.profile`, `openid`.
3. У лівому меню: **APIs & Services → Credentials → + Create Credentials → OAuth client ID**:
   - **Application type:** `Web application`
   - **Name:** `Programming Concepts Web`
   - **Authorized JavaScript origins:**
     - `http://localhost:5173`
     - `https://vadymkatsel.github.io`
   - **Authorized redirect URIs** *(береться прямо з Supabase → Authentication → Providers → Google)*:
     - `https://<ТВІЙ_SUPABASE_REF>.supabase.co/auth/v1/callback`
4. Скопіюй **Client ID** та **Client Secret** і встав їх у **Supabase → Authentication → Providers → Google → Enable**.
5. У **Supabase → Authentication → URL Configuration**:
   - **Site URL:** `https://vadymkatsel.github.io/programming-concepts` (на час локальної розробки можна додати в **Redirect URLs** обидва):
   - **Redirect URLs:**
     - `http://localhost:5173/**`
     - `https://vadymkatsel.github.io/programming-concepts/**`

---

## Крок 3. Vercel (Хостинг FastAPI бекенду, $0/міс)

1. Перейди на [vercel.com](https://vercel.com/) → увійди через GitHub → **Add New → Project**.
2. Обери репозиторій `programming-concepts-reacted` (коли запушиш на GitHub).
3. У налаштуваннях проєкту обов'язково вкажи:
   - **Root Directory:** `backend`
   - **Framework Preset:** `Other` (Vercel автоматично підхопить `backend/vercel.json` + `backend/api/index.py`).
4. У **Settings → Environment Variables** додай:
   - `DATABASE_URL` (з Кроку 1, порт `6543`)
   - `SUPABASE_URL`
   - `SUPABASE_JWT_SECRET`
   - `CORS_ORIGINS` = `http://localhost:5173,https://vadymkatsel.github.io`
   - `APP_ENV` = `production`
5. Натисни **Deploy** → перевір `https://<твій-бек>.vercel.app/api/v1/health` (має повернути `{"status": "ok", ...}`).

---

## Крок 4. GitHub Pages (Хостинг фронтенду, $0/міс)

- Репозиторій: `vadymkatsel/programming-concepts` (адреса збережеться без змін!).
- На етапі релізу додамо GitHub Actions workflow `.github/workflows/deploy-frontend.yml`, який робить `npm ci && npm run build` із `VITE_BASE_PATH=/programming-concepts/`, `VITE_API_URL=https://<твій-бек>.vercel.app`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` і деплоїть `frontend/dist` у GitHub Pages.
- Локально для розробки достатньо `frontend/.env.local` + `backend/.env` (обидва в `.gitignore`!).

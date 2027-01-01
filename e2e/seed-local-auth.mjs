import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const LOCAL_USERS = [
  {
    email: 'test_superadmin@pc.dev',
    password: 'superadmin_dev',
    fullName: 'Local Superadmin',
    role: 'superadmin',
    attachGroup: false,
    assignTeacherGroup: false,
  },
  {
    email: 'test_teacher@pc.dev',
    password: 'teacher_dev',
    fullName: 'Local Teacher',
    role: 'teacher',
    attachGroup: false,
    assignTeacherGroup: true,
  },
  {
    email: 'test_student@pc.dev',
    password: 'student_dev',
    fullName: 'Local Student',
    role: 'student',
    attachGroup: true,
    assignTeacherGroup: false,
  },
  {
    email: 'test_listener@pc.dev',
    password: 'listener_dev',
    fullName: 'Local Listener',
    role: 'student',
    attachGroup: false,
    assignTeacherGroup: false,
  },
];

function parseEnvLines(output) {
  const env = {};
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

function getLocalSupabaseEnv() {
  const raw = execFileSync(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['--yes', 'supabase', 'status', '-o', 'env'],
    { cwd: ROOT_DIR, encoding: 'utf-8', shell: process.platform === 'win32' },
  );
  const env = parseEnvLines(raw);
  const apiUrl = env.API_URL || '';
  const dbUrl = env.DB_URL || '';
  const serviceRoleKey = env.SERVICE_ROLE_KEY || '';
  const anonKey = env.ANON_KEY || env.PUBLISHABLE_KEY || '';

  // Hard safety guard: NEVER run this seed script against a remote/prod instance.
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(apiUrl)) {
    throw new Error(`Refusing to seed non-local API_URL: "${apiUrl}"`);
  }
  if (!/@(127\.0\.0\.1|localhost)(:\d+)?\//i.test(dbUrl)) {
    throw new Error(`Refusing to seed non-local DB_URL: "${dbUrl}"`);
  }
  if (!serviceRoleKey || !anonKey) {
    throw new Error('Local Supabase status did not return SERVICE_ROLE_KEY and ANON_KEY.');
  }
  return { apiUrl: apiUrl.replace(/\/+$/, ''), dbUrl, serviceRoleKey, anonKey };
}

async function listAuthUsers(apiUrl, serviceRoleKey) {
  const res = await fetch(`${apiUrl}/auth/v1/admin/users?page=1&per_page=200`, {
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    },
  });
  if (!res.ok) {
    throw new Error(`Failed to list local auth users: ${res.status} ${await res.text()}`);
  }
  const data = await res.json();
  return Array.isArray(data?.users) ? data.users : [];
}

async function ensureAuthUser(apiUrl, serviceRoleKey, existingByEmail, user) {
  const existing = existingByEmail.get(user.email.toLowerCase());
  if (existing) {
    const res = await fetch(`${apiUrl}/auth/v1/admin/users/${existing.id}`, {
      method: 'PUT',
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        password: user.password,
        email_confirm: true,
        user_metadata: { full_name: user.fullName },
      }),
    });
    if (!res.ok) {
      throw new Error(`Failed to update ${user.email}: ${res.status} ${await res.text()}`);
    }
    console.log(`[seed-local-auth] Updated auth user password: ${user.email}`);
    return existing.id;
  }

  const res = await fetch(`${apiUrl}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email: user.email,
      password: user.password,
      email_confirm: true,
      user_metadata: { full_name: user.fullName },
    }),
  });
  if (!res.ok) {
    throw new Error(`Failed to create ${user.email}: ${res.status} ${await res.text()}`);
  }
  const created = await res.json();
  console.log(`[seed-local-auth] Created auth user: ${user.email}`);
  return created.id;
}

function syncProfilesAndGroups(dbUrl) {
  const pythonExe =
    process.platform === 'win32'
      ? path.join(ROOT_DIR, 'backend', '.venv', 'Scripts', 'python.exe')
      : path.join(ROOT_DIR, 'backend', '.venv', 'bin', 'python');

  const pyScript = `
import os, psycopg

db_url = os.environ["LOCAL_SEED_DB_URL"]
with psycopg.connect(db_url, autocommit=True) as conn:
    with conn.cursor() as cur:
        cur.execute("""
            SELECT g.id
            FROM public.groups g
            JOIN public.streams s ON s.id = g.stream_id
            WHERE s.code = 'AUDIT' AND lower(g.name) = lower('G1')
            LIMIT 1
        """)
        row = cur.fetchone()
        if row is None:
            raise RuntimeError("AUDIT/G1 group not found. Run 'npx supabase db reset' first.")
        audit_group_id = row[0]

        cur.execute(
            "UPDATE public.profiles SET role = 'superadmin', group_id = NULL, full_name = 'Local Superadmin' WHERE lower(email) = 'test_superadmin@pc.dev'"
        )
        cur.execute(
            "UPDATE public.profiles SET role = 'teacher', group_id = NULL, full_name = 'Local Teacher' WHERE lower(email) = 'test_teacher@pc.dev' RETURNING id"
        )
        teacher_row = cur.fetchone()
        if teacher_row:
            cur.execute(
                "INSERT INTO public.teacher_groups (teacher_id, group_id) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                (teacher_row[0], audit_group_id),
            )
        cur.execute(
            "UPDATE public.profiles SET role = 'student', group_id = %s, full_name = 'Local Student' WHERE lower(email) = 'test_student@pc.dev'",
            (audit_group_id,),
        )
        cur.execute(
            "UPDATE public.profiles SET role = 'student', group_id = NULL, full_name = 'Local Listener' WHERE lower(email) = 'test_listener@pc.dev'"
        )
print("[seed-local-auth] Synced roles & AUDIT/G1 assignments cleanly.")
`;

  execFileSync(pythonExe, ['-c', pyScript], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    env: { ...process.env, LOCAL_SEED_DB_URL: dbUrl },
  });
}

async function verifyUserSignIn(apiUrl, anonKey, user) {
  const res = await fetch(`${apiUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email: user.email,
      password: user.password,
    }),
  });
  if (!res.ok) {
    throw new Error(`Password sign-in check failed for ${user.email}: ${res.status}`);
  }
  const data = await res.json();
  if (!data?.access_token) {
    throw new Error(`Password sign-in did not return an access_token for ${user.email}.`);
  }
  console.log(`[seed-local-auth] Verified sign-in JWT: ${user.email}`);
}

async function main() {
  const { apiUrl, dbUrl, serviceRoleKey, anonKey } = getLocalSupabaseEnv();
  const existingUsers = await listAuthUsers(apiUrl, serviceRoleKey);
  const existingByEmail = new Map(
    existingUsers.filter((u) => u.email).map((u) => [u.email.toLowerCase(), u]),
  );

  for (const user of LOCAL_USERS) {
    await ensureAuthUser(apiUrl, serviceRoleKey, existingByEmail, user);
  }
  syncProfilesAndGroups(dbUrl);
  for (const user of LOCAL_USERS) {
    await verifyUserSignIn(apiUrl, anonKey, user);
  }
  console.log('[seed-local-auth] Done (passwords: <role>_dev).');
}

main().catch((err) => {
  console.error('[seed-local-auth] ERROR:', err.message);
  process.exit(1);
});

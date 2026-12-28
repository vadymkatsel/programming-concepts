import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const ENV_PATH = path.join(ROOT_DIR, '.env.e2e');
const LOG_DIR = path.join(__dirname, 'logs');
const REPORT_PATH = path.join(LOG_DIR, 'qa01-report.json');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  const result = {};
  const lines = fs.readFileSync(filePath, 'utf-8').split(/\r?\n/);
  for (const raw of lines) {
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
    result[key] = value;
  }
  return result;
}

const fileEnv = loadEnvFile(ENV_PATH);
if (!fileEnv) {
  console.error(
    '[QA-01] Не знайдено .env.e2e у корені репозиторію. Скопіюй .env.e2e.example → .env.e2e і заповни паролі тестових акаунтів.',
  );
  process.exit(1);
}

const cfg = {
  baseUrl: (process.env.E2E_BASE_URL || fileEnv.E2E_BASE_URL || 'http://localhost:5173').replace(
    /\/+$/,
    '',
  ),
  apiUrl: (process.env.E2E_API_URL || fileEnv.E2E_API_URL || 'http://localhost:8000').replace(
    /\/+$/,
    '',
  ),
  streamCode: process.env.E2E_STREAM_CODE || fileEnv.E2E_STREAM_CODE || 'AUDIT',
  groupName: process.env.E2E_GROUP_NAME || fileEnv.E2E_GROUP_NAME || 'G1',
  foreignStreamCode:
    process.env.E2E_FOREIGN_STREAM_CODE || fileEnv.E2E_FOREIGN_STREAM_CODE || 'TST-STRM',
  teacherEmail: process.env.E2E_TEACHER_EMAIL || fileEnv.E2E_TEACHER_EMAIL || 'test_teacher@pc.dev',
  teacherPassword: process.env.E2E_TEACHER_PASSWORD || fileEnv.E2E_TEACHER_PASSWORD || '',
  studentEmail: process.env.E2E_STUDENT_EMAIL || fileEnv.E2E_STUDENT_EMAIL || 'test_student@pc.dev',
  studentPassword: process.env.E2E_STUDENT_PASSWORD || fileEnv.E2E_STUDENT_PASSWORD || '',
  listenerEmail:
    process.env.E2E_LISTENER_EMAIL || fileEnv.E2E_LISTENER_EMAIL || 'test_listener@pc.dev',
  listenerPassword: process.env.E2E_LISTENER_PASSWORD || fileEnv.E2E_LISTENER_PASSWORD || '',
};

const missingPasswords = [
  ['E2E_TEACHER_PASSWORD', cfg.teacherPassword],
  ['E2E_STUDENT_PASSWORD', cfg.studentPassword],
  ['E2E_LISTENER_PASSWORD', cfg.listenerPassword],
]
  .filter(([, val]) => !val)
  .map(([k]) => k);

if (missingPasswords.length > 0) {
  console.error(
    `[QA-01] У .env.e2e не заповнено обов'язкові паролі: ${missingPasswords.join(', ')}.`,
  );
  process.exit(1);
}

const report = {
  startedAt: new Date().toISOString(),
  finishedAt: null,
  streamCode: cfg.streamCode,
  groupName: cfg.groupName,
  scenarios: [],
  unexpectedErrors: [],
  expectedNegativeChecks: [],
  cleanup: [],
};

let currentStep = 'bootstrap';
let expectedErrorMatchers = [];

function addFinding(scenario, status, summary, details = {}) {
  report.scenarios.push({ scenario, status, summary, details });
  const tag = status === 'PASS' ? 'PASS' : status === 'WARN' ? 'WARN' : 'FAIL';
  console.log(`[QA-01][${tag}] ${scenario}: ${summary}`);
}

async function withExpectedError(matcher, fn) {
  expectedErrorMatchers.push(matcher);
  try {
    return await fn();
  } finally {
    expectedErrorMatchers = expectedErrorMatchers.filter((m) => m !== matcher);
  }
}

function attachListeners(page, role) {
  page.on('pageerror', (err) => {
    report.unexpectedErrors.push({
      role,
      step: currentStep,
      kind: 'pageerror',
      url: page.url(),
      method: null,
      status: null,
      body: err.message,
    });
  });

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    const isExpected = expectedErrorMatchers.some((m) =>
      m({ role, step: currentStep, kind: 'console', url: page.url(), status: null, text }),
    );
    if (!isExpected) {
      report.unexpectedErrors.push({
        role,
        step: currentStep,
        kind: 'console.error',
        url: page.url(),
        method: null,
        status: null,
        body: text,
      });
    }
  });

  page.on('response', async (res) => {
    const status = res.status();
    if (status < 400) return;
    const url = res.url();
    const method = res.request().method();
    let body = '';
    try {
      body = (await res.text()).slice(0, 500);
    } catch {
      body = '';
    }
    const entry = { role, step: currentStep, kind: 'http', url, method, status, body };
    const isExpected = expectedErrorMatchers.some((m) => m(entry));
    if (isExpected) {
      report.expectedNegativeChecks.push(entry);
    } else {
      report.unexpectedErrors.push(entry);
    }
  });
}

async function getAccessToken(page) {
  return page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i) ?? '';
      if (!key.startsWith('sb-') || !key.endsWith('-auth-token')) continue;
      try {
        const parsed = JSON.parse(localStorage.getItem(key) ?? '{}');
        if (typeof parsed?.access_token === 'string') return parsed.access_token;
        if (typeof parsed?.currentSession?.access_token === 'string') {
          return parsed.currentSession.access_token;
        }
      } catch {
        // continue
      }
    }
    return null;
  });
}

async function apiJson(token, method, apiPath, body) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${cfg.apiUrl}${apiPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  if (res.status !== 204) {
    const ct = res.headers.get('content-type') ?? '';
    data = ct.includes('application/json') ? await res.json() : await res.text();
  }
  return { status: res.status, ok: res.ok, data };
}

async function signInViaUi(page, role, email, password) {
  currentStep = `login:${role}`;
  await page.goto(`${cfg.baseUrl}/profile`, { waitUntil: 'networkidle' });
  const toggleBtn = page.getByRole('button', { name: /паролем|email/i }).first();
  if (await toggleBtn.isVisible().catch(() => false)) {
    await toggleBtn.click();
  }
  await page.locator('input[type="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('form button[type="submit"]').first().click();
  await page.waitForFunction(
    () => {
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i) ?? '';
        if (k.startsWith('sb-') && k.endsWith('-auth-token')) return true;
      }
      return false;
    },
    { timeout: 15_000 },
  );
  await page.waitForLoadState('networkidle');
  const token = await getAccessToken(page);
  if (!token) {
    throw new Error(`Не вдалося отримати Supabase access_token після входу (${role}).`);
  }
  return token;
}

async function main() {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const runTag = Date.now().toString(36).slice(-5);
  const createdSessionIds = [];
  const createdBookingIds = [];
  let createdAssignmentId = null;
  let syntheticCsvEmail = `qa01.${runTag}@kse.org.ua`;
  let auditGroupId = null;
  let auditStreamId = null;
  let teacherToken = null;
  let student1Token = null;
  let student2Token = null;
  const studentInitialGroup = new Map();

  const browser = await chromium.launch({ headless: true });
  const ctxTeacher = await browser.newContext();
  const ctxStudent1 = await browser.newContext();
  const ctxStudent2 = await browser.newContext();

  const pageTeacher = await ctxTeacher.newPage();
  const pageStudent1 = await ctxStudent1.newPage();
  const pageStudent2 = await ctxStudent2.newPage();

  attachListeners(pageTeacher, 'teacher');
  attachListeners(pageStudent1, 'student1');
  attachListeners(pageStudent2, 'student2');

  try {
    // Sign in all 3 isolated contexts
    teacherToken = await signInViaUi(pageTeacher, 'teacher', cfg.teacherEmail, cfg.teacherPassword);
    student1Token = await signInViaUi(
      pageStudent1,
      'student1',
      cfg.studentEmail,
      cfg.studentPassword,
    );
    student2Token = await signInViaUi(
      pageStudent2,
      'student2',
      cfg.listenerEmail,
      cfg.listenerPassword,
    );

    // Resolve AUDIT stream & G1 group
    currentStep = 'resolve_audit_stream';
    const streamsRes = await apiJson(teacherToken, 'GET', '/api/v1/streams?include_archived=false');
    const auditStream = streamsRes.data?.streams?.find((s) => s.code === cfg.streamCode);
    if (!auditStream) {
      throw new Error(
        `Потік «${cfg.streamCode}» не знайдено для ${cfg.teacherEmail}. Створи його як superadmin і прив'яжи групу «${cfg.groupName}» до тестового викладача.`,
      );
    }
    auditStreamId = auditStream.id;

    const groupsRes = await apiJson(
      teacherToken,
      'GET',
      `/api/v1/groups?stream_id=${auditStreamId}&include_inactive=false`,
    );
    const auditGroup = groupsRes.data?.groups?.find((g) => g.name === cfg.groupName);
    if (!auditGroup) {
      throw new Error(`Групу «${cfg.groupName}» не знайдено в потоці «${cfg.streamCode}».`);
    }
    auditGroupId = auditGroup.id;

    // ------------------------------------------------------------------
    // SCENARIO 1: RBAC & Stream/Tab Isolation
    // ------------------------------------------------------------------
    currentStep = 'scenario_1_rbac';
    await withExpectedError(
      (e) => e.role === 'student1' && (e.status === 403 || e.kind === 'console'),
      async () => {
        await pageStudent1.goto(`${cfg.baseUrl}/admin`, { waitUntil: 'networkidle' });
      },
    );
    const studentAdminText = await pageStudent1.locator('body').innerText();
    const studentBlocked =
      !/панель керування/i.test(studentAdminText) ||
      /недостатньо прав|доступ обмежено|лише для викладач/i.test(studentAdminText);

    await pageTeacher.goto(`${cfg.baseUrl}/admin?tab=streams`, { waitUntil: 'networkidle' });
    const teacherAdminText = await pageTeacher.locator('body').innerText();
    const seesAudit = teacherAdminText.includes(cfg.streamCode);
    const hidesForeign = !teacherAdminText.includes(cfg.foreignStreamCode);
    const hidesWhitelist = !(await pageTeacher.getByRole('tab', { name: /whitelist/i }).count());
    const hidesUsersTab = !(await pageTeacher
      .getByRole('tab', { name: /^користувачі$/i })
      .count());

    const s1Ok = studentBlocked && seesAudit && hidesForeign && hidesWhitelist && hidesUsersTab;
    addFinding(
      '1_RBAC_ISOLATION',
      s1Ok ? 'PASS' : 'FAIL',
      s1Ok
        ? 'RBAC чистий: student заблокований, teacher бачить лише AUDIT без Whitelist/Користувачі.'
        : 'Виявлено розбіжність у RBAC-ізоляції.',
      { studentBlocked, seesAudit, hidesForeign, hidesWhitelist, hidesUsersTab },
    );

    // Ensure both test students are attached to AUDIT/G1 for scenarios 3–5
    const me1 = await apiJson(student1Token, 'GET', '/api/v1/auth/me');
    const me2 = await apiJson(student2Token, 'GET', '/api/v1/auth/me');
    studentInitialGroup.set(cfg.studentEmail, me1.data?.group?.id ?? null);
    studentInitialGroup.set(cfg.listenerEmail, me2.data?.group?.id ?? null);

    for (const [email, meRes] of [
      [cfg.studentEmail, me1],
      [cfg.listenerEmail, me2],
    ]) {
      if (meRes.data?.group?.id !== auditGroupId) {
        const attachRes = await apiJson(
          teacherToken,
          'POST',
          `/api/v1/groups/${auditGroupId}/students`,
          { email, full_name: meRes.data?.full_name || email, confirm_reassign: true },
        );
        if (!attachRes.ok) {
          throw new Error(
            `Не вдалося прикріпити ${email} до ${cfg.streamCode}/${cfg.groupName}: ${attachRes.status}`,
          );
        }
      }
    }

    // Ensure at least one assignment exists in AUDIT
    const assignsRes = await apiJson(
      teacherToken,
      'GET',
      `/api/v1/streams/${auditStreamId}/assignments?include_inactive=false`,
    );
    let targetAssignment = assignsRes.data?.assignments?.[0] ?? null;
    if (!targetAssignment) {
      const createdAssign = await apiJson(
        teacherToken,
        'POST',
        `/api/v1/streams/${auditStreamId}/assignments`,
        {
          work_type: 'Assignment',
          title: `QA-01 Work ${runTag}`,
          max_grade: 100,
          sort_order: 1,
          is_active: true,
        },
      );
      if (!createdAssign.ok) {
        throw new Error(`Не вдалося створити тестову роботу: ${createdAssign.status}`);
      }
      targetAssignment = createdAssign.data;
      createdAssignmentId = targetAssignment.id;
    }

    // ------------------------------------------------------------------
    // SCENARIO 2: CSV Import (BOM, dup, foreign domain, teacher) + Idempotency + Bulk-Detach
    // ------------------------------------------------------------------
    currentStep = 'scenario_2_csv';
    const csvContent = [
      '\uFEFF"First name","Last name","Email address",Groups',
      `QA,Student,${syntheticCsvEmail},${cfg.groupName}`,
      `QA,Dup,${syntheticCsvEmail},${cfg.groupName}`,
      `Foreign,Domain,outsider.${runTag}@example.com,${cfg.groupName}`,
      `Teacher,Row,${cfg.teacherEmail},${cfg.groupName}`,
    ].join('\n');

    const csvFilePayload = {
      name: `qa01_${runTag}.csv`,
      mimeType: 'text/csv',
      buffer: Buffer.from(csvContent, 'utf-8'),
    };

    const formDry = new FormData();
    formDry.append(
      'file',
      new Blob([csvFilePayload.buffer], { type: 'text/csv' }),
      csvFilePayload.name,
    );
    formDry.append('dry_run', 'true');
    const dryRes = await fetch(`${cfg.apiUrl}/api/v1/groups/${auditGroupId}/import-csv`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${teacherToken}` },
      body: formDry,
    });
    const dryJson = await dryRes.json();

    const formCommit = new FormData();
    formCommit.append(
      'file',
      new Blob([csvFilePayload.buffer], { type: 'text/csv' }),
      csvFilePayload.name,
    );
    formCommit.append('dry_run', 'false');
    const commitRes = await fetch(`${cfg.apiUrl}/api/v1/groups/${auditGroupId}/import-csv`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${teacherToken}` },
      body: formCommit,
    });
    const commitJson = await commitRes.json();

    const formRepeat = new FormData();
    formRepeat.append(
      'file',
      new Blob([csvFilePayload.buffer], { type: 'text/csv' }),
      csvFilePayload.name,
    );
    formRepeat.append('dry_run', 'false');
    const repeatRes = await fetch(`${cfg.apiUrl}/api/v1/groups/${auditGroupId}/import-csv`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${teacherToken}` },
      body: formRepeat,
    });
    const repeatJson = await repeatRes.json();

    const detachRes = await apiJson(
      teacherToken,
      'POST',
      `/api/v1/groups/${auditGroupId}/students/bulk-detach`,
      { emails: [syntheticCsvEmail] },
    );

    const dryIssues = (dryJson?.issues ?? []).map((i) => i.code);
    const hasExpectedIssues =
      dryIssues.includes('DUPLICATE_IN_CSV') &&
      dryIssues.includes('DISALLOWED_DOMAIN') &&
      dryIssues.includes('NON_STUDENT_ACCOUNT');
    const repeatUnchanged = (repeatJson?.unchanged_count ?? 0) >= 1;
    const detachOk = detachRes.ok && (detachRes.data?.detached_count ?? 0) >= 1;
    const s2Ok =
      dryRes.ok && commitRes.ok && repeatRes.ok && hasExpectedIssues && repeatUnchanged && detachOk;

    addFinding(
      '2_CSV_IDEMPOTENCY_DETACH',
      s2Ok ? 'PASS' : 'FAIL',
      s2Ok
        ? 'CSV (BOM, дубль, домен, викладач) → dry_run → імпорт → повтор unchanged → bulk-detach пройшли.'
        : 'Проблема в одному з етапів CSV-імпорту або bulk-detach.',
      {
        dryIssues,
        dryCounts: {
          created: dryJson?.created_count,
          updated: dryJson?.updated_count,
          unchanged: dryJson?.unchanged_count,
          skipped: dryJson?.skipped_count,
        },
        commitCounts: {
          created: commitJson?.created_count,
          updated: commitJson?.updated_count,
          unchanged: commitJson?.unchanged_count,
          skipped: commitJson?.skipped_count,
        },
        repeatCounts: {
          created: repeatJson?.created_count,
          updated: repeatJson?.updated_count,
          unchanged: repeatJson?.unchanged_count,
          skipped: repeatJson?.skipped_count,
        },
        detachData: detachRes.data,
      },
    );

    // ------------------------------------------------------------------
    // SCENARIO 3: Concurrent Booking (Promise.all) + Lottery Privacy Check
    // ------------------------------------------------------------------
    currentStep = 'scenario_3_concurrent_booking';
    const startOpen = new Date(Date.now() + 2 * 60 * 60_000);
    const endOpen = new Date(startOpen.getTime() + 90 * 60_000);
    const openSessionRes = await apiJson(teacherToken, 'POST', '/api/v1/defenses/sessions', {
      stream_id: auditStreamId,
      group_ids: [auditGroupId],
      title: `QA01-Open-${runTag}`,
      starts_at: startOpen.toISOString(),
      ends_at: endOpen.toISOString(),
      avg_duration_min: 10,
      max_tickets: 10,
      max_tickets_per_student: 2,
      status: 'open',
    });
    if (!openSessionRes.ok) {
      throw new Error(`Не вдалося створити open-сесію: ${openSessionRes.status}`);
    }
    const openSession = openSessionRes.data;
    createdSessionIds.push(openSession.id);

    const [book1, book2] = await Promise.all([
      apiJson(student1Token, 'POST', `/api/v1/defenses/sessions/${openSession.id}/bookings`, {
        assignment_ids: [targetAssignment.id],
      }),
      apiJson(student2Token, 'POST', `/api/v1/defenses/sessions/${openSession.id}/bookings`, {
        assignment_ids: [targetAssignment.id],
      }),
    ]);

    const t1 = book1.data?.tickets?.[0] ?? null;
    const t2 = book2.data?.tickets?.[0] ?? null;
    if (t1) createdBookingIds.push(t1.id);
    if (t2) createdBookingIds.push(t2.id);

    const positions = [t1?.queue_position, t2?.queue_position].sort((a, b) => a - b);
    const no500 = book1.status < 500 && book2.status < 500;
    const exactSlots = positions[0] === 1 && positions[1] === 2;

    // Lottery privacy check via Network + DOM for student1
    const s1SessionsRes = await apiJson(student1Token, 'GET', '/api/v1/defenses/sessions');
    const s1RawJson = JSON.stringify(s1SessionsRes.data ?? {});
    const leakInJson =
      s1RawJson.includes(cfg.listenerEmail) ||
      s1RawJson.includes('"student_email"') ||
      (me2.data?.full_name && s1RawJson.includes(me2.data.full_name));

    await pageStudent1.goto(`${cfg.baseUrl}/defenses`, { waitUntil: 'networkidle' });
    const s1Dom = await pageStudent1.locator('body').innerText();
    const leakInDom =
      s1Dom.includes(cfg.listenerEmail) ||
      Boolean(me2.data?.full_name && s1Dom.includes(me2.data.full_name));

    const s3Ok = book1.ok && book2.ok && no500 && exactSlots && !leakInJson && !leakInDom;
    addFinding(
      '3_CONCURRENT_BOOKING_PRIVACY',
      s3Ok ? 'PASS' : 'FAIL',
      s3Ok
        ? 'Promise.all видав #1 і #2 без дублів/500; чужі дані приховані в DOM і Network.'
        : 'Збій у конкурентному записі або приватності черги.',
      { book1Status: book1.status, book2Status: book2.status, positions, leakInJson, leakInDom },
    );

    // ------------------------------------------------------------------
    // SCENARIO 4: Teacher Queue Ops («Мадам Умна»: draft transfer, swap, grade -> completed)
    // ------------------------------------------------------------------
    currentStep = 'scenario_4_madam_umna';
    const startDraft = new Date(Date.now() + 26 * 60 * 60_000);
    const endDraft = new Date(startDraft.getTime() + 90 * 60_000);
    const draftSessionRes = await apiJson(teacherToken, 'POST', '/api/v1/defenses/sessions', {
      stream_id: auditStreamId,
      group_ids: [auditGroupId],
      title: `QA01-Draft-${runTag}`,
      starts_at: startDraft.toISOString(),
      ends_at: endDraft.toISOString(),
      avg_duration_min: 10,
      max_tickets: 10,
      max_tickets_per_student: 2,
      status: 'draft',
    });
    if (!draftSessionRes.ok) {
      throw new Error(`Не вдалося створити draft-сесію: ${draftSessionRes.status}`);
    }
    const draftSession = draftSessionRes.data;
    createdSessionIds.push(draftSession.id);

    // Determine which ticket belongs to student1 vs student2
    const ticketStudent1 = t1;
    const ticketStudent2 = t2;

    // Transfer student2 into draft session -> should get #1
    const trRes = await apiJson(
      teacherToken,
      'POST',
      `/api/v1/defenses/bookings/${ticketStudent2.id}/transfer`,
      { target_session_id: draftSession.id },
    );
    const transferredTicket = trRes.data;
    if (transferredTicket?.id) createdBookingIds.push(transferredTicket.id);

    // Reorder student2 inside draft session: #1 -> #3 (free slot), then test grade auto-complete
    const moveRes = await apiJson(
      teacherToken,
      'POST',
      `/api/v1/defenses/sessions/${draftSession.id}/bookings/reorder`,
      { booking_id: transferredTicket.id, target_position: 3 },
    );

    // Grade student1 in open session -> auto-completed
    const gradeRes = await apiJson(
      teacherToken,
      'PATCH',
      `/api/v1/defenses/bookings/${ticketStudent1.id}`,
      { grade: 92 },
    );

    // Verify student1 is blocked from re-booking the completed assignment
    const rebookRes = await withExpectedError(
      (e) => e.status === 409,
      () =>
        apiJson(student1Token, 'POST', `/api/v1/defenses/sessions/${openSession.id}/bookings`, {
          assignment_ids: [targetAssignment.id],
        }),
    );

    const trGot1 = trRes.ok && transferredTicket?.queue_position === 1;
    const moveOk = moveRes.ok;
    const autoCompleted = gradeRes.ok && gradeRes.data?.status === 'completed';
    const rebookBlocked =
      rebookRes.status === 409 &&
      rebookRes.data?.error?.code === 'ASSIGNMENT_ALREADY_COMPLETED';

    const s4Ok = trGot1 && moveOk && autoCompleted && rebookBlocked;
    addFinding(
      '4_MADAM_UMNA_QUEUE_OPS',
      s4Ok ? 'PASS' : 'FAIL',
      s4Ok
        ? 'Transfer у draft (#1), reorder, авто-completed при виставленні оцінки та блок повторного запису пройшли.'
        : 'Збій у сценарії керування чергою.',
      { trGot1, moveOk, autoCompleted, rebookBlocked, rebookCode: rebookRes.data?.error?.code },
    );

    // ------------------------------------------------------------------
    // SCENARIO 5: Time Windows & Cancel (before starts_at vs started)
    // ------------------------------------------------------------------
    currentStep = 'scenario_5_time_windows';
    // Open draft session so student2 can cancel before starts_at
    await apiJson(teacherToken, 'PATCH', `/api/v1/defenses/sessions/${draftSession.id}`, {
      status: 'open',
    });
    const cancelBeforeRes = await apiJson(
      student2Token,
      'DELETE',
      `/api/v1/defenses/bookings/${transferredTicket.id}`,
    );

    // Now create a started session (starts_at in past, ends_at in future)
    const pastStart = new Date(Date.now() - 15 * 60_000);
    const futureEnd = new Date(Date.now() + 75 * 60_000);
    const startedRes = await apiJson(teacherToken, 'POST', '/api/v1/defenses/sessions', {
      stream_id: auditStreamId,
      group_ids: [auditGroupId],
      title: `QA01-Started-${runTag}`,
      starts_at: pastStart.toISOString(),
      ends_at: futureEnd.toISOString(),
      avg_duration_min: 10,
      max_tickets: 10,
      max_tickets_per_student: 2,
      status: 'open',
    });
    const startedSession = startedRes.data;
    if (startedSession?.id) createdSessionIds.push(startedSession.id);

    const lateBook = await apiJson(
      student2Token,
      'POST',
      `/api/v1/defenses/sessions/${startedSession.id}/bookings`,
      { assignment_ids: [targetAssignment.id] },
    );
    const lateTicket = lateBook.data?.tickets?.[0] ?? null;
    if (lateTicket?.id) createdBookingIds.push(lateTicket.id);

    const lateCancel = await withExpectedError(
      (e) => e.status === 409,
      () =>
        apiJson(student2Token, 'DELETE', `/api/v1/defenses/bookings/${lateTicket.id}`),
    );

    const s5Ok =
      cancelBeforeRes.status === 204 &&
      lateBook.ok &&
      lateCancel.status === 409 &&
      lateCancel.data?.error?.code === 'SESSION_NOT_OPEN';

    addFinding(
      '5_TIME_WINDOWS_CANCEL',
      s5Ok ? 'PASS' : 'FAIL',
      s5Ok
        ? 'Самоскасування до starts_at дозволене (204); після starts_at заблоковане (409 SESSION_NOT_OPEN).'
        : 'Збій у часових правилах скасування.',
      {
        cancelBeforeStatus: cancelBeforeRes.status,
        lateBookStatus: lateBook.status,
        lateCancelStatus: lateCancel.status,
        lateCancelCode: lateCancel.data?.error?.code,
      },
    );
  } catch (err) {
    addFinding(currentStep, 'FAIL', err instanceof Error ? err.message : String(err));
  } finally {
    // Cleanup strictly inside AUDIT so the database stays clean
    currentStep = 'cleanup';
    if (teacherToken) {
      for (const bid of createdBookingIds) {
        try {
          const r = await apiJson(teacherToken, 'DELETE', `/api/v1/defenses/bookings/${bid}`);
          report.cleanup.push({ kind: 'booking', id: bid, status: r.status });
        } catch {
          report.cleanup.push({ kind: 'booking', id: bid, status: 'error' });
        }
      }
      for (const sid of createdSessionIds) {
        try {
          const del = await apiJson(teacherToken, 'DELETE', `/api/v1/defenses/sessions/${sid}`);
          if (del.status === 409) {
            await apiJson(teacherToken, 'PATCH', `/api/v1/defenses/sessions/${sid}`, {
              status: 'closed',
            });
            report.cleanup.push({ kind: 'session', id: sid, status: 'closed_fallback' });
          } else {
            report.cleanup.push({ kind: 'session', id: sid, status: del.status });
          }
        } catch {
          report.cleanup.push({ kind: 'session', id: sid, status: 'error' });
        }
      }
      if (auditGroupId) {
        await apiJson(teacherToken, 'POST', `/api/v1/groups/${auditGroupId}/students/bulk-detach`, {
          emails: [syntheticCsvEmail],
        });
      }
      if (createdAssignmentId) {
        await apiJson(teacherToken, 'DELETE', `/api/v1/streams/assignments/${createdAssignmentId}`);
      }
      // Restore initial group state for listener if originally unassigned
      for (const [email, initialGroup] of studentInitialGroup.entries()) {
        if (initialGroup === null && auditGroupId) {
          await apiJson(
            teacherToken,
            'DELETE',
            `/api/v1/groups/${auditGroupId}/students?email=${encodeURIComponent(email)}`,
          );
          report.cleanup.push({ kind: 'restore_listener', email, status: 'detached' });
        }
      }
    }

    await ctxTeacher.close();
    await ctxStudent1.close();
    await ctxStudent2.close();
    await browser.close();

    report.finishedAt = new Date().toISOString();
    fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf-8');
    console.log(`\n[QA-01] Структурований звіт записано у: ${REPORT_PATH}`);
    console.log(
      `[QA-01] Неочікуваних помилок (console/pageerror/HTTP): ${report.unexpectedErrors.length}`,
    );

    const hasFail = report.scenarios.some((s) => s.status === 'FAIL');
    if (hasFail || report.unexpectedErrors.length > 0) {
      process.exitCode = 1;
    }
  }
}

main();

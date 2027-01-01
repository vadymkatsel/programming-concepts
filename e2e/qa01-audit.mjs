import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const ENV_PATH = path.join(ROOT_DIR, '.env.e2e');
const LOG_DIR = path.join(__dirname, 'logs');
const REPORT_PATH = path.join(LOG_DIR, 'qa01-report.json');

const TOURS_SEEN_PAYLOAD = JSON.stringify({
  site_home: 1,
  student_defenses: 1,
  teacher_defenses: 1,
  teacher_admin: 1,
});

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
  superadminEmail:
    process.env.E2E_SUPERADMIN_EMAIL || fileEnv.E2E_SUPERADMIN_EMAIL || '',
  superadminPassword:
    process.env.E2E_SUPERADMIN_PASSWORD || fileEnv.E2E_SUPERADMIN_PASSWORD || '',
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
  superadminChecksEnabled: Boolean(cfg.superadminEmail && cfg.superadminPassword),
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

async function seedToursSeen(context) {
  await context.addInitScript((payload) => {
    try {
      window.localStorage.setItem('pc_tours_seen_v1', payload);
    } catch {
      // Ignore storage restrictions
    }
  }, TOURS_SEEN_PAYLOAD);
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

async function apiJson(token, method, apiPath, body, extraHeaders = {}) {
  const headers = { Accept: 'application/json', ...extraHeaders };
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
  return {
    status: res.status,
    ok: res.ok,
    data,
    headers: Object.fromEntries(res.headers.entries()),
  };
}

async function checkTourAnchors(page, anchors, tourChecks) {
  for (const anchor of anchors) {
    const visible = await page
      .locator(`[data-tour="${anchor}"]`)
      .first()
      .isVisible()
      .catch(() => false);
    tourChecks[anchor] = Boolean(tourChecks[anchor] || visible);
  }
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
  let createdWhitelistEmail = null;
  const syntheticCsvEmail = `qa01.${runTag}@kse.org.ua`;
  let auditGroupId = null;
  let auditStreamId = null;
  let teacherToken = null;
  let student1Token = null;
  let student2Token = null;
  let superadminToken = null;
  const studentInitialGroup = new Map();
  const tourChecks = {};

  const browser = await chromium.launch({ headless: true });
  const ctxGuest = await browser.newContext();
  const ctxTeacher = await browser.newContext();
  const ctxStudent1 = await browser.newContext();
  const ctxStudent2 = await browser.newContext();
  let ctxSuperadmin = null;

  await seedToursSeen(ctxTeacher);
  await seedToursSeen(ctxStudent1);
  await seedToursSeen(ctxStudent2);

  const pageGuest = await ctxGuest.newPage();
  const pageTeacher = await ctxTeacher.newPage();
  const pageStudent1 = await ctxStudent1.newPage();
  const pageStudent2 = await ctxStudent2.newPage();

  attachListeners(pageGuest, 'guest');
  attachListeners(pageTeacher, 'teacher');
  attachListeners(pageStudent1, 'student1');
  attachListeners(pageStudent2, 'student2');

  try {
    // ------------------------------------------------------------------
    // SCENARIO 1: Guest Public Routes, Lazy Chunks, WelcomeCurtain Escape & Public Cache
    // ------------------------------------------------------------------
    currentStep = 'scenario_1_guest_public';
    await pageGuest.goto(`${cfg.baseUrl}/`, { waitUntil: 'networkidle' });
    const curtainDialog = pageGuest.locator('[role="dialog"]').first();
    let welcomeDismissed = true;
    if (await curtainDialog.isVisible().catch(() => false)) {
      await pageGuest.keyboard.press('Escape');
      welcomeDismissed = await curtainDialog
        .waitFor({ state: 'hidden', timeout: 3000 })
        .then(() => true)
        .catch(() => false);
    }
    await checkTourAnchors(pageGuest, ['home.courses', 'home.rail', 'home.search'], tourChecks);

    for (const route of ['/courses/be', '/about', '/defenses', '/admin']) {
      await pageGuest.goto(`${cfg.baseUrl}${route}`, { waitUntil: 'networkidle' });
    }
    const guestAdminText = await pageGuest.locator('body').innerText();
    const guestAdminBlocked =
      !/панель керування/i.test(guestAdminText) ||
      /увійти|доступ обмежено|недостатньо прав/i.test(guestAdminText);

    const coursesRes = await apiJson(null, 'GET', '/api/v1/courses/be/modules');
    const coursesCache = (coursesRes.headers['cache-control'] || '').toLowerCase();
    const coursesCacheOk =
      coursesRes.status === 200 &&
      coursesCache.includes('public') &&
      coursesCache.includes('s-maxage=120');

    const s1Ok = welcomeDismissed && guestAdminBlocked && coursesCacheOk;
    addFinding(
      '1_GUEST_PUBLIC_AND_LAZY_UI',
      s1Ok ? 'PASS' : 'FAIL',
      s1Ok
        ? 'Гість: WelcomeCurtain закривається по Escape, lazy-роути без помилок, public s-maxage=120 на /courses.'
        : 'Проблема на публічних роутах, WelcomeCurtain або Cache-Control курсів.',
      { welcomeDismissed, guestAdminBlocked, coursesStatus: coursesRes.status, coursesCache },
    );

    // Sign in isolated authenticated contexts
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

    if (cfg.superadminEmail && cfg.superadminPassword) {
      ctxSuperadmin = await browser.newContext();
      await seedToursSeen(ctxSuperadmin);
      const pageSuperadmin = await ctxSuperadmin.newPage();
      attachListeners(pageSuperadmin, 'superadmin');
      superadminToken = await signInViaUi(
        pageSuperadmin,
        'superadmin',
        cfg.superadminEmail,
        cfg.superadminPassword,
      );
    }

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
    // SCENARIO 2: Auth Cache-Control, RBAC, Teacher IDOR & Optional Superadmin
    // ------------------------------------------------------------------
    currentStep = 'scenario_2_auth_rbac_idor';
    const teacherMe = await apiJson(teacherToken, 'GET', '/api/v1/auth/me');
    const me1 = await apiJson(student1Token, 'GET', '/api/v1/auth/me');
    const me2 = await apiJson(student2Token, 'GET', '/api/v1/auth/me');

    const teacherMeCache = (teacherMe.headers['cache-control'] || '').toLowerCase();
    const studentMeCache = (me1.headers['cache-control'] || '').toLowerCase();
    const meCacheNoStore =
      teacherMeCache.includes('private') &&
      teacherMeCache.includes('no-store') &&
      studentMeCache.includes('private') &&
      studentMeCache.includes('no-store');

    const studentUsersRes = await apiJson(student1Token, 'GET', '/api/v1/users');
    const studentReorderRes = await apiJson(
      student1Token,
      'PATCH',
      '/api/v1/courses/be/modules/reorder',
      { items: [] },
    );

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
    await checkTourAnchors(pageTeacher, ['admin.tabs', 'admin.import', 'admin.streams'], tourChecks);

    // Teacher IDOR check: requesting another teacher_id must still return only own sessions
    const idorSessionsRes = await apiJson(
      teacherToken,
      'GET',
      '/api/v1/defenses/sessions?mine=false&teacher_id=00000000-0000-0000-0000-000000000001',
    );
    const idorSessions = idorSessionsRes.data?.sessions ?? [];
    const idorBlocked =
      idorSessionsRes.ok &&
      idorSessions.every((s) => s.teacher_id === teacherMe.data?.id);

    let superadminOk = true;
    const superadminDetails = { skipped: !superadminToken };
    if (superadminToken) {
      const saMe = await apiJson(superadminToken, 'GET', '/api/v1/auth/me');
      const saUsers = await apiJson(superadminToken, 'GET', '/api/v1/users?limit=10');
      const saUsersCache = (saUsers.headers['cache-control'] || '').toLowerCase();
      const saWlList = await apiJson(superadminToken, 'GET', '/api/v1/allowed-emails');
      const selfDemote = await apiJson(
        superadminToken,
        'PATCH',
        `/api/v1/users/${saMe.data?.id}`,
        { role: 'student' },
      );

      const syntheticWl = `qa01-wl-${runTag}@example.com`;
      const wlCreate = await apiJson(superadminToken, 'POST', '/api/v1/allowed-emails', {
        email: syntheticWl,
        note: `QA01-${runTag}`,
      });
      if (wlCreate.ok) createdWhitelistEmail = syntheticWl;
      const wlDelete = wlCreate.ok
        ? await apiJson(
            superadminToken,
            'DELETE',
            `/api/v1/allowed-emails?email=${encodeURIComponent(syntheticWl)}`,
          )
        : { status: 0, ok: false };
      if (wlDelete.ok) createdWhitelistEmail = null;

      superadminOk =
        saUsers.ok &&
        saUsersCache.includes('private') &&
        saUsersCache.includes('no-store') &&
        saWlList.ok &&
        selfDemote.status === 409 &&
        wlCreate.ok &&
        wlDelete.ok;
      Object.assign(superadminDetails, {
        saMeRole: saMe.data?.role ?? null,
        usersStatus: saUsers.status,
        usersCache: saUsersCache,
        wlListStatus: saWlList.status,
        selfDemoteStatus: selfDemote.status,
        wlCreateStatus: wlCreate.status,
        wlDeleteStatus: wlDelete.status,
      });
    }

    const s2Ok =
      meCacheNoStore &&
      studentBlocked &&
      studentUsersRes.status === 403 &&
      studentReorderRes.status === 403 &&
      seesAudit &&
      hidesForeign &&
      hidesWhitelist &&
      hidesUsersTab &&
      idorBlocked &&
      superadminOk;

    addFinding(
      '2_AUTH_CACHE_RBAC_IDOR',
      s2Ok ? 'PASS' : 'FAIL',
      s2Ok
        ? `Cache-Control no-store, RBAC, IDOR${superadminToken ? ' та superadmin перевірки' : ' (superadmin пропущено)'} пройшли.`
        : 'Виявлено розбіжність у Cache-Control, RBAC, IDOR або superadmin-перевірках.',
      {
        meCacheNoStore,
        studentBlocked,
        studentUsersStatus: studentUsersRes.status,
        studentReorderStatus: studentReorderRes.status,
        seesAudit,
        hidesForeign,
        hidesWhitelist,
        hidesUsersTab,
        idorBlocked,
        superadminDetails,
      },
    );

    // Ensure both test students are attached to AUDIT/G1 for scenarios 4–6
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

    // Always create a fresh per-run assignment in AUDIT so leftover bookings never collide
    const createdAssign = await apiJson(
      teacherToken,
      'POST',
      `/api/v1/streams/${auditStreamId}/assignments`,
      {
        work_type: 'Assignment',
        title: `QA-01 Work ${runTag}`,
        max_grade: 100,
        sort_order: 99,
        is_active: true,
      },
    );
    if (!createdAssign.ok) {
      throw new Error(`Не вдалося створити тестову роботу: ${createdAssign.status}`);
    }
    const targetAssignment = createdAssign.data;
    createdAssignmentId = targetAssignment.id;

    // ------------------------------------------------------------------
    // SCENARIO 3: CSV Import (BOM, dup, domain, teacher) + Idempotency + Bulk-Detach + AssignmentFormModal Validation
    // ------------------------------------------------------------------
    currentStep = 'scenario_3_csv_and_modal';
    const csvContent = [
      '\uFEFF"First name","Last name","Email address",Groups',
      `QA,Student,${syntheticCsvEmail},${cfg.groupName}`,
      `QA,Dup,${syntheticCsvEmail},${cfg.groupName}`,
      `Foreign,Domain,outsider.${runTag}@example.com,${cfg.groupName}`,
      `Teacher,Row,${cfg.teacherEmail},${cfg.groupName}`,
    ].join('\n');

    const csvBuffer = Buffer.from(csvContent, 'utf-8');
    const makeCsvForm = (dryRun) => {
      const form = new FormData();
      form.append('file', new Blob([csvBuffer], { type: 'text/csv' }), `qa01_${runTag}.csv`);
      form.append('dry_run', dryRun);
      return form;
    };

    const dryRes = await fetch(`${cfg.apiUrl}/api/v1/groups/${auditGroupId}/import-csv`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${teacherToken}` },
      body: makeCsvForm('true'),
    });
    const dryJson = await dryRes.json();

    const commitRes = await fetch(`${cfg.apiUrl}/api/v1/groups/${auditGroupId}/import-csv`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${teacherToken}` },
      body: makeCsvForm('false'),
    });
    await commitRes.json();

    const repeatRes = await fetch(`${cfg.apiUrl}/api/v1/groups/${auditGroupId}/import-csv`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${teacherToken}` },
      body: makeCsvForm('false'),
    });
    const repeatJson = await repeatRes.json();

    const detachRes = await apiJson(
      teacherToken,
      'POST',
      `/api/v1/groups/${auditGroupId}/students/bulk-detach`,
      { emails: [syntheticCsvEmail] },
    );

    // UI smoke on AssignmentFormModal: maxGrade=0 must not submit or close modal
    let invalidAssignmentSubmitted = false;
    const reqHandler = (req) => {
      if (req.method() === 'POST' && req.url().includes('/assignments')) {
        invalidAssignmentSubmitted = true;
      }
    };
    pageTeacher.on('request', reqHandler);
    let modalValidationOk = false;
    try {
      const addWorkBtn = pageTeacher.getByRole('button', { name: /додати роботу/i }).first();
      await addWorkBtn.click();
      const titleInput = pageTeacher.locator('#assignment-title-input');
      const gradeInput = pageTeacher.locator('#assignment-grade-input');
      await titleInput.fill(`Invalid-${runTag}`);
      await gradeInput.fill('0');
      await pageTeacher.locator('[role="dialog"] button[type="submit"]').first().click();
      const isGradeInvalid = await gradeInput.evaluate((el) => !el.checkValidity());
      const modalStillOpen = await titleInput.isVisible().catch(() => false);
      modalValidationOk = isGradeInvalid && modalStillOpen && !invalidAssignmentSubmitted;
      await pageTeacher.keyboard.press('Escape');
    } finally {
      pageTeacher.off('request', reqHandler);
    }

    const dryIssues = (dryJson?.issues ?? []).map((i) => i.code);
    const hasExpectedIssues =
      dryIssues.includes('DUPLICATE_IN_CSV') &&
      dryIssues.includes('DISALLOWED_DOMAIN') &&
      dryIssues.includes('NON_STUDENT_ACCOUNT');
    const repeatUnchanged = (repeatJson?.unchanged_count ?? 0) >= 1;
    const detachOk = detachRes.ok && (detachRes.data?.detached_count ?? 0) >= 1;
    const s3Ok =
      dryRes.ok &&
      commitRes.ok &&
      repeatRes.ok &&
      hasExpectedIssues &&
      repeatUnchanged &&
      detachOk &&
      modalValidationOk;

    addFinding(
      '3_CSV_ROSTER_AND_ASSIGNMENT_MODAL',
      s3Ok ? 'PASS' : 'FAIL',
      s3Ok
        ? 'CSV (BOM/дубль/домен/викладач) → idempotent → bulk-detach та UI-валідація maxGrade=0 пройшли.'
        : 'Проблема в CSV-імпорті, bulk-detach або UI-валідації AssignmentFormModal.',
      {
        dryIssues,
        repeatUnchanged,
        detachOk,
        modalValidationOk,
        invalidAssignmentSubmitted,
      },
    );

    // ------------------------------------------------------------------
    // SCENARIO 4: Concurrent Booking (Promise.all) + Lottery Privacy Check
    // ------------------------------------------------------------------
    currentStep = 'scenario_4_concurrent_booking';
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
    await checkTourAnchors(
      pageStudent1,
      ['defenses.student.tickets', 'defenses.student.sessions'],
      tourChecks,
    );

    const s4Ok = book1.ok && book2.ok && no500 && exactSlots && !leakInJson && !leakInDom;
    addFinding(
      '4_CONCURRENT_BOOKING_PRIVACY',
      s4Ok ? 'PASS' : 'FAIL',
      s4Ok
        ? 'Promise.all видав #1 і #2 без дублів/500; чужі дані приховані в DOM і Network.'
        : 'Збій у конкурентному записі або приватності черги.',
      {
        book1Status: book1.status,
        book2Status: book2.status,
        book1Error: book1.ok ? null : book1.data?.error ?? book1.data,
        book2Error: book2.ok ? null : book2.data?.error ?? book2.data,
        positions,
        leakInJson,
        leakInDom,
      },
    );

    // ------------------------------------------------------------------
    // SCENARIO 5: Queue Ops, Real UI QueueRow Escape Fix & Wave 5 Invariants
    // ------------------------------------------------------------------
    currentStep = 'scenario_5_queue_ops_and_invariants';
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

    const trRes = await apiJson(
      teacherToken,
      'POST',
      `/api/v1/defenses/bookings/${t2.id}/transfer`,
      { target_session_id: draftSession.id },
    );
    const transferredTicket = trRes.data;
    if (transferredTicket?.id) createdBookingIds.push(transferredTicket.id);

    const moveRes = await apiJson(
      teacherToken,
      'POST',
      `/api/v1/defenses/sessions/${draftSession.id}/bookings/reorder`,
      { booking_id: transferredTicket.id, target_position: 3 },
    );

    // Real UI QueueRow Escape test on openSession
    await pageTeacher.goto(`${cfg.baseUrl}/defenses`, { waitUntil: 'networkidle' });
    await checkTourAnchors(
      pageTeacher,
      ['defenses.teacher.queue', 'defenses.teacher.create-btn'],
      tourChecks,
    );
    const openSessionBtn = pageTeacher.getByText(openSession.title).first();
    if (await openSessionBtn.isVisible().catch(() => false)) {
      await openSessionBtn.click();
      await pageTeacher.waitForLoadState('networkidle');
    }
    const gradeInput = pageTeacher.locator('input[aria-label^="Оцінка для"]').first();
    await gradeInput.waitFor({ state: 'visible', timeout: 10_000 });
    await gradeInput.click();
    await gradeInput.fill('77');
    await gradeInput.press('Escape');
    const gradeInputAfterEsc = await gradeInput.inputValue();
    const tableAfterEsc = await apiJson(
      teacherToken,
      'GET',
      `/api/v1/defenses/sessions/${openSession.id}/table`,
    );
    const t1RowAfterEsc = (tableAfterEsc.data?.rows ?? []).find((r) => r.id === t1.id);
    const escapeDidNotCommit =
      gradeInputAfterEsc === '' &&
      t1RowAfterEsc?.grade === null &&
      t1RowAfterEsc?.status === 'active';

    // API grade > max_grade -> 400
    const overGradeRes = await withExpectedError(
      (e) => e.status === 400,
      () =>
        apiJson(teacherToken, 'PATCH', `/api/v1/defenses/bookings/${t1.id}`, {
          grade: targetAssignment.max_grade + 50,
        }),
    );

    // Valid grade -> auto completed & rebook blocked
    const gradeRes = await apiJson(
      teacherToken,
      'PATCH',
      `/api/v1/defenses/bookings/${t1.id}`,
      { grade: 92 },
    );
    const rebookRes = await withExpectedError(
      (e) => e.status === 409,
      () =>
        apiJson(student1Token, 'POST', `/api/v1/defenses/sessions/${openSession.id}/bookings`, {
          assignment_ids: [targetAssignment.id],
        }),
    );

    // DELETE non-empty session -> 409
    const delNonEmptyRes = await apiJson(
      teacherToken,
      'DELETE',
      `/api/v1/defenses/sessions/${openSession.id}`,
    );

    // Cancelled -> active respects shrunk max_tickets
    await apiJson(teacherToken, 'PATCH', `/api/v1/defenses/bookings/${transferredTicket.id}`, {
      status: 'cancelled',
    });
    await apiJson(teacherToken, 'PATCH', `/api/v1/defenses/sessions/${draftSession.id}`, {
      max_tickets: 2,
    });
    const restoreTooHighRes = await apiJson(
      teacherToken,
      'PATCH',
      `/api/v1/defenses/bookings/${transferredTicket.id}`,
      { status: 'active' },
    );
    await apiJson(teacherToken, 'PATCH', `/api/v1/defenses/sessions/${draftSession.id}`, {
      max_tickets: 10,
    });
    const restoreOkRes = await apiJson(
      teacherToken,
      'PATCH',
      `/api/v1/defenses/bookings/${transferredTicket.id}`,
      { status: 'active' },
    );

    const trGot1 = trRes.ok && transferredTicket?.queue_position === 1;
    const moveOk = moveRes.ok;
    const overGradeBlocked = overGradeRes.status === 400;
    const autoCompleted = gradeRes.ok && gradeRes.data?.status === 'completed';
    const rebookBlocked =
      rebookRes.status === 409 &&
      rebookRes.data?.error?.code === 'ASSIGNMENT_ALREADY_COMPLETED';
    const delNonEmptyBlocked = delNonEmptyRes.status === 409;
    const restoreCapOk =
      restoreTooHighRes.status === 409 &&
      restoreOkRes.ok &&
      restoreOkRes.data?.status === 'active';

    const s5Ok =
      trGot1 &&
      moveOk &&
      escapeDidNotCommit &&
      overGradeBlocked &&
      autoCompleted &&
      rebookBlocked &&
      delNonEmptyBlocked &&
      restoreCapOk;

    addFinding(
      '5_QUEUE_OPS_UI_GRADE_AND_INVARIANTS',
      s5Ok ? 'PASS' : 'FAIL',
      s5Ok
        ? 'Transfer/reorder, UI Escape, grade>max_grade (400), авто-completed, DELETE зайнятої (409) та restore cap (409→200) пройшли.'
        : 'Збій у сценарії керування чергою або інваріантах Wave 5.',
      {
        trGot1,
        moveOk,
        escapeDidNotCommit,
        gradeInputAfterEsc,
        overGradeStatus: overGradeRes.status,
        autoCompleted,
        rebookBlocked,
        delNonEmptyStatus: delNonEmptyRes.status,
        restoreTooHighStatus: restoreTooHighRes.status,
        restoreOkStatus: restoreOkRes.status,
      },
    );

    // ------------------------------------------------------------------
    // SCENARIO 6: Time Windows & Cancel (before starts_at vs started)
    // ------------------------------------------------------------------
    currentStep = 'scenario_6_time_windows';
    await apiJson(teacherToken, 'PATCH', `/api/v1/defenses/sessions/${draftSession.id}`, {
      status: 'open',
    });
    const cancelBeforeRes = await apiJson(
      student2Token,
      'DELETE',
      `/api/v1/defenses/bookings/${transferredTicket.id}`,
    );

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

    const s6Ok =
      cancelBeforeRes.status === 204 &&
      lateBook.ok &&
      lateCancel.status === 409 &&
      lateCancel.data?.error?.code === 'SESSION_NOT_OPEN';

    addFinding(
      '6_TIME_WINDOWS_CANCEL',
      s6Ok ? 'PASS' : 'FAIL',
      s6Ok
        ? 'Самоскасування до starts_at дозволене (204); після starts_at заблоковане (409 SESSION_NOT_OPEN).'
        : 'Збій у часових правилах скасування.',
      {
        cancelBeforeStatus: cancelBeforeRes.status,
        lateBookStatus: lateBook.status,
        lateCancelStatus: lateCancel.status,
        lateCancelCode: lateCancel.data?.error?.code,
      },
    );

    // ------------------------------------------------------------------
    // SCENARIO 7: Grading Token Status, Moodle 424 & SSRF Proxy Guard
    // ------------------------------------------------------------------
    currentStep = 'scenario_7_grading_moodle_ssrf';
    const tokenStatusTeacher = await apiJson(teacherToken, 'GET', '/api/v1/grading/token/status');
    const tokenStatusStudent = await apiJson(student1Token, 'GET', '/api/v1/grading/token/status');
    const tokenStatusCache = (tokenStatusTeacher.headers['cache-control'] || '').toLowerCase();

    const hasSavedMoodleToken = Boolean(tokenStatusTeacher.data?.configured);
    let coursesWithoutTokenOk = true;
    let coursesWithoutTokenStatus = null;
    if (!hasSavedMoodleToken) {
      const coursesNoTokRes = await apiJson(
        teacherToken,
        'GET',
        '/api/v1/grading/moodle/courses',
      );
      coursesWithoutTokenStatus = coursesNoTokRes.status;
      coursesWithoutTokenOk =
        coursesNoTokRes.status === 424 &&
        coursesNoTokRes.data?.error?.code === 'MOODLE_TOKEN_REQUIRED';
    }

    // Unlinked AUDIT stream rejects moodle-push cleanly with 400
    const pushUnlinkedRes = await apiJson(
      teacherToken,
      'POST',
      `/api/v1/defenses/sessions/${openSession.id}/moodle-push`,
      { booking_ids: [t1.id] },
    );
    const pushUnlinkedOk = auditStream.moodle_course_id
      ? true
      : pushUnlinkedRes.status === 400;

    const ssrfRes = await apiJson(
      teacherToken,
      'GET',
      `/api/v1/defenses/moodle-file?url=${encodeURIComponent('https://evil.example/webservice/pluginfile.php/1/a.py')}`,
      undefined,
      { 'X-Moodle-Token': 'dummy_tok_12345678' },
    );

    const s7Ok =
      tokenStatusTeacher.status === 200 &&
      tokenStatusCache.includes('no-store') &&
      tokenStatusStudent.status === 403 &&
      coursesWithoutTokenOk &&
      pushUnlinkedOk &&
      ssrfRes.status === 400;

    addFinding(
      '7_GRADING_MOODLE_AND_SSRF_GUARDS',
      s7Ok ? 'PASS' : 'FAIL',
      s7Ok
        ? 'grading/token/status (no-store; student 403), Moodle 424, unlinked push 400 та SSRF-блок (400) пройшли.'
        : 'Збій у grading/token/status, moodle-push або SSRF-фільтрі moodle-file.',
      {
        tokenStatusTeacher: tokenStatusTeacher.status,
        tokenStatusCache,
        tokenStatusStudent: tokenStatusStudent.status,
        hasSavedMoodleToken,
        coursesWithoutTokenStatus,
        pushUnlinkedStatus: pushUnlinkedRes.status,
        ssrfStatus: ssrfRes.status,
      },
    );

    // ------------------------------------------------------------------
    // SCENARIO 8: Onboarding data-tour DOM Integrity Summary
    // ------------------------------------------------------------------
    currentStep = 'scenario_8_data_tour_integrity';
    const expectedAnchors = [
      'home.courses',
      'home.rail',
      'home.search',
      'admin.tabs',
      'admin.import',
      'admin.streams',
      'defenses.student.tickets',
      'defenses.student.sessions',
      'defenses.teacher.queue',
      'defenses.teacher.create-btn',
    ];
    const missingAnchors = expectedAnchors.filter((a) => !tourChecks[a]);
    const s8Ok = missingAnchors.length === 0;
    addFinding(
      '8_DATA_TOUR_DOM_INTEGRITY',
      s8Ok ? 'PASS' : 'FAIL',
      s8Ok
        ? `Усі ${expectedAnchors.length}/${expectedAnchors.length} ключових data-tour якорів видимі в DOM.`
        : `Відсутні data-tour якорі: ${missingAnchors.join(', ')}.`,
      { expectedAnchors, missingAnchors, tourChecks },
    );
  } catch (err) {
    addFinding(currentStep, 'FAIL', err instanceof Error ? err.message : String(err));
  } finally {
    // Cleanup strictly inside AUDIT so the database stays clean
    currentStep = 'cleanup';
    if (superadminToken && createdWhitelistEmail) {
      try {
        const r = await apiJson(
          superadminToken,
          'DELETE',
          `/api/v1/allowed-emails?email=${encodeURIComponent(createdWhitelistEmail)}`,
        );
        report.cleanup.push({ kind: 'whitelist', email: createdWhitelistEmail, status: r.status });
      } catch {
        report.cleanup.push({ kind: 'whitelist', email: createdWhitelistEmail, status: 'error' });
      }
    }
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
        const deleterToken = superadminToken || teacherToken;
        const delAssign = await apiJson(
          deleterToken,
          'DELETE',
          `/api/v1/streams/assignments/${createdAssignmentId}`,
        );
        if (delAssign.status === 403 || delAssign.status === 409) {
          const hideAssign = await apiJson(
            teacherToken,
            'PATCH',
            `/api/v1/streams/assignments/${createdAssignmentId}`,
            { is_active: false },
          );
          report.cleanup.push({
            kind: 'assignment',
            id: createdAssignmentId,
            status: `hidden_${hideAssign.status}`,
          });
        } else {
          report.cleanup.push({
            kind: 'assignment',
            id: createdAssignmentId,
            status: delAssign.status,
          });
        }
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

    await ctxGuest.close();
    await ctxTeacher.close();
    await ctxStudent1.close();
    await ctxStudent2.close();
    if (ctxSuperadmin) await ctxSuperadmin.close();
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

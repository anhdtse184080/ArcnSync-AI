import { test, expect, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { apiGet, injectSession, loginApi, type LoginResult } from '../support/api.js';
import { env, timestampName } from '../support/env.js';
import { MAIL_ACTION_TIMEOUT } from '../support/mail.js';
import { ProjectPage } from '../pages/project.page.js';

type SurveyStatus = 'REQUESTED' | 'SCHEDULED' | 'SUBMITTED' | 'REJECTED' | 'CONFIRMED' | 'CANCELLED';
interface SurveySnapshot {
  id: string;
  status: SurveyStatus;
  proposedSlots: Array<{ startAt: string; endAt: string }>;
  floors: Array<{ id: string; level: number; photos: Array<{ id: string }> }>;
}
interface SurveyList { items: SurveySnapshot[] }

const INACTIVE_EMAIL = `${env.homeownerAliasPrefix}+inactivefixed@gmail.com`;
const OWNER2_EMAIL = `${env.homeownerAliasPrefix}+owner2fixed@gmail.com`;
const BUILDING = `E2E-${Date.now()}-Home`;
const REJECTION = `E2E-${Date.now()}-please-adjust-measurement`;
const PHOTO_PATH = path.resolve('e2e/test-data/survey-photo.png');

async function requestApi(method: string, endpoint: string, token: string, body?: unknown): Promise<Response> {
  return fetch(new URL(endpoint, env.apiURL), {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(MAIL_ACTION_TIMEOUT),
  });
}

async function expectApiOk<T>(method: string, endpoint: string, token: string, body?: unknown): Promise<T> {
  const response = await requestApi(method, endpoint, token, body);
  if (!response.ok) {
    let code = 'UNKNOWN';
    try { code = (await response.json() as { code?: string }).code ?? code; } catch { /* keep status only */ }
    throw new Error(`${method} ${endpoint} returned HTTP ${response.status} (${code})`);
  }
  return response.json() as Promise<T>;
}

function futureSlot(): { startAt: string; endAt: string } {
  const start = new Date(Date.now() + 5 * 86_400_000);
  start.setUTCHours(3, 0, 0, 0); // 10:00 Vietnam time
  return { startAt: start.toISOString(), endAt: new Date(start.getTime() + 60 * 60_000).toISOString() };
}

async function listSurveys(projectId: string, token: string): Promise<SurveySnapshot[]> {
  const response = await expectApiOk<SurveyList>('GET', `/projects/${projectId}/site-surveys`, token);
  return response.items;
}

async function currentSurvey(projectId: string, token: string): Promise<SurveySnapshot | undefined> {
  return (await listSurveys(projectId, token)).find((survey) => survey.status !== 'CANCELLED');
}

async function bookViaApi(projectId: string, token: string): Promise<SurveySnapshot> {
  return expectApiOk('POST', `/projects/${projectId}/site-surveys`, token, {
    proposedSlots: [futureSlot()], propertyType: 'APARTMENT', buildingName: BUILDING,
    address: 'E2E test address, Ho Chi Minh City', tower: 'E2E-Tower', unitNo: 'E2E-1205', floorNo: 12,
    note: 'Created through API as this test’s starting state.',
  });
}

async function makeSurveyScheduled(survey: SurveySnapshot, designerToken: string): Promise<SurveySnapshot> {
  if (survey.status === 'REQUESTED') {
    return expectApiOk('PUT', `/site-surveys/${survey.id}/schedule`, designerToken, { slotIndex: 0 });
  }
  if (survey.status === 'SCHEDULED' || survey.status === 'REJECTED' || survey.status === 'SUBMITTED') return survey;
  throw new Error(`Cannot set survey to SCHEDULED from ${survey.status}`);
}

async function recordMeasurement(surveyId: string, designerToken: string, area = 82.5): Promise<SurveySnapshot> {
  return expectApiOk('PUT', `/site-surveys/${surveyId}/measurement`, designerToken, {
    propertyType: 'APARTMENT', buildingName: BUILDING,
    address: 'E2E measured address, Ho Chi Minh City', tower: 'E2E-Tower', unitNo: 'E2E-1205', floorNo: 12,
    floors: [{ level: 12, name: 'E2E living floor', floorHeightMm: 3000, measuredArea: area, rooms: [] }],
  });
}

async function getSurvey(surveyId: string, token: string): Promise<SurveySnapshot> {
  return expectApiOk('GET', `/site-surveys/${surveyId}`, token);
}

async function uploadPhoto(floorId: string, designerToken: string): Promise<void> {
  const form = new FormData();
  const bytes = new Uint8Array(await fs.readFile(PHOTO_PATH));
  form.append('files', new Blob([bytes], { type: 'image/png' }), 'survey-photo.png');
  const response = await fetch(new URL(`/site-survey-floors/${floorId}/photos`, env.apiURL), {
    method: 'POST', headers: { Authorization: `Bearer ${designerToken}` }, body: form,
    signal: AbortSignal.timeout(MAIL_ACTION_TIMEOUT),
  });
  if (!response.ok) {
    let code = 'UNKNOWN';
    try { code = (await response.json() as { code?: string }).code ?? code; } catch { /* keep status only */ }
    throw new Error(`POST /site-survey-floors/:id/photos returned HTTP ${response.status} (${code})`);
  }
}

async function ensurePhoto(survey: SurveySnapshot, designerToken: string): Promise<SurveySnapshot> {
  const refreshed = await getSurvey(survey.id, designerToken);
  const floor = refreshed.floors.find((item) => item.level === 12);
  if (!floor) throw new Error('Survey setup did not create the expected floor.');
  if (!floor.photos.length) await uploadPhoto(floor.id, designerToken);
  return getSurvey(survey.id, designerToken);
}

async function ensureAssigned(projectId: string, staffToken: string, designerId: string): Promise<void> {
  const project = await expectApiOk<{ designer?: { id: string } | null }>('GET', `/projects/${projectId}`, staffToken);
  if (project.designer?.id === designerId) return;
  await expectApiOk('PUT', `/projects/${projectId}/designer`, staffToken, { designerId });
}

async function ensureRequested(projectId: string, staffToken: string, homeownerToken: string, designerId: string): Promise<SurveySnapshot> {
  await ensureAssigned(projectId, staffToken, designerId);
  let survey = await currentSurvey(projectId, homeownerToken);
  if (!survey || survey.status === 'CANCELLED') return bookViaApi(projectId, homeownerToken);
  if (survey.status === 'REQUESTED') return survey;
  if (survey.status === 'SCHEDULED') {
    const updated = await requestApi('PATCH', `/site-surveys/${survey.id}`, homeownerToken, {
      proposedSlots: [futureSlot()], buildingName: BUILDING, address: 'E2E test address, Ho Chi Minh City',
      tower: 'E2E-Tower', unitNo: 'E2E-1205', floorNo: 12,
    });
    if (!updated.ok) throw new Error(`PATCH survey booking returned HTTP ${updated.status}`);
    survey = await updated.json() as SurveySnapshot;
    return survey;
  }
  throw new Error(`Cannot prepare REQUESTED survey from current status ${survey.status}`);
}

async function ensureSubmitted(projectId: string, staffToken: string, homeownerToken: string, designerToken: string, designerId: string): Promise<SurveySnapshot> {
  await ensureAssigned(projectId, staffToken, designerId);
  let survey = await currentSurvey(projectId, homeownerToken);
  if (!survey || survey.status === 'CANCELLED') survey = await bookViaApi(projectId, homeownerToken);
  if (survey.status === 'REQUESTED') survey = await makeSurveyScheduled(survey, designerToken);
  if (survey.status === 'SCHEDULED' || survey.status === 'REJECTED') {
    survey = await recordMeasurement(survey.id, designerToken);
    survey = await ensurePhoto(survey, designerToken);
    survey = await expectApiOk('POST', `/site-surveys/${survey.id}/submission`, designerToken);
  }
  if (survey!.status !== 'SUBMITTED') throw new Error(`Could not prepare SUBMITTED survey; current status=${survey!.status}`);
  return survey!;
}

test.describe('Project + site survey @phase2', () => {
  test.describe.configure({ mode: 'serial', retries: 0 });

  let staff: LoginResult;
  let homeowner: LoginResult;
  let designer: LoginResult;
  let owner2: LoginResult;
  let staffContext: BrowserContext;
  let homeownerContext: BrowserContext;
  let designerContext: BrowserContext;
  let owner2Context: BrowserContext;
  let staffPage: Page;
  let homeownerPage: Page;
  let designerPage: Page;
  let owner2Page: Page;
  let projectTitle = '';
  let projectId = '';
  let surveyId = '';
  let testStartedAt = 0;

  test.beforeEach(async ({}, testInfo: TestInfo) => {
    testStartedAt = Date.now();
    // The API set-up below chains several mail-sending calls; give hook + test room beyond the 60 s default.
    testInfo.setTimeout(180_000);
    console.log(`[phase2 test start ${new Date(testStartedAt).toISOString()}] ${testInfo.title}`);
    if (!projectId) throw new Error('Shared project was not initialized in beforeAll.');

    if (testInfo.title.includes('homeowner books a site survey')) {
      await ensureAssigned(projectId, staff.accessToken, designer.user.id);
      const survey = await currentSurvey(projectId, homeowner.accessToken);
      if (survey && (survey.status === 'REQUESTED' || survey.status === 'SCHEDULED')) {
        const cancelled = await requestApi('POST', `/site-surveys/${survey.id}/cancellation`, homeowner.accessToken, { reason: 'E2E reset for booking test.' });
        if (!cancelled.ok) throw new Error(`Cancel old survey returned HTTP ${cancelled.status}`);
      } else if (survey) {
        throw new Error(`Cannot prepare booking test after survey reached ${survey.status}.`);
      }
    } else if (testInfo.title.includes('lead schedules, measures')) {
      await ensureRequested(projectId, staff.accessToken, homeowner.accessToken, designer.user.id);
    } else if (testInfo.title.includes('homeowner rejects') || testInfo.title.includes('homeowner confirms')) {
      const submitted = await ensureSubmitted(projectId, staff.accessToken, homeowner.accessToken, designer.accessToken, designer.user.id);
      surveyId = submitted.id;
    }
  });

  test.afterEach(async ({}, testInfo: TestInfo) => {
    const elapsed = Date.now() - testStartedAt;
    console.log(`[phase2 test end ${new Date().toISOString()}] ${testInfo.title} status=${testInfo.status ?? 'unknown'} duration=${(elapsed / 1000).toFixed(1)}s`);
  });

  test.beforeAll(async ({ browser }: { browser: Browser }) => {
    test.setTimeout(180_000);
    // One login per role in this spec; the owner2 session is passed by global setup.
    staff = await loginApi('staff');
    homeowner = await loginApi('homeowner');
    designer = await loginApi('designer');
    const owner2Session = process.env.E2E_OWNER2_SESSION;
    if (!owner2Session || process.env.E2E_OWNER2_EMAIL !== OWNER2_EMAIL) {
      throw new Error('Fixed owner2 runtime session is missing; global setup did not prepare owner2fixed.');
    }
    // Global setup only proves owner2 is active; its access token can expire before this spec runs
    // in a long suite, so log in again here for a fresh session.
    owner2 = await loginApi('homeowner', { email: OWNER2_EMAIL, password: env.homeownerPassword });
    staffContext = await browser.newContext();
    homeownerContext = await browser.newContext();
    designerContext = await browser.newContext();
    owner2Context = await browser.newContext();
    await Promise.all([
      injectSession(staffContext, staff), injectSession(homeownerContext, homeowner),
      injectSession(designerContext, designer), injectSession(owner2Context, owner2),
    ]);
    [staffPage, homeownerPage, designerPage, owner2Page] = await Promise.all([
      staffContext.newPage(), homeownerContext.newPage(), designerContext.newPage(), owner2Context.newPage(),
    ]);
    for (const page of [staffPage, homeownerPage, designerPage, owner2Page]) page.setDefaultNavigationTimeout(30_000);

    // Build the single shared project through the real Staff UI. Checks here make rerunning only a failed test safe.
    projectTitle = timestampName();
    await new ProjectPage(staffPage).open('/staff/projects/new');
    const inactiveRegistration = await fetch(new URL('/auth/register', env.apiURL), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'E2E-Inactive-Fixed', phone: `092${String(Date.now() % 10_000_000).padStart(7, '0')}`, email: INACTIVE_EMAIL, password: env.homeownerPassword }),
      signal: AbortSignal.timeout(MAIL_ACTION_TIMEOUT),
    });
    if (inactiveRegistration.status !== 201 && inactiveRegistration.status !== 409) {
      throw new Error(`Register inactivefixed returned HTTP ${inactiveRegistration.status}`);
    }
    const ui = new ProjectPage(staffPage);
    await ui.findCustomer(INACTIVE_EMAIL);
    await expect(staffPage.getByText('Customer account is not active.', { exact: true })).toBeVisible();
    const inactiveCreate = await requestApi('POST', '/projects', staff.accessToken, {
      customerEmail: INACTIVE_EMAIL, title: `${projectTitle}-inactive`, budgetMin: '100000000', budgetMax: '200000000',
    });
    expect(inactiveCreate.status).toBe(422);
    expect((await inactiveCreate.json() as { code?: string }).code).toBe('USER_NOT_ACTIVE');

    await ui.findCustomer(`e2e-unregistered-${Date.now()}@example.invalid`);
    await expect(staffPage.getByText('Customer email is not registered in the system.')).toBeVisible();
    await ui.findCustomer(env.homeownerEmail);
    await expect(staffPage.getByText(homeowner.user.fullName, { exact: true }).first()).toBeVisible();
    await staffPage.getByRole('button', { name: 'Continue' }).first().click();
    await ui.createProject();
    await expect(staffPage.getByText('Required').first()).toBeVisible();
    await ui.fillProject(projectTitle, '300000000', '200000000');
    await expect(staffPage.getByText(/minimum budget cannot exceed maximum budget/i).first()).toBeVisible();
    await expect(staffPage.getByRole('button', { name: 'Create project' })).toBeDisabled();
    await ui.fillProject(projectTitle);
    const createResponse = staffPage.waitForResponse((response) => response.url().endsWith('/projects') && response.request().method() === 'POST');
    await ui.createProject();
    const created = await createResponse;
    expect(created.status()).toBe(201);
    const project = await created.json() as { id: string };
    projectId = project.id;
    await staffPage.waitForURL(/\/staff\/projects\/[^/]+$/);
    await expect(staffPage.getByText(projectTitle, { exact: true })).toBeVisible();
    await expect(staffPage.getByText(/draft/i).first()).toBeVisible();
  });

  test.afterAll(async () => {
    await Promise.all([staffContext, homeownerContext, designerContext, owner2Context].filter(Boolean).map((context) => context.close()));
  });

  test('staff creates one DRAFT project and rejects invalid customers @api-only', async () => {
    const project = await apiGet(`/projects/${projectId}`, staff.accessToken);
    expect(project.status).toBe(200);
    const result = await project.json() as { status?: string; title?: string };
    expect(result.status).toBe('DRAFT');
    expect(result.title).toBe(projectTitle);
    const unknown = await requestApi('POST', '/projects', staff.accessToken, {
      customerEmail: `e2e-unregistered-${Date.now()}@example.invalid`, title: `${projectTitle}-unknown`, budgetMin: '100000000', budgetMax: '200000000',
    });
    expect(unknown.status).toBe(404);
    expect((await unknown.json() as { code?: string }).code).toBe('USER_NOT_FOUND');
  });

  test('staff edits project and assigns designer; owner2 cannot view it', async () => {
    await staffPage.getByRole('button', { name: 'Edit project' }).click();
    await staffPage.getByLabel('Project name').fill(`${projectTitle}-updated`);
    await staffPage.getByRole('button', { name: 'Save', exact: true }).click();
    projectTitle = `${projectTitle}-updated`;
    await expect(staffPage.getByText(projectTitle, { exact: true }).first()).toBeVisible();
    await staffPage.getByLabel('Lead', { exact: true }).selectOption(designer.user.id);
    await staffPage.getByRole('button', { name: 'Save team' }).click();
    await expect(staffPage.getByText(designer.user.fullName, { exact: false }).first()).toBeVisible();

    await new ProjectPage(designerPage).open('/designer/projects');
    await expect(designerPage.getByText(projectTitle, { exact: true })).toBeVisible();
    await new ProjectPage(homeownerPage).open('/homeowner/projects');
    await expect(homeownerPage.getByRole('link', { name: projectTitle })).toBeVisible();
    const owner2Response = await apiGet(`/projects/${projectId}`, owner2.accessToken);
    console.log(`[project ownership] owner2 GET project status=${owner2Response.status}`);
    expect([403, 404]).toContain(owner2Response.status);
    await new ProjectPage(owner2Page).open('/homeowner/projects');
    await expect(owner2Page.getByText(projectTitle, { exact: true })).toHaveCount(0);
  });

  test('homeowner books a site survey through the UI', async () => {
    const ui = new ProjectPage(homeownerPage);
    await ui.open('/homeowner/projects');
    await ui.openProject(projectTitle);
    const card = await ui.surveyCard();
    await card.getByRole('button', { name: 'Book site survey' }).click();
    await homeownerPage.getByLabel('Building / project name').fill(BUILDING);
    await homeownerPage.getByLabel('Address').fill('E2E test address, Ho Chi Minh City');
    await homeownerPage.getByLabel('Tower / block').fill('E2E-Tower');
    await homeownerPage.getByLabel('Unit number').fill('E2E-1205');
    await homeownerPage.getByLabel('Floor number').fill('12');
    const slot = futureSlot();
    const localDate = new Date(new Date(slot.startAt).getTime() + 7 * 60 * 60_000).toISOString().slice(0, 10);
    await homeownerPage.getByLabel('Date').fill(localDate);
    await homeownerPage.getByLabel('From').fill('10:00');
    await homeownerPage.getByLabel('To', { exact: true }).fill('11:00');
    const booked = homeownerPage.waitForResponse((response) => response.url().includes(`/projects/${projectId}/site-surveys`) && response.request().method() === 'POST');
    await homeownerPage.getByRole('button', { name: 'Book survey' }).click();
    const response = await booked;
    expect(response.status()).toBe(201);
    const survey = await response.json() as { id: string; status: SurveyStatus };
    surveyId = survey.id;
    expect(survey.status).toBe('REQUESTED');
    await expect(homeownerPage.getByText(BUILDING)).toBeVisible();
  });

  test('lead schedules, measures, uploads a real photo and submits through the UI', async () => {
    // Scheduling and submitting each e-mail the homeowner from inside the request (8-10 s locally).
    test.setTimeout(120_000);
    const ui = new ProjectPage(designerPage);
    await ui.open(`/designer/projects/${projectId}`);
    const card = await ui.surveyCard();
    const surveys = await listSurveys(projectId, designer.accessToken);
    surveyId = surveys[0].id;
    await card.getByRole('button', { name: 'Confirm a time' }).click();
    await designerPage.getByRole('button', { name: 'Confirm time', exact: true }).click();
    await expect(card.getByRole('button', { name: 'Record results' })).toBeVisible({ timeout: MAIL_ACTION_TIMEOUT });
    await card.getByRole('button', { name: 'Record results' }).click();
    await designerPage.getByLabel('Building / project name').fill(BUILDING);
    await designerPage.getByLabel('Address').fill('E2E measured address, Ho Chi Minh City');
    await designerPage.getByLabel('Unit number').fill('E2E-1205');
    await designerPage.getByLabel('Level').fill('12');
    await designerPage.getByLabel('Floor name').fill('E2E living floor');
    await designerPage.getByLabel('Height (mm)').fill('3000');
    await designerPage.getByLabel('Measured area (m²)').fill('82.5');
    await designerPage.getByRole('button', { name: 'Save results' }).click();
    // The card now also lists the floor in a "Before you can submit" hint, so target the floor heading.
    await expect(card.getByRole('heading', { name: 'E2E living floor' })).toBeVisible({ timeout: MAIL_ACTION_TIMEOUT });
    await card.getByRole('button', { name: /Add photos/ }).click();
    await designerPage.locator('input[type="file"]').setInputFiles(PHOTO_PATH);
    await expect(card.getByText('· 1 photo', { exact: true })).toBeVisible({ timeout: 20_000 });
    const submitted = designerPage.waitForResponse((response) => response.url().endsWith(`/site-surveys/${surveyId}/submission`) && response.request().method() === 'POST');
    await card.getByRole('button', { name: 'Submit to homeowner' }).click();
    expect((await submitted).status()).toBe(200);
    await expect(card.getByText('Waiting for the homeowner to confirm the result.', { exact: true }).first()).toBeVisible({ timeout: MAIL_ACTION_TIMEOUT });
  });

  test('homeowner rejects a submitted survey and sees the reason', async () => {
    await homeownerPage.goto(`/homeowner/projects/${projectId}`);
    const card = await new ProjectPage(homeownerPage).surveyCard();
    await card.getByRole('button', { name: 'Ask for changes' }).click();
    await homeownerPage.getByLabel('Reason').fill(REJECTION);
    const rejected = homeownerPage.waitForResponse((response) => response.url().endsWith(`/site-surveys/${surveyId}/rejection`) && response.request().method() === 'POST');
    await homeownerPage.getByRole('button', { name: 'Send back' }).click();
    expect((await rejected).status()).toBe(200);
    await expect(card.getByText(REJECTION)).toBeVisible({ timeout: MAIL_ACTION_TIMEOUT });
  });

  test('homeowner confirms a submitted survey and sees the created apartment and floor @known-bug', async () => {
    test.fail(true, 'BE returns HTTP 500 because bedroom_count is null when confirmation creates apartments');
    await homeownerPage.goto(`/homeowner/projects/${projectId}`);
    const card = await new ProjectPage(homeownerPage).surveyCard();
    await card.getByRole('button', { name: 'Confirm result' }).click();
    const confirmed = homeownerPage.waitForResponse((response) => response.url().endsWith(`/site-surveys/${surveyId}/confirmation`) && response.request().method() === 'POST');
    await homeownerPage.getByRole('button', { name: 'Confirm result' }).last().click();
    const confirmation = await confirmed;
    if (confirmation.status() !== 200) {
      let code = 'UNKNOWN';
      try { code = (await confirmation.json() as { code?: string }).code ?? code; } catch { /* do not log response data */ }
      console.log(`[known-bug] POST /site-surveys/:id/confirmation HTTP ${confirmation.status()} (${code})`);
    }
    expect(confirmation.status()).toBe(200);
    await expect(homeownerPage.getByText(BUILDING)).toBeVisible({ timeout: MAIL_ACTION_TIMEOUT });
    await expect(homeownerPage.getByText('E2E living floor').first()).toBeVisible();
    const project = await apiGet(`/projects/${projectId}`, homeowner.accessToken);
    expect(project.status).toBe(200);
    const details = await project.json() as { apartment?: { id: string; floors?: Array<{ name: string }> } | null };
    expect(details.apartment?.id).toBeTruthy();
    expect(details.apartment?.floors?.some((floor) => floor.name === 'E2E living floor')).toBe(true);
  });
});

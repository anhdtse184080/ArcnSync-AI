import { chromium, type FullConfig } from '@playwright/test';
import { env, credentials, type TestRole } from './env.js';
import { checkImapConnection, waitForOtp } from './mail.js';
import { paceAuthLogin } from './auth-pacing.js';

const REQUEST_TIMEOUT_MS = 15_000;
const OTP_TIMEOUT_MS = 60_000;
const SETUP_TIMEOUT_MS = 120_000;
let currentStep = 'initializing';

function log(message: string): void {
  console.log(`[global-setup ${new Date().toISOString()}] ${message}`);
}

async function request(path: string, body?: unknown): Promise<Response> {
  return fetch(new URL(path, env.apiURL), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

async function responseInfo(response: Response): Promise<{ code: string; message: string }> {
  try {
    const payload = await response.clone().json() as { code?: unknown; message?: unknown };
    return {
      code: typeof payload.code === 'string' ? payload.code : 'UNKNOWN',
      message: typeof payload.message === 'string' ? payload.message : 'No message returned',
    };
  } catch {
    return { code: 'UNKNOWN', message: 'Response body was not JSON' };
  }
}

async function assertReachable(url: string, label: string): Promise<void> {
  currentStep = `checking ${label}`;
  log(`${label}: checking ${url}`);
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (label === 'FE' && !response.ok) throw new Error(`FE health check failed: HTTP ${response.status}`);
    log(`${label}: reachable (HTTP ${response.status})`);
  } catch (error) {
    throw new Error(`${label} health check failed at ${url}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function warmFrontendRoutes(): Promise<void> {
  currentStep = 'warming FE routes';
  const routes = [
    '/login', '/signup', '/staff/projects', '/designer/projects',
    '/homeowner/projects', '/admin-dashboard', '/supplier-dashboard',
    '/homeowner/payments', '/payments/history', '/reviews', '/messages',
    '/settings', '/forgot-password', '/reset-password', '/verify-otp',
  ];
  log(`FE warm-up: opening ${routes.length} primary routes`);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultNavigationTimeout(30_000);
    for (const route of routes) {
      currentStep = `warming FE route ${route}`;
      const response = await page.goto(new URL(route, env.baseURL).toString(), { waitUntil: 'load', timeout: 30_000 });
      await page.locator('body').waitFor({ state: 'visible', timeout: 30_000 });
      log(`FE warm-up: ${route} loaded (HTTP ${response?.status() ?? 'unknown'})`);
    }
  } finally {
    await browser.close();
  }
}

async function login(email: string, password: string): Promise<Response> {
  await paceAuthLogin();
  return request('/auth/login', { email, password });
}

async function activateHomeownerIfMissing(): Promise<void> {
  currentStep = 'homeowner login';
  log('Homeowner: login check');
  const check = await login(env.homeownerEmail, env.homeownerPassword);
  if (check.ok) {
    process.env.E2E_HOMEOWNER_EMAIL = env.homeownerEmail;
    process.env.E2E_HOMEOWNER_SESSION = JSON.stringify(await check.json());
    log('Homeowner: login succeeded');
    return;
  }
  const loginInfo = await responseInfo(check);
  log(`Homeowner: login returned HTTP ${check.status} (${loginInfo.code}: ${loginInfo.message})`);
  if (check.status !== 401) throw new Error(`Homeowner login check failed: HTTP ${check.status}; ${loginInfo.code}: ${loginInfo.message}`);

  currentStep = 'homeowner register';
  log('Homeowner: attempting registration');
  const registration = await request('/auth/register', {
    fullName: 'E2E-Homeowner-Setup',
    phone: `090${String(Date.now() % 10_000_000).padStart(7, '0')}`,
    email: env.homeownerEmail,
    password: env.homeownerPassword,
  });
  let sentAt = new Date();
  if (registration.status === 409) {
    const info = await responseInfo(registration);
    log(`Homeowner: register returned HTTP 409 (${info.code}: ${info.message}); requesting resend OTP`);
    currentStep = 'homeowner resend OTP';
    sentAt = new Date();
    const resend = await request('/auth/resend-otp', { email: env.homeownerEmail });
    if (!resend.ok) {
      const resendInfo = await responseInfo(resend);
      throw new Error(`Homeowner resend OTP failed: HTTP ${resend.status}; ${resendInfo.code}: ${resendInfo.message}; original login was HTTP 401 (${loginInfo.code}: ${loginInfo.message})`);
    }
    log(`Homeowner: resend OTP accepted (HTTP ${resend.status})`);
  } else if (registration.ok) {
    log(`Homeowner: registration succeeded (HTTP ${registration.status})`);
  } else {
    const info = await responseInfo(registration);
    throw new Error(`Homeowner registration failed: HTTP ${registration.status}; ${info.code}: ${info.message}`);
  }

  currentStep = 'homeowner OTP polling';
  log('Homeowner: waiting for OTP');
  const otp = await waitForOtp(env.homeownerEmail, sentAt, OTP_TIMEOUT_MS);
  currentStep = 'homeowner verify';
  log('Homeowner: verifying OTP');
  const verify = await request('/auth/verify-email', { email: env.homeownerEmail, otp });
  if (!verify.ok) {
    const info = await responseInfo(verify);
    throw new Error(`Homeowner verify failed: HTTP ${verify.status}; ${info.code}: ${info.message}`);
  }
  log(`Homeowner: verify succeeded (HTTP ${verify.status})`);

  currentStep = 'homeowner login after verify';
  log('Homeowner: login after verification');
  const activated = await login(env.homeownerEmail, env.homeownerPassword);
  if (!activated.ok) {
    const info = await responseInfo(activated);
    const reason = info.code === 'EMAIL_NOT_VERIFIED' ? 'account remains unverified' : 'configured password may be incorrect or account cannot log in';
    throw new Error(`Homeowner login after verification failed: HTTP ${activated.status}; ${info.code}: ${info.message}; ${reason}`);
  }
  process.env.E2E_HOMEOWNER_EMAIL = env.homeownerEmail;
  process.env.E2E_HOMEOWNER_SESSION = JSON.stringify(await activated.json());
  log('Homeowner: login after verification succeeded');
}

async function prepareSecondHomeowner(): Promise<void> {
  currentStep = 'second homeowner registration';
  const email = `${env.homeownerAliasPrefix}+owner2fixed@gmail.com`;
  log('Second homeowner: ensuring fixed owner2 alias is active');
  const sentAt = new Date();
  const registration = await request('/auth/register', {
    fullName: 'E2E-Owner2-Fixed',
    phone: `091${String(Date.now() % 10_000_000).padStart(7, '0')}`,
    email,
    password: env.homeownerPassword,
  });
  let verifiedStatus = 200;
  if (registration.status === 201) {
    log(`Second homeowner: registration accepted (HTTP ${registration.status}); waiting for OTP`);
    const otp = await waitForOtp(email, sentAt, OTP_TIMEOUT_MS);
    currentStep = 'second homeowner verification';
    const verification = await request('/auth/verify-email', { email, otp });
    if (!verification.ok) {
      const info = await responseInfo(verification);
      throw new Error(`Second homeowner verification failed: HTTP ${verification.status}; ${info.code}: ${info.message}`);
    }
  } else {
    const registrationInfo = await responseInfo(registration);
    if (registration.status !== 409 || !['EMAIL_ALREADY_EXISTS', 'EMAIL_NOT_VERIFIED'].includes(registrationInfo.code)) {
      throw new Error(`Second homeowner registration failed: HTTP ${registration.status}; ${registrationInfo.code}: ${registrationInfo.message}`);
    }
    if (registrationInfo.code === 'EMAIL_ALREADY_EXISTS') {
      log('Second homeowner: fixed alias already exists; checking login');
      const existingLogin = await login(email, env.homeownerPassword);
      if (existingLogin.ok) {
        process.env.E2E_OWNER2_EMAIL = email;
        process.env.E2E_OWNER2_SESSION = JSON.stringify(await existingLogin.json());
        log('Second homeowner: existing alias login succeeded');
        return;
      }
      const loginInfo = await responseInfo(existingLogin);
      if (![401, 403].includes(existingLogin.status) || loginInfo.code !== 'EMAIL_NOT_VERIFIED') {
        throw new Error(`Second homeowner login failed: HTTP ${existingLogin.status}; ${loginInfo.code}: ${loginInfo.message}`);
      }
    }
    currentStep = 'second homeowner resend OTP';
    const resendSentAt = new Date();
    const resend = await request('/auth/resend-otp', { email });
    if (!resend.ok) {
      const resendInfo = await responseInfo(resend);
      throw new Error(`Second homeowner resend OTP failed: HTTP ${resend.status}; ${resendInfo.code}: ${resendInfo.message}`);
    }
    const otp = await waitForOtp(email, resendSentAt, OTP_TIMEOUT_MS);
    const verification = await request('/auth/verify-email', { email, otp });
    if (!verification.ok) {
      const verificationInfo = await responseInfo(verification);
      throw new Error(`Second homeowner verification failed: HTTP ${verification.status}; ${verificationInfo.code}: ${verificationInfo.message}`);
    }
    verifiedStatus = verification.status;
  }
  log(`Second homeowner: verified (HTTP ${verifiedStatus}); preparing runtime session`);
  currentStep = 'second homeowner login';
  const loginResponse = await login(email, env.homeownerPassword);
  if (!loginResponse.ok) {
    const info = await responseInfo(loginResponse);
    throw new Error(`Second homeowner login failed: HTTP ${loginResponse.status}; ${info.code}: ${info.message}`);
  }
  // Passed to test workers through the runner's inherited environment; never log this token.
  process.env.E2E_OWNER2_EMAIL = email;
  process.env.E2E_OWNER2_SESSION = JSON.stringify(await loginResponse.json());
}

export default async function globalSetup(_config: FullConfig): Promise<void> {
  const setup = async () => {
    await assertReachable(env.baseURL, 'FE');
    await assertReachable(env.apiURL, 'BE');
    await warmFrontendRoutes();
    currentStep = 'IMAP connection check';
    log('IMAP: checking connection');
    await checkImapConnection();
    log('IMAP: connection succeeded');
    const roles: TestRole[] = ['admin', 'staff', 'designer', 'supplier'];
    for (const role of roles) {
      currentStep = `login ${role}`;
      log(`${role}: checking login`);
      const account = credentials(role);
      const response = await login(account.email, account.password);
      if (!response.ok) {
        const info = await responseInfo(response);
        throw new Error(`Seed account login failed for ${role}: HTTP ${response.status}; ${info.code}: ${info.message}`);
      }
      log(`${role}: login succeeded (HTTP ${response.status})`);
    }
    await activateHomeownerIfMissing();
    await prepareSecondHomeowner();
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      setup(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Global setup exceeded ${SETUP_TIMEOUT_MS}ms; stuck at step: ${currentStep}`)), SETUP_TIMEOUT_MS);
      }),
    ]);
    log('Global setup complete');
  } catch (error) {
    log(`Global setup failed at step "${currentStep}": ${error instanceof Error ? error.message : String(error)}`);
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

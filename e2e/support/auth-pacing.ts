import fs from 'node:fs/promises';
import path from 'node:path';

const MIN_LOGIN_GAP_MS = 7_500;
const STATE_FILE = path.resolve(process.cwd(), 'test-results/.auth-login-state.json');

interface AuthPacingState {
  lastAttemptAt?: number;
}

async function readState(): Promise<AuthPacingState> {
  try {
    return JSON.parse(await fs.readFile(STATE_FILE, 'utf8')) as AuthPacingState;
  } catch {
    return {};
  }
}

async function writeState(state: AuthPacingState): Promise<void> {
  await fs.mkdir(path.dirname(STATE_FILE), { recursive: true });
  await fs.writeFile(STATE_FILE, JSON.stringify(state), 'utf8');
}

/** Keep E2E login traffic below the BE auth throttle, including across worker restarts. */
export async function paceAuthLogin(): Promise<void> {
  const state = await readState();
  const earliest = (state.lastAttemptAt ?? 0) + MIN_LOGIN_GAP_MS;
  const waitMs = Math.max(0, earliest - Date.now());
  if (waitMs > 0) {
    console.log(`[e2e auth pacing ${new Date().toISOString()}] waiting ${Math.ceil(waitMs / 1000)}s before next login request`);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  await writeState({ ...state, lastAttemptAt: Date.now() });
}

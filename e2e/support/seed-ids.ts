// IDs of seeded records differ per database. Override them in e2e/.env.e2e for the local DB;
// the fallbacks are the IDs of the DB the suite was first written against.
function fromEnv(name: string, fallback: string): string {
  return process.env[name]?.trim() || fallback;
}

/** DEV-DEMO-V4 project (seed customer, staff and designer, quotation accepted). */
export const DEMO_PROJECT_ID = fromEnv('E2E_DEMO_PROJECT_ID', '09fbcc50-e81a-420e-b633-e27522375458');

/** LAYOUT_2D version of DEV-DEMO-V4. */
export const DEMO_LAYOUT_VERSION_ID = fromEnv('E2E_DEMO_LAYOUT_VERSION_ID', '06453a27-0717-4de7-a877-5b4660d165a4');

/** A project of the seed customer that has no contract yet. */
export const NO_CONTRACT_PROJECT_ID = fromEnv('E2E_NO_CONTRACT_PROJECT_ID', DEMO_PROJECT_ID);

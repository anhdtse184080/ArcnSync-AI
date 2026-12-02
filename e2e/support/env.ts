import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config({ path: path.resolve(process.cwd(), 'e2e/.env.e2e') });

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name} in e2e/.env.e2e`);
  return value;
}

export const env = {
  baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
  apiURL: process.env.E2E_API_URL ?? 'http://localhost:3000',
  imapHost: process.env.IMAP_HOST ?? 'imap.gmail.com',
  imapPort: Number(process.env.IMAP_PORT ?? 993),
  imapUser: required('IMAP_USER'),
  imapPassword: required('IMAP_APP_PASSWORD'),
  homeownerEmail: required('HOMEOWNER_EMAIL'),
  homeownerPassword: required('HOMEOWNER_PASSWORD'),
  homeownerAliasPrefix: required('HOMEOWNER_ALIAS_PREFIX'),
  roles: {
    admin: { email: required('ADMIN_EMAIL'), password: required('ADMIN_PASSWORD') },
    staff: { email: required('STAFF_EMAIL'), password: required('STAFF_PASSWORD') },
    designer: { email: required('DESIGNER_EMAIL'), password: required('DESIGNER_PASSWORD') },
    supplier: { email: required('SUPPLIER_EMAIL'), password: required('SUPPLIER_PASSWORD') },
  },
} as const;

export type TestRole = keyof typeof env.roles | 'homeowner';

export function credentials(role: TestRole) {
  return role === 'homeowner'
    ? { email: env.homeownerEmail, password: env.homeownerPassword }
    : env.roles[role];
}

export function nextAlias(): string {
  return `${env.homeownerAliasPrefix}+e2e${Date.now()}@gmail.com`;
}

export function timestampName(): string {
  return `E2E-${Date.now()}`;
}

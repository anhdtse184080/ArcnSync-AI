export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Phone rules live in src/lib/validation.ts (shared with sign-up, profile and the contact form).
export { PHONE_REGEX } from '@/lib/validation';
export const URL_REGEX = /^https?:\/\/[^\s/$.?#][^\s]*$/i;

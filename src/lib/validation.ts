// No '@/' imports here: unit-tested with node --test (validation.test.ts).
// One place for the phone and password rules every form uses (sign-up, profile, admin users, contact form, invitations).
import { t } from '../i18n/index.ts';

/** Same as backend PHONE_PATTERN: Vietnamese mobile, 0 or +84, then 3/5/7/8/9 and 8 more digits. */
export const PHONE_REGEX = /^(0|\+84)(3|5|7|8|9)\d{8}$/;

/** Same as backend IsNewPassword: at least 8 characters, a letter and a digit. */
export const MIN_PASSWORD_LENGTH = 8;
export const PASSWORD_REGEX = /^(?=.*\p{L})(?=.*\d).+$/u;

export const phoneMessage = () => t('validation.phone');
export const passwordMessage = () => t('validation.password');

export const isValidPhone = (value: string) => PHONE_REGEX.test(value.trim());
export const isValidPassword = (value: string) => value.length >= MIN_PASSWORD_LENGTH && PASSWORD_REGEX.test(value);

/** '' when valid. An empty value is the caller's business (required or optional). */
export const phoneError = (value: string) => (isValidPhone(value) ? '' : phoneMessage());
export const passwordError = (value: string) => (isValidPassword(value) ? '' : passwordMessage());

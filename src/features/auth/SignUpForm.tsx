import React, { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Logo, PasswordInput } from '@/components/common';
import { ApiError, registerUser } from '@/services/authService';

type FieldName =
  | 'fullName'
  | 'phone'
  | 'email'
  | 'password'
  | 'confirmPassword'
  | 'terms';

type FieldErrors = Partial<Record<FieldName, string>>;

const PHONE_REGEX = /^0[0-9]{9}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MIN_PASSWORD_LENGTH = 6;

const FORM_FIELDS: FieldName[] = [
  'fullName',
  'phone',
  'email',
  'password',
];

const FIELD_KEYWORDS: Array<[FieldName, RegExp]> = [
  ['fullName', /full\s*name|name/i],
  ['phone', /phone/i],
  ['email', /email/i],
  ['password', /password/i],
];

// Maps BE validation response (per-field errors or message list) to form fields.
function mapServerErrors(err: ApiError): {
  fields: FieldErrors;
  general: string;
} {
  const fields: FieldErrors = {};

  for (const [key, msg] of Object.entries(err.fieldErrors)) {
    const field = FORM_FIELDS.find(
      (f) => f.toLowerCase() === key.toLowerCase(),
    );

    if (field) fields[field] = msg;
  }

  const unmatched: string[] = [];

  for (const msg of err.messages) {
    const hit = FIELD_KEYWORDS.find(([, re]) => re.test(msg));

    if (hit) {
      if (!fields[hit[0]]) fields[hit[0]] = msg;
    } else {
      unmatched.push(msg);
    }
  }

  const general =
    Object.keys(fields).length > 0
      ? unmatched.join(' ')
      : err.message;

  return { fields, general };
}

interface SignUpFormProps {
  onLoginClick?: () => void;
}

export const SignUpForm: React.FC<SignUpFormProps> = ({
  onLoginClick,
}) => {
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const clearFieldError = (field: FieldName) =>
    setFieldErrors((prev) =>
      prev[field] ? { ...prev, [field]: undefined } : prev,
    );

  const validate = (): FieldErrors => {
    const errors: FieldErrors = {};

    if (!fullName.trim()) {
      errors.fullName = 'Please enter your full name.';
    }

    if (!phone.trim()) {
      errors.phone = 'Please enter your phone number.';
    } else if (!PHONE_REGEX.test(phone.trim())) {
      errors.phone =
        'Enter a 10-digit phone number starting with 0.';
    }

    if (!email.trim()) {
      errors.email = 'Please enter your email address.';
    } else if (!EMAIL_REGEX.test(email.trim())) {
      errors.email =
        'Enter a valid email address (e.g. name@example.com).';
    }

    if (!password) {
      errors.password = 'Please enter a password.';
    } else if (password.length < MIN_PASSWORD_LENGTH) {
      errors.password = `Password must contain at least ${MIN_PASSWORD_LENGTH} characters.`;
    }

    if (!confirmPassword) {
      errors.confirmPassword = 'Please confirm your password.';
    } else if (password !== confirmPassword) {
      errors.confirmPassword = 'Passwords do not match.';
    }

    if (!agreeTerms) {
      errors.terms =
        'Please agree to the Terms of Service and Privacy Policy.';
    }

    return errors;
  };

  const inputClass = (field: FieldName) =>
    `w-full px-4 py-3 text-sm rounded-xl border border-control bg-sand-100 text-ink focus-visible:ring-2 focus-visible:border-brand focus-visible:ring-brand-soft transition placeholder:text-subtext ${
      fieldErrors[field]
        ? 'border-danger focus:ring-danger/20'
        : ''
    }`;

  const renderError = (field: FieldName) =>
    fieldErrors[field] ? (
      <p role="alert" className="mt-1 text-xs font-medium text-red-600">
        {fieldErrors[field]}
      </p>
    ) : null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    setNotice('');
    setError('');
    setSuccess('');

    const errors = validate();
    setFieldErrors(errors);

    if (Object.keys(errors).length > 0) return;

    setLoading(true);

    try {
      const res = await registerUser({
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        password,
      });

      // Fixed English copy: the backend's success message is in Vietnamese.
      const successMessage = 'Account created. Check your email for the verification code.';

      setNotice(successMessage);
      setSuccess(successMessage);

      setTimeout(() => {
        navigate('/verify-otp', {
          state: { email: res.user.email },
        });
      }, 1500);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // Already registered. Point at the field when the backend code says which one (e.g. PHONE_EXISTS).
        const code = err.code.toUpperCase();
        if (code.includes('PHONE')) {
          setFieldErrors({ phone: 'This phone number is already in use.' });
          setError('This phone number is already linked to an account. Log in or use a different number.');
        } else {
          if (!code || code.includes('EMAIL')) setFieldErrors({ email: 'This email is already registered.' });
          setError(
            code.includes('EMAIL')
              ? 'An account with this email already exists. Log in instead, or use a different email.'
              : 'This email or phone number is already registered. Log in instead, or use different details.',
          );
        }
      } else if (err instanceof ApiError && err.status === 400) {
        const { fields, general } = mapServerErrors(err);
        setFieldErrors(fields);
        setError(general || err.message);
      } else {
        const message =
          err instanceof Error
            ? err.message
            : 'Something went wrong. Please try again.';

        setError(message);
        setNotice(message);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-[480px] mx-auto flex flex-col justify-center h-full py-2">
      {/* Logo */}
      <div className="mb-5">
        <Logo size={38} to="/" />
      </div>

      {/* Header Title */}
      <h1 className="text-3xl lg:text-4xl font-extrabold text-ink tracking-tight mb-2">
        Create your account
      </h1>

      <p className="text-sm lg:text-base text-slate-500 mb-5 leading-relaxed">
        Create your account to start a project and collaborate with our design team.
      </p>

      {/* Form */}
      <form data-testid="signup-form" onSubmit={handleSubmit} noValidate className="space-y-3.5">
        <div>
          <label className="block text-xs font-bold text-ink mb-1.5 uppercase tracking-wide">
            Full name
          </label>

          <input
            id="signup-full-name"
            name="fullName"
            type="text"
            placeholder="Nguyen Van A"
            value={fullName}
            onChange={(e) => {
              setFullName(e.target.value);
              clearFieldError('fullName');
            }}
            className={inputClass('fullName')}
          />

          {renderError('fullName')}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-ink mb-1.5 uppercase tracking-wide">
              Email
            </label>

            <input
            id="signup-email"
            name="email"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clearFieldError('email');
              }}
              className={inputClass('email')}
            />

            {renderError('email')}
          </div>

          <div>
            <label className="block text-xs font-bold text-ink mb-1.5 uppercase tracking-wide">
              Phone number
            </label>

            <input
            id="signup-phone"
            name="phone"
              type="tel"
              placeholder="+84 9xx xxx xxx"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                clearFieldError('phone');
              }}
              className={inputClass('phone')}
            />

            {renderError('phone')}
          </div>
        </div>

        {/* Password & Confirm Password */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-ink mb-1.5 uppercase tracking-wide">
              Password
            </label>

            <PasswordInput
              id="signup-password"
              name="password"
              placeholder="Create a password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                clearFieldError('password');
              }}
              className={inputClass('password')}
            />

            {renderError('password')}
          </div>

          <div>
            <label className="block text-xs font-bold text-ink mb-1.5 uppercase tracking-wide">
              Confirm password
            </label>

            <PasswordInput
              id="signup-confirm-password"
              name="confirmPassword"
              placeholder="Re-enter password"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                clearFieldError('confirmPassword');
              }}
              className={inputClass('confirmPassword')}
            />

            {renderError('confirmPassword')}
          </div>
        </div>

        {/* Checkbox Terms */}
        <div className="pt-1">
          <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-ink">
            <input
              id="signup-terms"
              name="terms"
              type="checkbox"
              checked={agreeTerms}
              onChange={(e) => {
                setAgreeTerms(e.target.checked);
                clearFieldError('terms');
              }}
              className="w-4 h-4 rounded border-slate-300 text-brand-text focus-visible:ring-brand-soft accent-brand cursor-pointer"
            />

            <span>
              I agree to the{' '}
              <a
                href="#terms"
                className="font-bold text-brand-text hover:underline"
              >
                Terms of Service
              </a>{' '}
              and{' '}
              <a
                href="#privacy"
                className="font-bold text-brand-text hover:underline"
              >
                Privacy Policy
              </a>
            </span>
          </label>

          {renderError('terms')}
        </div>

        {error && (
          <p
            role="alert"
            className="text-xs font-medium text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2"
          >
            {error}
          </p>
        )}

        {success && (
          <p
            role="status"
            className="text-xs font-medium text-green-700 bg-green-50 border border-green-100 rounded-lg px-3 py-2"
          >
            {success}
          </p>
        )}

        {notice && !success && !error && (
          <p
            role="status"
            className="text-xs font-medium text-slate-600"
          >
            {notice}
          </p>
        )}

        {/* Create Account Button */}
        <button
          type="submit"
          disabled={loading}
          className="w-full py-3.5 bg-brand hover:bg-brand-hover active:bg-brand-hover text-white font-bold text-sm rounded-xl shadow-md transition duration-200 mt-1 disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          {loading && (
            <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
          )}

          {loading ? 'Creating account...' : 'Create Account'}
        </button>
      </form>

      {/* Login Link */}
      <p className="text-center text-sm text-slate-500 mt-4">
        Already have an account?{' '}
        <button
          type="button"
          onClick={onLoginClick}
          className="font-bold text-brand-text hover:underline"
        >
          Login
        </button>
      </p>
    </div>
  );
};

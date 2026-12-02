
import React, { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Logo, PasswordInput } from '@/components/common';
import { t } from '@/i18n';
import {
  ApiError,
  clearSignOutReason,
  loginUser,
  peekSignOutReason,
  saveSession,
} from '@/services/authService';

/** Sentence for the code that ended the previous session (signed in elsewhere, account locked...). */
function signOutReasonText(code: string | null): string {
  if (!code) return '';
  const text = t(`errors.${code}`);
  return text === `errors.${code}` ? t('errors.SESSION_EXPIRED') : text;
}
import { ROLE_CONFIG } from '@/types/role';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface LoginFormProps {
  onSignUpClick?: () => void;
}

export const LoginForm: React.FC<LoginFormProps> = ({ onSignUpClick }) => {
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  // Read in the initializer (StrictMode may run it twice), cleared once in an effect.
  const [error, setError] = useState(() => signOutReasonText(peekSignOutReason()));
  useEffect(() => { clearSignOutReason(); }, []);
  const [loading, setLoading] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    password?: string;
  }>({});

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    const normalizedEmail = email.trim();
    const errors: { email?: string; password?: string } = {};

    if (!normalizedEmail) {
      errors.email = 'Please enter your email address.';
    } else if (!EMAIL_REGEX.test(normalizedEmail)) {
      errors.email =
        'Enter a valid email address (e.g. name@example.com).';
    }

    if (!password) {
      errors.password = 'Please enter your password.';
    }

    setFieldErrors(errors);

    if (errors.email || errors.password) {
      return;
    }

    setLoading(true);

    try {
      const response = await loginUser({
        email: normalizedEmail,
        password,
      });

      const user = saveSession(response, rememberMe);

      navigate(ROLE_CONFIG[user.role].defaultPath, {
        replace: true,
      });
    } catch (err) {
      // On the login form a 401 means the credentials were refused (there is no session to expire yet). The backend
      // sends no code to tell a wrong password from an unverified account, so the message covers both.
      setError(
        err instanceof ApiError && err.status === 401
          ? "We couldn't log you in. Check your email and password, or verify your email with the OTP code if you haven't yet."
          : err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Something went wrong. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  };

  const inputClass = (hasError: boolean) =>
    `w-full px-4 py-3.5 text-sm rounded-xl border border-control bg-sand-100 text-ink focus-visible:ring-2 focus-visible:border-brand focus-visible:ring-brand-soft transition placeholder:text-subtext ${
      hasError
        ? 'border-danger focus:ring-danger/20'
        : ''
    }`;

  return (
    <div className="w-full max-w-[480px] mx-auto flex flex-col justify-center min-h-full py-6">
      {/* Logo */}
      <div className="mb-6">
        <Logo size={38} to="/" />
      </div>

      {/* Header Title */}
      <h1 className="text-3xl lg:text-4xl font-extrabold text-ink tracking-tight mb-2">
        Welcome back
      </h1>

      <p className="text-sm lg:text-base text-subtext mb-6 leading-relaxed">
        Log in to follow your project and collaborate with our design team.
      </p>

      {/* Form */}
      <form data-testid="login-form" onSubmit={handleSubmit} noValidate className="space-y-4">
        {/* Email Input */}
        <div>
          <label
            htmlFor="login-email"
            className="block text-xs font-bold text-ink mb-2 uppercase tracking-wide"
          >
            Email
          </label>

          <input
            id="login-email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            disabled={loading}
            onChange={(e) => {
              setEmail(e.target.value);
              setFieldErrors((prev) => ({
                ...prev,
                email: undefined,
              }));
              setError('');
            }}
            aria-invalid={!!fieldErrors.email}
            aria-describedby={
              fieldErrors.email ? 'login-email-error' : undefined
            }
            className={inputClass(!!fieldErrors.email)}
          />

          {fieldErrors.email && (
            <p
              id="login-email-error"
              role="alert"
              className="mt-1 text-xs font-medium text-red-600"
            >
              {fieldErrors.email}
            </p>
          )}
        </div>

        {/* Password Input */}
        <div>
          <label
            htmlFor="login-password"
            className="block text-xs font-bold text-ink mb-2 uppercase tracking-wide"
          >
            Password
          </label>

          <PasswordInput
            id="login-password"
            name="password"
            placeholder="Enter your password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setFieldErrors((prev) => ({
                ...prev,
                password: undefined,
              }));
              setError('');
            }}
            className={inputClass(!!fieldErrors.password)}
          />

          {fieldErrors.password && (
            <p
              id="login-password-error"
              role="alert"
              className="mt-1 text-xs font-medium text-red-600"
            >
              {fieldErrors.password}
            </p>
          )}
        </div>

        {/* Remember Me & Forgot Password */}
        <div className="flex items-center justify-between pt-1">
          <label className="flex items-center gap-2 cursor-pointer text-sm font-medium text-ink">
            <input
              id="login-remember-me"
              name="rememberMe"
              type="checkbox"
              checked={rememberMe}
              disabled={loading}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-brand-text focus-visible:ring-brand-soft accent-brand cursor-pointer"
            />
            <span>Remember me</span>
          </label>

          <button
            type="button"
            onClick={() => navigate('/forgot-password')}
            className="text-sm font-bold text-brand-text hover:text-brand-text transition"
          >
            Forgot password?
          </button>
        </div>

        {/* Login Button */}
        <button
          type="submit"
          disabled={loading}
          className="w-full py-3.5 bg-brand hover:bg-brand-hover active:bg-brand-hover text-white font-bold text-sm rounded-xl shadow-md transition duration-200 mt-2 disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          {loading && (
            <span
              aria-hidden="true"
              className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin"
            />
          )}
          {loading ? 'Logging in...' : 'Login'}
        </button>

        {error && (
          <p role="alert" className="text-sm font-medium text-rose-600">
            {error}
          </p>
        )}
      </form>

      {/* Link Sign Up */}
      <p className="text-center text-sm text-subtext my-4">
        Don't have an account?{' '}
        <button
          type="button"
          onClick={onSignUpClick}
          className="font-bold text-brand-text hover:underline"
        >
          Sign Up
        </button>
      </p>

      {/* Account Access Notice */}
      <div className="bg-sand-100 border border-sand-200 rounded-2xl p-4 text-xs lg:text-sm text-ink leading-relaxed mb-4">
        Access follows the role assigned to your account. All users sign in through this page.
      </div>

      {/* Footer Copyright */}
      <div className="text-xs text-subtext">
        © 2026 ArcnSync AI
      </div>
    </div>
  );
};

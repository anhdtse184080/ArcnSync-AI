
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

      {/* Divider */}
      <div className="relative my-4 flex items-center justify-center">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-control" />
        </div>
        <span className="relative bg-surface px-3 text-xs text-subtext uppercase tracking-widest">
          or
        </span>
      </div>

      {/* Google Login — chưa tích hợp Google OAuth, tạm điều hướng sang trang thông báo chưa hỗ trợ */}
      <button
        type="button"
        onClick={() => navigate('/no-api')}
        className="w-full py-3.5 px-4 border border-control hover:bg-sand-50 text-ink font-bold text-sm rounded-xl flex items-center justify-center gap-3 transition"
      >
        <svg className="w-5 h-5" viewBox="0 0 24 24">
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
          />
        </svg>
        <span>Continue with Google</span>
      </button>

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

import React, { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Logo } from '@/components/common/Logo';
import { ApiError, resendOtp, verifyEmail } from '@/services/authService';
import { toast } from '@/components/ui';

const PENDING_EMAIL_KEY = 'archsync-pending-verify-email';
// Khớp OTP_RESEND_COOLDOWN_SECONDS của backend (mặc định 60 s). Đặt ngắn hơn thì bấm sớm sẽ bị 429 (BUG-07).
const RESEND_COOLDOWN_SECONDS = 60;

export const VerifyOtpPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const stateEmail = (location.state as { email?: string } | null)?.email;
  const [email] = useState(() => {
    if (stateEmail) return stateEmail;
    try {
      return window.sessionStorage.getItem(PENDING_EMAIL_KEY) ?? '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    if (!stateEmail) return;
    try {
      window.sessionStorage.setItem(PENDING_EMAIL_KEY, stateEmail);
    } catch {
      // sessionStorage unavailable; email stays in router state only
    }
  }, [stateEmail]);

  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Đếm ngược "Resend OTP": bắt đầu 60s ngay khi vào trang, reset lại mỗi lần gửi lại thành công.
  const [resendCountdown, setResendCountdown] = useState(RESEND_COOLDOWN_SECONDS);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (resendCountdown <= 0) return;
    // setTimeout tự lặp lại mỗi giây (thay vì setInterval) nên luôn khớp với dependency array
    // và tự dừng khi resendCountdown chạm 0, không cần dọn dẹp thủ công thêm.
    const timer = setTimeout(() => setResendCountdown((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCountdown]);

  const handleResend = async () => {
    if (resendCountdown > 0 || resending) return;

    if (!email) {
      toast.error('Missing email. Please sign up again.');
      return;
    }

    setResending(true);
    try {
      await resendOtp({ email });
      toast.success('A new OTP code has been sent to your email.');
      setResendCountdown(RESEND_COOLDOWN_SECONDS);
    } catch (err) {
      const retry = err instanceof ApiError ? Number(err.details.retryAfterSeconds) : NaN;
      if (err instanceof ApiError && (err.code === 'OTP_RESEND_TOO_SOON' || err.status === 429)) {
        // Backend vẫn đang trong thời gian chờ: đếm tiếp theo số giây backend báo thay vì hiện lỗi chung chung.
        setResendCountdown(Number.isFinite(retry) && retry > 0 ? Math.ceil(retry) : RESEND_COOLDOWN_SECONDS);
        toast.warning('Please wait a little before requesting another code.');
        return;
      }
      toast.error(err instanceof ApiError ? err.message : 'Could not resend the OTP code. Please try again.');
    } finally {
      setResending(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!email) {
      setError('Missing email. Please sign up again.');
      return;
    }
    if (!otp.trim()) {
      setError('Please enter the OTP code.');
      return;
    }

    setLoading(true);
    try {
      await verifyEmail({ otp: otp.trim(), email });
      setSuccess('Email verified. Redirecting you to log in…');
      try {
        window.sessionStorage.removeItem(PENDING_EMAIL_KEY);
      } catch {
        // ignore
      }
      setTimeout(() => navigate('/login', { replace: true }), 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
      setLoading(false);
    }
  };

  return (
    <div className="flex w-full min-h-screen items-center justify-center bg-surface p-8 font-sans">
      <div className="w-full max-w-[420px]">
        <div className="mb-6">
          <Logo size={38} to="/" />
        </div>
        <h1 className="text-3xl font-extrabold text-ink tracking-tight mb-2">Verify your email</h1>
        <p className="text-sm text-slate-500 mb-6 leading-relaxed">
          We sent an OTP code to <span className="font-bold text-ink">{email || 'your email'}</span>.
          Enter it below to activate your account.
        </p>
        <form data-testid="verify-otp-form" onSubmit={handleSubmit} className="space-y-3.5">
          <input
            id="verify-otp"
            name="otp"
            type="text"
            inputMode="numeric"
            maxLength={6}
            placeholder="Enter OTP code"
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
            className="w-full px-4 py-3 text-sm rounded-xl border border-control bg-sand-100 text-ink placeholder:text-subtext focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft focus-visible:border-brand transition"
          />
          <div className="text-center">
            {resendCountdown > 0 ? (
              <span className="text-xs font-medium text-subtext">
                Resend in {resendCountdown}s
              </span>
            ) : (
              <button
                data-testid="resend-otp"
                type="button"
                onClick={() => void handleResend()}
                disabled={resending}
                className="text-xs font-bold text-brand-text hover:underline disabled:cursor-not-allowed disabled:text-subtext disabled:no-underline"
              >
                {resending ? 'Sending…' : 'Resend OTP'}
              </button>
            )}
          </div>
          {error && (
            <p role="alert" className="text-xs font-medium text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
          {success && (
            <p role="status" className="text-xs font-medium text-green-700 bg-green-50 border border-green-100 rounded-lg px-3 py-2">
              {success}
            </p>
          )}
          <button
            type="submit"
            disabled={loading || !!success}
            className="w-full py-3.5 bg-brand hover:bg-brand-hover active:bg-brand-hover text-white font-bold text-sm rounded-xl shadow-md transition duration-200 disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {loading && (
              <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
            )}
            {loading ? 'Verifying...' : 'Verify'}
          </button>
        </form>
        <p className="text-center text-sm text-slate-500 mt-4">
          <Link to="/login" className="font-bold text-brand-text hover:underline">Back to login</Link>
        </p>
      </div>
    </div>
  );
};

export default VerifyOtpPage;

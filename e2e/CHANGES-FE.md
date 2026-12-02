# Thay đổi FE chỉ để tăng khả năng chọn selector

Chỉ thêm thuộc tính nhận diện; không đổi hành vi, UI hoặc logic.

| File | Dòng hiện tại | Trước → Sau | Lý do |
|---|---:|---|---|
| `src/features/auth/LoginForm.tsx` | 120 | `<form onSubmit...>` → `<form data-testid="login-form" onSubmit...>` | Chọn form đăng nhập ổn định. |
| `src/features/auth/LoginForm.tsx` | 173 | Password input không có id/name → `id="login-password" name="password"` | Chọn password bằng locator ổn định. |
| `src/features/auth/LoginForm.tsx` | 203 | Remember checkbox không có id/name → `id="login-remember-me" name="rememberMe"` | Test lựa chọn lưu phiên. |
| `src/features/auth/SignUpForm.tsx` | 234 | Form không có test id → `data-testid="signup-form"` | Chọn form đăng ký. |
| `src/features/auth/SignUpForm.tsx` | 241, 263, 284, 308, 328, 347 | Các field full name/email/phone/password/confirm/terms không có id/name → thêm id và name tương ứng `signup-full-name`, `signup-email`, `signup-phone`, `signup-password`, `signup-confirm-password`, `signup-terms` | Chọn field đăng ký và validation ổn định. |
| `src/features/auth/VerifyOtpPage.tsx` | 111, 113 | Form/OTP thiếu định danh → thêm `data-testid="verify-otp-form"` và `id="verify-otp" name="otp"` | Chọn form và mã OTP. |
| `src/features/auth/VerifyOtpPage.tsx` | 130 | Nút resend không có test id → `data-testid="resend-otp"` | Chọn resend độc lập với text loading. |
| `src/features/auth/ForgotPasswordPage.tsx` | 62, 66 | Form/email thiếu định danh → thêm `data-testid="forgot-password-form"`, `id="forgot-email" name="email"` | Chọn form quên mật khẩu. |
| `src/features/auth/ResetPasswordPage.tsx` | 94, 98, 119, 137 | Form/OTP/new password/confirm thiếu định danh → thêm test id form và id/name `reset-otp`, `reset-new-password`, `reset-confirm-password` | Chọn các field reset. |
| `src/components/layout/Header.tsx` | 145 | Nút logout không có định danh riêng → `data-testid="logout-button"` | Chọn logout không phụ thuộc icon và cấu trúc text. |

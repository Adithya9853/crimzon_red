import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { adminApi } from './adminApi';

interface AdminLoginViewProps {
  configured: boolean;
  onAuthenticated: (userId: string) => void;
  onBackToSite: () => void;
}

export function AdminLoginView({
  configured,
  onAuthenticated,
  onBackToSite,
}: AdminLoginViewProps) {
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSetupMode = !configured;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedUser = userId.trim();
    if (!trimmedUser) {
      setError('Please enter your Admin User ID.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    if (isSetupMode) {
      if (trimmedUser.length < 3) {
        setError('Admin User ID must be at least 3 characters.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const result = isSetupMode
        ? await adminApi.setupInitialAdmin(trimmedUser, password)
        : await adminApi.login(trimmedUser, password);

      onAuthenticated(result.userId);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Authentication failed. Please check your credentials.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#07070a] px-4 py-12 font-sans text-[#F3F4F6] selection:bg-[#A31515] selection:text-white">
      {/* Subtle atmospheric dark crimson studio backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_65%_50%_at_50%_0%,rgba(163,21,21,0.22),transparent_70%),radial-gradient(circle_at_85%_85%,rgba(216,30,47,0.12),transparent_55%)]"
      />

      <div className="relative z-10 w-full max-w-md">
        <button
          type="button"
          onClick={onBackToSite}
          className="mb-6 inline-flex cursor-pointer items-center gap-2 text-xs font-semibold tracking-[0.14em] text-gray-400 uppercase transition-colors hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Return to Portfolio</span>
        </button>

        <div className="rounded-3xl border border-white/12 bg-[#0d0d12]/92 p-7 shadow-[0_28px_80px_-20px_rgba(0,0,0,0.95),0_12px_40px_-24px_rgba(216,30,47,0.45)] backdrop-blur-2xl sm:p-9">
          {/* Brand Lockup */}
          <div className="flex items-center justify-between border-b border-white/10 pb-6">
            <div>
              <div className="flex items-center text-xl font-black tracking-tight text-white uppercase sm:text-2xl">
                <span className="text-[#D81E2F] drop-shadow-[0_0_10px_rgba(220,38,38,0.75)]">
                  P
                </span>
                <span>REETHAM.</span>
              </div>
              <p className="mt-1 font-mono text-[11px] tracking-[0.18em] text-gray-400 uppercase">
                Preetham Kumar · Studio CMS
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#D81E2F]/35 bg-[#D81E2F]/12 text-[#FF7887]">
              {isSetupMode ? (
                <KeyRound className="h-5 w-5" />
              ) : (
                <Lock className="h-5 w-5" />
              )}
            </div>
          </div>

          <div className="mt-6">
            <h1 className="text-2xl font-black tracking-tight text-white uppercase">
              {isSetupMode ? 'Admin Initial Setup' : 'Admin Dashboard'}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-gray-400">
              {isSetupMode
                ? 'Configure your custom Admin User ID and password to lock and manage your portfolio CMS.'
                : 'Sign in with your private credentials to manage photographs, videos, and categories.'}
            </p>
          </div>

          {isSetupMode && (
            <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-[#FF7887]/25 bg-[#D81E2F]/10 p-3.5 text-xs leading-relaxed text-gray-200">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#FF7887]" />
              <span>
                First-time setup: credentials are hashed with scrypt on the server.
                You can also set <code className="font-mono text-[#FF7887]">ADMIN_USER_ID</code> and{' '}
                <code className="font-mono text-[#FF7887]">ADMIN_PASSWORD</code> in <code className="font-mono">.env</code>.
              </span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-2xl border border-red-500/40 bg-red-500/12 p-3.5 text-xs leading-relaxed text-red-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label
                htmlFor="admin-user-id"
                className="mb-1.5 block font-mono text-[11px] font-semibold tracking-[0.16em] text-gray-300 uppercase"
              >
                Admin User ID
              </label>
              <input
                id="admin-user-id"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
                placeholder="Enter your custom User ID"
                disabled={submitting}
                className="glass-input h-12 w-full rounded-xl px-4 text-sm text-white placeholder-gray-500 focus:outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="mb-1.5 block font-mono text-[11px] font-semibold tracking-[0.16em] text-gray-300 uppercase"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isSetupMode ? 'Minimum 8 characters' : 'Enter password'}
                  disabled={submitting}
                  className="glass-input h-12 w-full rounded-xl pr-12 pl-4 text-sm text-white placeholder-gray-500 focus:outline-none disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute top-1/2 right-2 flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-white/8 hover:text-white"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {isSetupMode && (
              <div>
                <label
                  htmlFor="admin-confirm-password"
                  className="mb-1.5 block font-mono text-[11px] font-semibold tracking-[0.16em] text-gray-300 uppercase"
                >
                  Confirm Password
                </label>
                <input
                  id="admin-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  disabled={submitting}
                  className="glass-input h-12 w-full rounded-xl px-4 text-sm text-white placeholder-gray-500 focus:outline-none disabled:opacity-60"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="glass-red mt-2 flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-5 text-xs font-bold tracking-[0.16em] text-white uppercase disabled:cursor-not-allowed disabled:opacity-65"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    {isSetupMode ? 'Creating Credentials...' : 'Authenticating...'}
                  </span>
                </>
              ) : (
                <span>{isSetupMode ? 'Save & Enter Dashboard' : 'Login to Dashboard'}</span>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

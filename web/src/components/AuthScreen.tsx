import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, Loader2, Moon, ShieldCheck, Sun } from 'lucide-react';
import { motion } from 'motion/react';
import { BrandMark } from './BrandMark';
import { useAuthStore } from '../store/useAuthStore';
import { LANG_FULL_LABELS } from '../lib/i18n';
import { useUiStore } from '../store/useUiStore';
import { ApiError } from '../lib/api';

export function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { login, register } = useAuthStore();
  const { lang, toggleLang, resolvedTheme, setTheme, t } = useUiStore();

  const hasMinLength = password.length >= 8;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const passwordValid = hasMinLength && hasUpper && hasLower && hasNumber;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === 'register' && !passwordValid) {
      setError(
        lang === 'ar-EG'
          ? 'الباسورد لازم يكون 8 حروف على الأقل وفيه حرف كبير وحرف صغير ورقم.'
          : lang === 'ar'
            ? 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل وتحتوي على حرف كبير وحرف صغير ورقم.'
            : 'Password must be at least 8 characters with 1 uppercase letter, 1 lowercase letter, and 1 number.'
      );
      return;
    }
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email.trim(), password);
      } else {
        await register(email.trim(), password, name.trim());
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('error.generic'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="safe-pt-header relative flex min-h-dvh flex-col justify-between bg-[var(--bg-canvas)] px-5 pb-10">
      <div className="mx-auto flex w-full max-w-md items-center justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={toggleLang}
          className="flex h-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-[12px] font-semibold text-[var(--ink-primary)] transition active:scale-95"
        >
          {LANG_FULL_LABELS[lang]}
        </button>
        <button
          type="button"
          onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
          aria-label={t('profile.appearance')}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)] transition active:scale-95"
        >
          {resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 28 }}
        className="mx-auto w-full max-w-md py-6"
      >
        <div className="mb-8 text-center">
          <div className="mb-4 flex justify-center">
            <BrandMark size={52} className="rounded-2xl" />
          </div>
          <h1 className="text-[30px] font-bold tracking-tight text-[var(--ink-primary)]">
            {t('app.name')}
          </h1>
          <p className="mt-1.5 text-[14px] text-[var(--ink-secondary)]">
            {mode === 'login' ? t('auth.welcomeBack') : t('auth.createSubtitle')}
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="card-surface space-y-4 rounded-[28px] p-5"
        >
          {mode === 'register' && (
            <label className="block space-y-1.5">
              <span className="text-[12px] font-medium text-[var(--ink-secondary)]">
                {t('auth.name')}
              </span>
              <input
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('auth.namePlaceholder')}
                className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3 text-[15px] outline-none transition focus:border-[var(--ink-primary)]"
              />
            </label>
          )}

          <label className="block space-y-1.5">
            <span className="text-[12px] font-medium text-[var(--ink-secondary)]">
              {t('auth.email')}
            </span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('auth.emailPlaceholder')}
              dir="ltr"
              className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3 text-[15px] outline-none transition focus:border-[var(--ink-primary)]"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[12px] font-medium text-[var(--ink-secondary)]">
              {t('auth.password')}
            </span>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('auth.passwordPlaceholder')}
                dir="ltr"
                className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3 pe-11 text-[15px] outline-none transition focus:border-[var(--ink-primary)]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute end-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-xl text-[var(--ink-tertiary)] transition hover:text-[var(--ink-primary)]"
              >
                {showPassword ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
              </button>
            </div>
            {mode === 'register' && (
              <div className="flex flex-wrap gap-1.5 pt-1 text-[11px] font-medium">
                {[
                  { ok: hasMinLength, label: lang === 'ar-EG' ? '8+ حروف' : lang === 'ar' ? '8+ أحرف' : '8+ chars' },
                  { ok: hasUpper, label: lang === 'ar-EG' ? 'حرف كبير (A-Z)' : lang === 'ar' ? 'حرف كبير (A-Z)' : 'Uppercase' },
                  { ok: hasLower, label: lang === 'ar-EG' ? 'حرف صغير (a-z)' : lang === 'ar' ? 'حرف صغير (a-z)' : 'Lowercase' },
                  { ok: hasNumber, label: lang === 'ar-EG' ? 'رقم (0-9)' : lang === 'ar' ? 'رقم (0-9)' : 'Number' },
                ].map((rule) => (
                  <span
                    key={rule.label}
                    className={`rounded-full px-2 py-0.5 transition ${
                      rule.ok
                        ? 'bg-[var(--accent-sage-soft)] text-[var(--accent-sage)]'
                        : 'bg-[var(--bg-muted)] text-[var(--ink-tertiary)]'
                    }`}
                  >
                    {rule.ok ? '✓ ' : '· '}
                    {rule.label}
                  </span>
                ))}
              </div>
            )}
          </label>

          {error && (
            <div
              role="alert"
              className="rounded-2xl bg-[var(--accent-danger-soft)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--accent-danger)]"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent-primary)] px-4 py-3.5 text-[15px] font-semibold text-[var(--accent-ink)] transition active:scale-[0.98] disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{mode === 'login' ? t('auth.signingIn') : t('auth.creating')}</span>
              </>
            ) : (
              <>
                <span>{mode === 'login' ? t('auth.signIn') : t('auth.register')}</span>
                <ArrowRight className="h-4 w-4 rtl:rotate-180" />
              </>
            )}
          </button>

          <div className="pt-1 text-center">
            <button
              type="button"
              onClick={() => {
                setMode(mode === 'login' ? 'register' : 'login');
                setError(null);
              }}
              className="text-[13px] font-medium text-[var(--ink-secondary)] underline-offset-4 hover:text-[var(--ink-primary)] hover:underline"
            >
              {mode === 'login' ? t('auth.switchToRegister') : t('auth.switchToLogin')}
            </button>
          </div>
        </form>
      </motion.div>

      <div className="mx-auto flex max-w-md items-center justify-center gap-2 text-center text-[12px] text-[var(--ink-tertiary)]">
        <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent-sage)]" />
        <span>{t('auth.alwaysSignedIn')}</span>
      </div>
    </div>
  );
}

import { useEffect, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Drawer } from 'vaul';
import { Check, Cloud, Eye, EyeOff, Fingerprint, Globe, Loader2, LogOut, Monitor, Moon, RefreshCw, Sun, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useIsDesktop } from '../hooks/useIsDesktop';
import { cn } from '../lib/cn';
import { ApiError } from '../lib/api';
import {
  deletePasskey,
  detectDeviceLabel,
  isPasskeySupported,
  listPasskeys,
  registerDevicePasskey,
  type PasskeySummary,
} from '../lib/passkeys';
import { useAuthStore } from '../store/useAuthStore';
import { useUiStore } from '../store/useUiStore';
import { useWardrobeStore } from '../store/useWardrobeStore';
import type { ThemeMode } from '../lib/types';

export function ProfileSheet() {
  const isDesktop = useIsDesktop();
  const {
    profileOpen,
    setProfileOpen,
    lang,
    setLang,
    theme,
    setTheme,
    isOnline,
    isSyncing,
    lastSyncedAt,
    t,
  } = useUiStore();
  const { user, account, updateAccount, logout } = useAuthStore();
  const { syncAll, reset } = useWardrobeStore();

  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [passkeys, setPasskeys] = useState<PasskeySummary[]>([]);
  const [addingPasskey, setAddingPasskey] = useState(false);

  useEffect(() => {
    if (profileOpen) {
      setName(account?.name ?? user?.name ?? '');
      setEmail(account?.email ?? user?.email ?? '');
      setCurrentPassword('');
      setNewPassword('');
      setShowNewPassword(false);
      setShowCurrentPassword(false);
      setEditing(false);
      const token = useAuthStore.getState().accessToken;
      if (token && isPasskeySupported()) {
        void listPasskeys(token).then(setPasskeys).catch(() => setPasskeys([]));
      }
    }
  }, [profileOpen, account, user]);

  const handleSaveAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (
      newPassword &&
      (newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/\d/.test(newPassword))
    ) {
      toast.error(
        lang === 'ar-EG'
          ? 'الباسورد الجديد لازم يكون 8 حروف على الأقل وفيه حرف كبير وحرف صغير ورقم.'
          : lang === 'ar'
            ? 'يجب أن تتكون كلمة المرور الجديدة من 8 أحرف على الأقل وتحتوي على حرف كبير وحرف صغير ورقم.'
            : 'New password must be 8+ characters with 1 uppercase letter, 1 lowercase letter, and 1 number.'
      );
      return;
    }
    setSaving(true);
    try {
      await updateAccount({
        currentPassword,
        name: name.trim(),
        email: email.trim(),
        ...(newPassword ? { newPassword } : {}),
      });
      toast.success(t('auth.accountSaved'));
      setEditing(false);
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('error.generic'));
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    setProfileOpen(false);
    reset();
    toast.success(t('auth.signedOut'));
    await logout();
  };

  const formattedSync = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString(lang === 'en' ? 'en-US' : 'ar-EG', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

  useEffect(() => {
    if (!profileOpen || !isDesktop) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [profileOpen, isDesktop, setProfileOpen]);

  const themeOptions: Array<{ value: ThemeMode; label: string; Icon: typeof Sun }> = [
    { value: 'light', label: t('profile.light'), Icon: Sun },
    { value: 'dark', label: t('profile.dark'), Icon: Moon },
    { value: 'system', label: t('profile.system'), Icon: Monitor },
  ];

  const bodyContent = (
    <div className="safe-pb-dock overflow-y-auto px-5 pb-8 lg:pb-6">
      <div className="studio-frame mb-4 flex items-center gap-3.5 rounded-3xl p-4">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--accent-primary)] text-[20px] font-semibold text-[var(--accent-ink)]">
          {account?.avatarUrl ? (
            <img src={account.avatarUrl} alt={user?.name || ''} className="h-full w-full object-cover" />
          ) : (
            (user?.name || user?.email || 'D').slice(0, 1).toUpperCase()
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[16px] font-semibold text-[var(--ink-primary)]">
            {user?.name || user?.email}
          </p>
          <p className="truncate text-[13px] text-[var(--ink-secondary)]" dir="ltr">
            {user?.email}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] font-semibold"
        >
          {editing ? t('common.cancel') : t('common.edit')}
        </button>
      </div>

      {editing && (
        <form
          onSubmit={handleSaveAccount}
          className="mb-5 space-y-3 rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
        >
          <p className="text-[13px] font-semibold text-[var(--ink-primary)]">
            {t('profile.editAccount')}
          </p>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('auth.name')}
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[14px] outline-none"
          />
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t('auth.email')}
            dir="ltr"
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-[14px] outline-none"
          />
          <div className="relative">
            <input
              type={showNewPassword ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={t('profile.newPassword')}
              dir="ltr"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 pe-11 text-[14px] outline-none"
            />
            <button
              type="button"
              onClick={() => setShowNewPassword((v) => !v)}
              aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
              className="absolute end-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]"
            >
              {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <div className="relative">
            <input
              type={showCurrentPassword ? 'text' : 'password'}
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder={t('profile.currentPassword')}
              dir="ltr"
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 pe-11 text-[14px] outline-none"
            />
            <button
              type="button"
              onClick={() => setShowCurrentPassword((v) => !v)}
              aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
              className="absolute end-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]"
            >
              {showCurrentPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-primary)] py-2.5 text-[14px] font-semibold text-[var(--accent-ink)] disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            {t('common.save')}
          </button>
        </form>
      )}

      <div className="space-y-4">
        <div>
          <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[var(--ink-tertiary)]">
            {t('profile.appearance')}
          </p>
          <div className="grid grid-cols-3 gap-2">
            {themeOptions.map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => setTheme(value)}
                className={cn(
                  'flex flex-col items-center gap-1.5 rounded-2xl border px-3 py-3 text-[12px] font-medium transition',
                  theme === value
                    ? 'border-[var(--ink-primary)] bg-[var(--bg-muted)] text-[var(--ink-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]'
                )}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--ink-tertiary)]">
            <Globe className="h-3.5 w-3.5" />
            {t('profile.language')}
          </p>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={cn(
                'rounded-2xl border px-3 py-2.5 text-[13px] font-semibold transition',
                lang === 'en'
                  ? 'border-[var(--ink-primary)] bg-[var(--bg-muted)] text-[var(--ink-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]'
              )}
            >
              {t('profile.english')}
            </button>
            <button
              type="button"
              onClick={() => setLang('ar')}
              className={cn(
                'rounded-2xl border px-3 py-2.5 text-[13px] font-semibold transition',
                lang === 'ar'
                  ? 'border-[var(--ink-primary)] bg-[var(--bg-muted)] text-[var(--ink-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]'
              )}
            >
              {t('profile.arabic')}
            </button>
            <button
              type="button"
              onClick={() => setLang('ar-EG')}
              className={cn(
                'rounded-2xl border px-3 py-2.5 text-[13px] font-semibold transition',
                lang === 'ar-EG'
                  ? 'border-[var(--ink-primary)] bg-[var(--bg-muted)] text-[var(--ink-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]'
              )}
            >
              مصري
            </button>
          </div>
        </div>

        {isPasskeySupported() && (
          <div className="space-y-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Fingerprint className="h-4 w-4 text-[var(--accent-primary)]" />
                <div>
                  <p className="text-[13px] font-semibold text-[var(--ink-primary)]">
                    {lang === 'ar-EG'
                      ? 'الدخول بالبصمة / Face ID'
                      : lang === 'ar'
                        ? 'مفاتيح المرور (Face ID / البصمة)'
                        : 'Biometric Passkeys'}
                  </p>
                  <p className="text-[11px] text-[var(--ink-secondary)]">
                    {lang === 'ar-EG'
                      ? 'ادخل من غير ما تكتب الباسورد تاني'
                      : lang === 'ar'
                        ? 'ادخل سريعاً بدون كتابة كلمة المرور'
                        : 'Sign in faster without typing your password'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={addingPasskey || !isOnline}
                onClick={async () => {
                  const token = useAuthStore.getState().accessToken;
                  if (!token) return;
                  setAddingPasskey(true);
                  try {
                    const created = await registerDevicePasskey(token, detectDeviceLabel());
                    setPasskeys((prev) => [created, ...prev]);
                    toast.success(
                      lang === 'ar-EG'
                        ? 'تمام، البصمة اتفعلت على الجهاز ده!'
                        : lang === 'ar'
                          ? 'تم تفعيل مفتاح المرور على هذا الجهاز'
                          : 'Passkey enabled on this device'
                    );
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : t('error.generic'));
                  } finally {
                    setAddingPasskey(false);
                  }
                }}
                className="shrink-0 rounded-full bg-[var(--accent-primary)] px-3 py-1.5 text-[11px] font-semibold text-[var(--accent-ink)] disabled:opacity-50"
              >
                {addingPasskey
                  ? '…'
                  : lang === 'ar-EG'
                    ? 'فعّل'
                    : lang === 'ar'
                      ? 'تفعيل'
                      : 'Add'}
              </button>
            </div>

            {passkeys.length > 0 && (
              <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
                {passkeys.map((pk) => (
                  <div
                    key={pk.id}
                    className="flex items-center justify-between rounded-xl bg-[var(--bg-surface)] px-3 py-2 text-[12px]"
                  >
                    <span className="font-medium text-[var(--ink-primary)]">{pk.deviceName}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        const token = useAuthStore.getState().accessToken;
                        if (!token) return;
                        try {
                          await deletePasskey(token, pk.id);
                          setPasskeys((prev) => prev.filter((p) => p.id !== pk.id));
                        } catch {
                          toast.error(t('error.generic'));
                        }
                      }}
                      aria-label="Remove passkey"
                      className="text-[var(--ink-tertiary)] hover:text-[var(--accent-danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Cloud
              className={cn(
                'h-4 w-4',
                isOnline ? 'text-[var(--accent-sage)]' : 'text-[var(--accent-amber)]'
              )}
            />
            <div>
              <p className="text-[13px] font-semibold text-[var(--ink-primary)]">
                {t('profile.cloudSync')}
              </p>
              <p className="text-[11px] text-[var(--ink-secondary)]">
                {isOnline
                  ? t('profile.lastSynced', { time: formattedSync })
                  : t('common.offline')}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={!isOnline || isSyncing}
            onClick={() => void syncAll({ silent: true })}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] font-medium disabled:opacity-50"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isSyncing && 'animate-spin')} />
            {t('profile.syncNow')}
          </button>
        </div>

        <div className="pt-2">
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[var(--accent-danger)]/25 bg-[var(--accent-danger-soft)] px-4 py-3 text-[14px] font-semibold text-[var(--accent-danger)] transition active:scale-[0.98]"
          >
            <LogOut className="h-4 w-4 rtl:rotate-180" />
            <span>{t('auth.signOut')}</span>
          </button>
          <p className="mt-2 text-center text-[11px] text-[var(--ink-tertiary)]">
            {t('auth.signOutHint')}
          </p>
        </div>
      </div>
    </div>
  );

  if (isDesktop) {
    return (
      <AnimatePresence>
        {profileOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setProfileOpen(false)}
              className="fixed inset-0 bg-black/45 backdrop-blur-xs dark:bg-black/68"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={t('profile.title')}
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="relative z-10 flex max-h-[86dvh] w-full max-w-md flex-col overflow-hidden rounded-[28px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl"
            >
              <div className="flex items-center justify-between px-5 pb-3 pt-5">
                <h2 className="text-[19px] font-semibold text-[var(--ink-primary)]">
                  {t('profile.title')}
                </h2>
                <button
                  type="button"
                  onClick={() => setProfileOpen(false)}
                  aria-label={t('common.close')}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bg-muted)] text-[var(--ink-secondary)] transition hover:text-[var(--ink-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {bodyContent}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    );
  }

  return (
    <Drawer.Root open={profileOpen} onOpenChange={setProfileOpen}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50" />
        <Drawer.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] max-w-lg flex-col rounded-t-[30px] border-t outline-none"
        >
          <div className="mx-auto mt-3 h-1.5 w-11 shrink-0 rounded-full bg-[var(--border-strong)]" />
          <div className="flex items-center justify-between px-5 pb-3 pt-4">
            <Drawer.Title className="text-[19px] font-semibold text-[var(--ink-primary)]">
              {t('profile.title')}
            </Drawer.Title>
            <button
              type="button"
              onClick={() => setProfileOpen(false)}
              aria-label={t('common.close')}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bg-muted)] text-[var(--ink-secondary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {bodyContent}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

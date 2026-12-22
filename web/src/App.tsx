import { useEffect } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { Toaster } from 'sonner';
import { AppHeader } from './components/AppHeader';
import { AuthScreen } from './components/AuthScreen';
import { BottomDock } from './components/BottomDock';
import { BrandMark } from './components/BrandMark';
import { ClosetView } from './components/ClosetView';
import { DesktopRail } from './components/DesktopRail';
import { ExitConfirmModal } from './components/ExitConfirmModal';
import { InsightsView } from './components/InsightsView';
import { ItemDetailSheet } from './components/ItemDetailSheet';
import { ProfileSheet } from './components/ProfileSheet';
import { PwaUpdateToast } from './components/PwaUpdateToast';
import { SnapOnboardingSheet } from './components/SnapOnboardingSheet';
import { StudioView } from './components/StudioView';
import { useMobileBackGuard } from './hooks/useMobileBackGuard';
import { applyLangToDom, isRtlLang } from './lib/i18n';
import { applyThemeToDom } from './lib/theme';
import { useAuthStore } from './store/useAuthStore';
import { useUiStore } from './store/useUiStore';
import { useWardrobeStore } from './store/useWardrobeStore';

export function App() {
  const status = useAuthStore((s) => s.status);
  const bootstrap = useAuthStore((s) => s.bootstrap);

  const {
    activeTab,
    lang,
    theme,
    resolvedTheme,
    setOnline,
    setTheme,
  } = useUiStore();

  const { loadOfflineCache, syncAll } = useWardrobeStore();
  const { exitConfirmOpen, cancelExit, confirmExit } = useMobileBackGuard(status === 'authenticated');

  // Keep DOM attributes synchronized with language (RTL/LTR) and theme
  useEffect(() => {
    applyLangToDom(lang);
  }, [lang]);

  useEffect(() => {
    applyThemeToDom(theme);
    if (theme !== 'system' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setTheme('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme, setTheme]);

  // Silent rolling cookie bootstrap on startup (keeps user signed in indefinitely)
  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // Track online/offline state and sync seamlessly when reconnected (without disrupting active edits)
  useEffect(() => {
    const handleOnline = () => {
      setOnline(true);
      const ui = useUiStore.getState();
      if (
        useAuthStore.getState().status === 'authenticated' &&
        !ui.snapOpen &&
        ui.selectedItemId === null
      ) {
        void syncAll({ silent: true }).catch(() => undefined);
      }
    };
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [setOnline, syncAll]);

  // Load instant offline cache first, then live-sync from backend
  useEffect(() => {
    if (status !== 'authenticated') return;
    let cancelled = false;
    void (async () => {
      await loadOfflineCache();
      if (!cancelled && navigator.onLine) {
        await syncAll({ silent: true }).catch(() => undefined);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status, loadOfflineCache, syncAll]);

  const dir = isRtlLang(lang) ? 'rtl' : 'ltr';

  return (
    <MotionConfig reducedMotion="user">
      <Toaster
        position="top-center"
        dir={dir}
        theme={resolvedTheme}
        toastOptions={{
          style: {
            borderRadius: '18px',
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-surface)',
            color: 'var(--ink-primary)',
          },
        }}
      />
      <PwaUpdateToast />

      <AnimatePresence mode="wait">
        {status === 'booting' ? (
          <motion.div
            key="shell-booting"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 0.985 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="flex min-h-dvh flex-col items-center justify-center bg-[var(--bg-canvas)]"
          >
            <motion.div
              animate={{ scale: [1, 1.05, 1], opacity: [0.85, 1, 0.85] }}
              transition={{ repeat: Infinity, duration: 1.5, ease: 'easeInOut' }}
              className="flex flex-col items-center gap-3"
            >
              <BrandMark size={54} className="rounded-2xl" />
              <span className="text-[14px] font-semibold tracking-tight text-[var(--ink-secondary)]">
                {useUiStore.getState().t('app.name')}
              </span>
            </motion.div>
          </motion.div>
        ) : status === 'anonymous' ? (
          <motion.div
            key="shell-auth"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          >
            <AuthScreen />
          </motion.div>
        ) : (
          <motion.div
            key="shell-app"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="flex min-h-dvh flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)] md:ps-[76px] lg:ps-[236px] xl:ps-[252px]"
          >
            <DesktopRail />
            <AppHeader />

            <main className="flex-1">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, y: 10, scale: 0.992 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.994 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                >
                  {activeTab === 'studio' && <StudioView />}
                  {activeTab === 'closet' && <ClosetView />}
                  {activeTab === 'insights' && <InsightsView />}
                </motion.div>
              </AnimatePresence>
            </main>

            <BottomDock />
            <ItemDetailSheet />
            <SnapOnboardingSheet />
            <ProfileSheet />
            <ExitConfirmModal
              open={exitConfirmOpen}
              onCancel={cancelExit}
              onConfirm={confirmExit}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}

export default App;

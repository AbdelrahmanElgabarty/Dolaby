import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useUiStore } from '../store/useUiStore';

export function PwaUpdateToast() {
  const { t } = useUiStore();
  const shownRef = useRef(false);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;

      const checkUpdate = () => {
        if (navigator.onLine && document.visibilityState === 'visible') {
          void registration.update().catch(() => undefined);
        }
      };

      // Zero background timers: check only on launch, return to app, focus, and reconnect.
      checkUpdate();
      document.addEventListener('visibilitychange', checkUpdate);
      window.addEventListener('focus', checkUpdate);
      window.addEventListener('online', checkUpdate);
    },
  });

  useEffect(() => {
    if (!needRefresh || shownRef.current) return;
    shownRef.current = true;

    toast(t('pwa.updateTitle'), {
      id: 'dolaby-pwa-update',
      duration: Infinity,
      action: {
        label: t('pwa.updateAction'),
        onClick: () => {
          void updateServiceWorker(true);
        },
      },
      onDismiss: () => {
        setNeedRefresh(false);
        shownRef.current = false;
      },
    });
  }, [needRefresh, setNeedRefresh, t, updateServiceWorker]);

  return null;
}

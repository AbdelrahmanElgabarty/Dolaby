import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useUiStore } from '../store/useUiStore';

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;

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
        if (navigator.onLine) {
          void registration.update().catch(() => undefined);
        }
      };

      const interval = window.setInterval(checkUpdate, UPDATE_CHECK_INTERVAL_MS);
      const onVisibilityChange = () => {
        if (document.visibilityState === 'visible') {
          checkUpdate();
        }
      };
      document.addEventListener('visibilitychange', onVisibilityChange);

      return () => {
        window.clearInterval(interval);
        document.removeEventListener('visibilitychange', onVisibilityChange);
      };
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

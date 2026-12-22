import { useCallback, useEffect, useRef, useState } from 'react';
import { useUiStore } from '../store/useUiStore';

interface MobileBackGuardResult {
  exitConfirmOpen: boolean;
  cancelExit: () => void;
  confirmExit: () => void;
}

const GUARD_STATE = { dolabyGuard: true };
const OVERLAY_STATE = { dolabyOverlay: true };

/**
 * Intercepts hardware/gesture Back presses on phones:
 * 1. If a pop-up / drawer / sheet is open, closes ONLY the topmost overlay.
 * 2. If on a root screen with no overlay open, shows an in-app exit confirmation dialog.
 * 3. Leaving the app via Home / app switcher does not reset any form or edit state.
 */
export function useMobileBackGuard(enabled: boolean): MobileBackGuardResult {
  const snapOpen = useUiStore((s) => s.snapOpen);
  const profileOpen = useUiStore((s) => s.profileOpen);
  const selectedItemId = useUiStore((s) => s.selectedItemId);
  const setSnapOpen = useUiStore((s) => s.setSnapOpen);
  const setProfileOpen = useUiStore((s) => s.setProfileOpen);
  const openItem = useUiStore((s) => s.openItem);

  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);

  const openOverlayCount =
    (selectedItemId !== null ? 1 : 0) + (snapOpen ? 1 : 0) + (profileOpen ? 1 : 0);

  const prevCountRef = useRef(0);
  const ignoringPopRef = useRef(false);
  const exitingRef = useRef(false);
  const stateRef = useRef({ snapOpen, profileOpen, selectedItemId, exitConfirmOpen });

  useEffect(() => {
    stateRef.current = { snapOpen, profileOpen, selectedItemId, exitConfirmOpen };
  }, [snapOpen, profileOpen, selectedItemId, exitConfirmOpen]);

  // Seed a root guard entry once authenticated so the first Back press doesn't exit the PWA.
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    if (!window.history.state || !window.history.state.dolabyGuard) {
      window.history.pushState(GUARD_STATE, '');
    }
  }, [enabled]);

  // Push a matching history entry whenever a new overlay opens.
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const prev = prevCountRef.current;
    prevCountRef.current = openOverlayCount;

    if (openOverlayCount > prev) {
      window.history.pushState(OVERLAY_STATE, '');
    } else if (openOverlayCount < prev && !ignoringPopRef.current) {
      // Closed via X button or backdrop tap — pop the matching overlay entry silently.
      if (window.history.state?.dolabyOverlay) {
        ignoringPopRef.current = true;
        window.history.back();
        window.setTimeout(() => {
          ignoringPopRef.current = false;
        }, 80);
      }
    }
  }, [enabled, openOverlayCount]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const handlePopState = () => {
      if (ignoringPopRef.current || exitingRef.current) return;

      const current = stateRef.current;
      // Close topmost open popup instead of leaving the app.
      if (current.profileOpen) {
        ignoringPopRef.current = true;
        setProfileOpen(false);
        window.setTimeout(() => {
          ignoringPopRef.current = false;
        }, 60);
        return;
      }
      if (current.snapOpen) {
        ignoringPopRef.current = true;
        setSnapOpen(false);
        window.setTimeout(() => {
          ignoringPopRef.current = false;
        }, 60);
        return;
      }
      if (current.selectedItemId !== null) {
        ignoringPopRef.current = true;
        openItem(null);
        window.setTimeout(() => {
          ignoringPopRef.current = false;
        }, 60);
        return;
      }

      // If exit dialog is already open, pressing Back again dismisses it (Stay).
      if (current.exitConfirmOpen) {
        setExitConfirmOpen(false);
        window.history.pushState(GUARD_STATE, '');
        return;
      }

      // Root screen: keep the user in-app and ask for confirmation.
      window.history.pushState(GUARD_STATE, '');
      setExitConfirmOpen(true);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [enabled, openItem, setProfileOpen, setSnapOpen]);

  const cancelExit = useCallback(() => {
    setExitConfirmOpen(false);
  }, []);

  const confirmExit = useCallback(() => {
    exitingRef.current = true;
    setExitConfirmOpen(false);
    if (typeof window !== 'undefined') {
      // Attempt to exit PWA / navigate back past guard state.
      window.history.go(-2);
    }
  }, []);

  return { exitConfirmOpen, cancelExit, confirmExit };
}

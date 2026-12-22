import { AnimatePresence, motion } from 'motion/react';
import { LogOut } from 'lucide-react';
import { useUiStore } from '../store/useUiStore';

interface ExitConfirmModalProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ExitConfirmModal({ open, onCancel, onConfirm }: ExitConfirmModalProps) {
  const { t } = useUiStore();

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="exit-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          onClick={onCancel}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-5 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dolaby-exit-title"
        >
          <motion.div
            key="exit-card"
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-[28px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center shadow-[var(--shadow-dock)]"
          >
            <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-warm-soft)] text-[var(--accent-warm)]">
              <LogOut className="h-5 w-5" />
            </div>
            <h2
              id="dolaby-exit-title"
              className="text-[17px] font-bold tracking-tight text-[var(--ink-primary)]"
            >
              {t('exit.title')}
            </h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--ink-secondary)]">
              {t('exit.desc')}
            </p>
            <div className="mt-5 flex items-center gap-2.5">
              <button
                type="button"
                onClick={onCancel}
                className="flex-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] py-2.5 text-[13px] font-semibold text-[var(--ink-primary)] transition active:scale-[0.97]"
              >
                {t('exit.stay')}
              </button>
              <button
                type="button"
                onClick={onConfirm}
                className="flex-1 rounded-2xl bg-[var(--accent-primary)] py-2.5 text-[13px] font-semibold text-[var(--accent-ink)] transition active:scale-[0.97]"
              >
                {t('exit.leave')}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

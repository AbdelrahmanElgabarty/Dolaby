import { Camera, Grid2x2, Plus, Sparkles, TrendingUp } from 'lucide-react';
import { translateDynamic } from '../lib/i18n';
import { useAuthStore } from '../store/useAuthStore';
import { useUiStore } from '../store/useUiStore';
import { useWardrobeStore } from '../store/useWardrobeStore';

export function HomeView() {
  const { lang, setActiveTab, setSnapOpen, t } = useUiStore();
  const user = useAuthStore((s) => s.user);
  const { items, outfits, wearStats, gaps } = useWardrobeStore();

  const dirtyCount = items.filter((item) => item.status === 'dirty').length;
  const cleanCount = items.length - dirtyCount;
  const wearsThisWeek = wearStats?.weeklySummary?.totalWears ?? 0;
  const topUnlock = gaps?.outfitUnlocks.recommendations?.[0] ?? null;

  const firstName = (user?.name || '').trim().split(/\s+/)[0];
  const greeting =
    lang === 'ar-EG'
      ? firstName
        ? `أهلاً يا ${firstName}`
        : 'أهلاً بيك في دولابك'
      : lang === 'ar'
        ? firstName
          ? `أهلاً ${firstName}`
          : 'مرحباً بك في خزانتك'
        : firstName
          ? `Welcome back, ${firstName}`
          : 'Welcome back';

  const subtitle =
    lang === 'ar-EG'
      ? 'نظرة سريعة على دولابك النهارده.'
      : lang === 'ar'
        ? 'نظرة سريعة على خزانتك اليوم.'
        : 'A quick snapshot of your wardrobe today.';

  const stats = [
    {
      label: lang === 'ar-EG' ? 'القطع' : lang === 'ar' ? 'القطع' : 'Pieces',
      value: String(items.length),
      hint:
        dirtyCount > 0
          ? lang === 'ar-EG'
            ? `${cleanCount} نظيفة · ${dirtyCount} غسيل`
            : lang === 'ar'
              ? `${cleanCount} نظيفة · ${dirtyCount} متسخة`
              : `${cleanCount} clean · ${dirtyCount} dirty`
          : lang === 'ar-EG'
            ? 'كلها جاهزة للّبس'
            : lang === 'ar'
              ? 'الكل جاهز للّبس'
              : 'All clean & ready',
    },
    {
      label: lang === 'ar-EG' ? 'الأوتفتس' : lang === 'ar' ? 'الإطلالات' : 'Saved looks',
      value: String(outfits.length),
      hint:
        lang === 'ar-EG'
          ? 'في الاستوديو'
          : lang === 'ar'
            ? 'في الاستوديو'
            : 'In your Studio',
    },
    {
      label: lang === 'ar-EG' ? 'لبست كام مرة (7 أيام)' : lang === 'ar' ? 'مرات الارتداء (7 أيام)' : 'Wears (7d)',
      value: String(wearsThisWeek),
      hint:
        lang === 'ar-EG'
          ? 'متسجلة هذا الأسبوع'
          : lang === 'ar'
            ? 'مسجلة هذا الأسبوع'
            : 'Logged this week',
    },
    {
      label: lang === 'ar-EG' ? 'جاهزية الدولاب' : lang === 'ar' ? 'جاهزية الخزانة' : 'Readiness',
      value: gaps ? `${Math.round(gaps.coverage.coveragePercent)}%` : '—',
      hint:
        lang === 'ar-EG'
          ? 'افتح التحليلات للتفاصيل'
          : lang === 'ar'
            ? 'افتح التحليلات للمزيد'
            : 'See Insights for tips',
    },
  ];

  return (
    <section className="mx-auto flex max-w-lg flex-col gap-4 px-4 pb-28 pt-4 md:max-w-none md:px-5 lg:max-w-[1200px] lg:gap-5 lg:px-8 lg:pb-12 lg:pt-8">
      {/* Greeting */}
      <div>
        <h1 className="text-[22px] font-bold tracking-tight text-[var(--ink-primary)] lg:text-[28px]">
          {greeting}
        </h1>
        <p className="mt-0.5 text-[13px] text-[var(--ink-secondary)]">{subtitle}</p>
      </div>

      {/* Quick Stats Grid */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="card-surface flex flex-col justify-between rounded-[24px] p-4"
          >
            <p className="text-[11px] font-semibold text-[var(--ink-tertiary)]">{stat.label}</p>
            <p className="tabular-nums mt-2 text-[26px] font-bold leading-none text-[var(--ink-primary)]">
              {stat.value}
            </p>
            <p className="mt-1.5 truncate text-[11px] text-[var(--ink-secondary)]">{stat.hint}</p>
          </div>
        ))}
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-2 gap-2.5 lg:gap-4">
        <button
          type="button"
          onClick={() => setSnapOpen(true)}
          className="flex items-center justify-center gap-2 rounded-[22px] bg-[var(--accent-primary)] px-4 py-3.5 text-[13px] font-semibold text-[var(--accent-ink)]"
        >
          <Plus className="h-4 w-4" strokeWidth={2.5} />
          <span>{lang === 'ar-EG' ? 'صوّر قطعة' : lang === 'ar' ? 'إضافة قطعة' : 'Snap a piece'}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('studio')}
          className="flex items-center justify-center gap-2 rounded-[22px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5 text-[13px] font-semibold text-[var(--ink-primary)]"
        >
          <Camera className="h-4 w-4" />
          <span>{lang === 'ar-EG' ? 'اعمل أوتفت' : lang === 'ar' ? 'نسّق إطلالة' : 'Build a look'}</span>
        </button>
      </div>

      {/* Spotlight Card: Top Gap Suggestion or Starter Prompt */}
      {topUnlock ? (
        <button
          type="button"
          onClick={() => setActiveTab('insights')}
          className="card-surface flex w-full items-start gap-3 rounded-[26px] p-4 text-start lg:p-5"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-warm-soft)] text-[var(--accent-warm)]">
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--accent-warm)]">
              {lang === 'ar-EG' ? 'أذكى إضافة لدولابك' : lang === 'ar' ? 'أفضل إضافة لخزانتك' : 'Smartest next piece'}
            </p>
            <p className="mt-0.5 text-[14px] font-semibold text-[var(--ink-primary)]">
              {translateDynamic(lang, 'color', topUnlock.color)}{' '}
              {translateDynamic(lang, 'cat', topUnlock.category)}
            </p>
            <p className="mt-0.5 text-[12px] text-[var(--ink-secondary)]">
              {lang === 'ar-EG'
                ? `هتفتحلك +${topUnlock.unlockedCount} أوتفتس جديدة.`
                : lang === 'ar'
                  ? `تفتح لك +${topUnlock.unlockedCount} إطلالات جديدة.`
                  : `Unlocks +${topUnlock.unlockedCount} new outfits from pieces you own.`}
            </p>
          </div>
          <TrendingUp className="mt-1 h-4 w-4 shrink-0 text-[var(--ink-tertiary)]" />
        </button>
      ) : (
        <div className="studio-frame flex flex-col items-start gap-3 rounded-[26px] p-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--accent-warm-soft)] text-[var(--accent-warm)]">
            <Grid2x2 className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[15px] font-semibold text-[var(--ink-primary)]">
              {lang === 'ar-EG'
                ? 'ابدأ بصورة واحدة بس'
                : lang === 'ar'
                  ? 'ابدأ بصورة واحدة فقط'
                  : 'Start with your first snap'}
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--ink-secondary)]">
              {lang === 'ar-EG'
                ? 'صوّر أي تيشيرت أو بنطلون وهنرتبهولك في دولابك ونطلعلك منه أوتفتس.'
                : lang === 'ar'
                  ? 'صوّر أي قطعة لنرتبها في خزانتك ونقترح عليك إطلالات متناسقة.'
                  : 'Snap a shirt, jeans, or sneakers — Dolaby frames them cleanly and unlocks outfit ideas.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSnapOpen(true)}
            className="mt-1 inline-flex items-center gap-2 rounded-full bg-[var(--accent-primary)] px-4 py-2 text-[12px] font-semibold text-[var(--accent-ink)]"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>{t('studio.emptyHeroCta')}</span>
          </button>
        </div>
      )}
    </section>
  );
}

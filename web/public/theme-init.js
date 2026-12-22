(function () {
  try {
    var root = document.documentElement;
    var savedLang = localStorage.getItem('dolaby.lang');
    var lang = savedLang === 'ar' ? 'ar' : 'en';
    root.lang = lang;
    root.dir = lang === 'ar' ? 'rtl' : 'ltr';

    var savedTheme = localStorage.getItem('dolaby.theme') || 'system';
    var prefersDark =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
    var isDark = savedTheme === 'dark' || (savedTheme === 'system' && prefersDark);

    if (isDark) {
      root.classList.add('dark');
      root.setAttribute('data-theme', 'dark');
    } else {
      root.classList.remove('dark');
      root.setAttribute('data-theme', 'light');
    }

    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', isDark ? '#0F0E0D' : '#F7F5F0');
    }
  } catch (_err) {
    // Keep defaults if storage is restricted.
  }
})();

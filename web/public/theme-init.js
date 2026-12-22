(function () {
  try {
    var root = document.documentElement;
    var savedLang = localStorage.getItem('dolaby.lang');
    var lang = savedLang === 'ar-EG' ? 'ar-EG' : savedLang === 'ar' ? 'ar' : 'en';
    root.lang = lang;
    root.dir = lang === 'ar' || lang === 'ar-EG' ? 'rtl' : 'ltr';

    var savedTheme = localStorage.getItem('dolaby.theme') || 'system';
    var prefersDark =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
    var isDark = savedTheme === 'dark' || (savedTheme === 'system' && prefersDark);

    var bg = isDark ? '#12100E' : '#FAF8F5';
    root.style.backgroundColor = bg;
    root.style.colorScheme = isDark ? 'dark' : 'light';

    if (isDark) {
      root.classList.add('dark');
      root.setAttribute('data-theme', 'dark');
    } else {
      root.classList.remove('dark');
      root.setAttribute('data-theme', 'light');
    }

    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) {
      metas[i].setAttribute('content', bg);
    }
  } catch (_err) {
    // Keep defaults if storage is restricted.
  }
})();

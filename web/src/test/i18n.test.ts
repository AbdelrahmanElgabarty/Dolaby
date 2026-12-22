import { describe, expect, it, beforeEach } from 'vitest';
import {
  AR,
  EN,
  applyLangToDom,
  readStoredLang,
  translate,
  translateDynamic,
  type TranslationKey,
} from '../lib/i18n';
import { useUiStore } from '../store/useUiStore';

describe('i18n bilingual en/ar & RTL/LTR switching', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
    useUiStore.getState().setLang('en');
  });

  it('keeps complete key parity between English and Arabic dictionaries', () => {
    const enKeys = Object.keys(EN).sort();
    const arKeys = Object.keys(AR).sort();
    expect(arKeys).toEqual(enKeys);
    for (const key of enKeys as TranslationKey[]) {
      expect(AR[key].trim().length).toBeGreaterThan(0);
    }
  });

  it('switches <html lang dir> between LTR (en) and RTL (ar) and persists only preference', () => {
    applyLangToDom('ar');
    expect(document.documentElement.lang).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');
    expect(readStoredLang()).toBe('ar');

    useUiStore.getState().setLang('ar');
    expect(useUiStore.getState().lang).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');

    useUiStore.getState().toggleLang();
    expect(useUiStore.getState().lang).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
    expect(readStoredLang()).toBe('en');
  });

  it('interpolates outfit-unlock recommendations natively in both languages', () => {
    expect(translate('en', 'insights.unlockBadge', { count: 9 })).toBe('+9 outfits unlocked');
    expect(translate('ar', 'insights.unlockBadge', { count: 9 })).toBe('+9 أطقم جديدة');
    expect(translateDynamic('ar', 'color', 'navy')).toBe('كحلي');
    expect(translateDynamic('ar', 'cat', 'chinos')).toBe('شينو');
    expect(translateDynamic('en', 'season', 'autumn')).toBe('Autumn');
  });
});

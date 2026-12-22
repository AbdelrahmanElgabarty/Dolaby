import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BottomDock } from '../components/BottomDock';
import { useUiStore } from '../store/useUiStore';

describe('Reformed navigation dock (no laundry/ironing/chores)', () => {
  beforeEach(() => {
    useUiStore.getState().setLang('en');
    useUiStore.getState().setActiveTab('studio');
  });

  it('renders Studio, Closet, Snap, Insights, and Profile without any chore tabs', () => {
    render(<BottomDock />);
    expect(screen.getByText('Studio')).toBeInTheDocument();
    expect(screen.getByText('Closet')).toBeInTheDocument();
    expect(screen.getByText('Snap')).toBeInTheDocument();
    expect(screen.getByText('Insights')).toBeInTheDocument();
    expect(screen.getByText('Profile')).toBeInTheDocument();

    const text = document.body.textContent?.toLowerCase() ?? '';
    expect(text).not.toContain('laundry');
    expect(text).not.toContain('ironing');
    expect(text).not.toContain('chore');
    expect(text).not.toContain('recurring');
  });

  it('renders Arabic labels cleanly when switched to ar', () => {
    useUiStore.getState().setLang('ar');
    render(<BottomDock />);
    expect(screen.getByText('الاستوديو')).toBeInTheDocument();
    expect(screen.getByText('الخزانة')).toBeInTheDocument();
    expect(screen.getByText('تصوير')).toBeInTheDocument();
    expect(screen.getByText('التحليلات')).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
  });
});

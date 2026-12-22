import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DesktopRail } from '../components/DesktopRail';
import { BottomDock } from '../components/BottomDock';
import { ClosetView } from '../components/ClosetView';
import { SnapOnboardingSheet } from '../components/SnapOnboardingSheet';
import { StudioView } from '../components/StudioView';
import { filterAcceptedImageFiles } from '../lib/imageCompress';
import { useUiStore } from '../store/useUiStore';
import { useWardrobeStore } from '../store/useWardrobeStore';
import type { Item } from '../lib/types';

function mockDesktopMatchMedia(isDesktop: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: query.includes('min-width: 1024px') ? isDesktop : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

const sampleItems: Item[] = [
  {
    id: 1,
    userId: 1,
    name: 'Crisp White Oxford',
    category: 'shirt',
    color: 'white',
    season: 'All Season',
    fabric: 'cotton',
    status: 'clean',
    isArchived: false,
    brand: 'Uniqlo',
    purchasePrice: 40,
    photoStatus: 'ready',
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 2,
    userId: 1,
    name: 'Navy Wool Trousers',
    category: 'trousers',
    color: 'navy',
    season: 'Autumn',
    fabric: 'wool',
    status: 'clean',
    isArchived: false,
    brand: 'COS',
    purchasePrice: 120,
    photoStatus: 'ready',
    createdAt: '2026-01-02T00:00:00Z',
  },
  {
    id: 3,
    userId: 1,
    name: 'Sky Linen Shirt',
    category: 'shirt',
    color: 'blue',
    season: 'Summer',
    fabric: 'linen',
    status: 'clean',
    isArchived: false,
    brand: 'Zara',
    purchasePrice: 50,
    photoStatus: 'ready',
    createdAt: '2026-01-03T00:00:00Z',
  },
];

describe('M4.5 Desktop UI/UX refinement', () => {
  beforeEach(() => {
    mockDesktopMatchMedia(true);
    useUiStore.getState().setLang('en');
    useUiStore.getState().setActiveTab('studio');
    useUiStore.getState().openItem(null);
    useUiStore.getState().setSnapOpen(false);
    useWardrobeStore.setState({
      items: sampleItems,
      archivedItems: [],
      outfits: [],
      wearLogs: [],
      suggestions: [],
    });
  });

  afterEach(() => {
    mockDesktopMatchMedia(false);
  });

  it('renders DesktopRail with logical start-side placement, primary CTA, and zero chore tabs', () => {
    render(
      <>
        <DesktopRail />
        <BottomDock />
      </>
    );

    const rail = screen.getByLabelText('Desktop navigation rail');
    expect(rail.className).toContain('start-0');
    expect(rail.className).toContain('border-e');
    expect(rail.className).toContain('lg:flex');

    const mobileDock = screen.getByLabelText('Primary navigation');
    expect(mobileDock.className).toContain('lg:hidden');

    expect(screen.getByText('Add / Snap')).toBeInTheDocument();
    expect(screen.getByText('Dolaby')).toBeInTheDocument();

    const text = document.body.textContent?.toLowerCase() ?? '';
    expect(text).not.toContain('laundry');
    expect(text).not.toContain('ironing');
    expect(text).not.toContain('chore');
    expect(text).not.toContain('recurring');
  });

  it('mirrors DesktopRail cleanly in Arabic RTL mode', () => {
    useUiStore.getState().setLang('ar');
    render(<DesktopRail />);

    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('ar');
    expect(screen.getByText('دولابي')).toBeInTheDocument();
    expect(screen.getByText('إضافة / تصوير')).toBeInTheDocument();
    expect(screen.getByText('الاستوديو')).toBeInTheDocument();
    expect(screen.getByText('الخزانة')).toBeInTheDocument();
    expect(screen.getByText('التحليلات')).toBeInTheDocument();
  });

  it('filters accepted JPEG/PNG/WebP files for batch drag-and-drop upload', () => {
    const validJpg = new File(['jpg'], 'shirt.jpg', { type: 'image/jpeg' });
    const validPng = new File(['png'], 'pants.png', { type: 'image/png' });
    const validWebp = new File(['webp'], 'shoes.webp', { type: 'image/webp' });
    const validFallback = new File(['raw'], 'coat.JPG', { type: '' });
    const invalidPdf = new File(['pdf'], 'receipt.pdf', { type: 'application/pdf' });
    const invalidSvg = new File(['svg'], 'icon.svg', { type: 'image/svg+xml' });

    const result = filterAcceptedImageFiles([
      validJpg,
      validPng,
      validWebp,
      validFallback,
      invalidPdf,
      invalidSvg,
    ]);

    expect(result.accepted).toEqual([validJpg, validPng, validWebp, validFallback]);
    expect(result.rejectedCount).toBe(2);
  });

  it('clears selectedItemId when switching tabs so Closet inspector does not leak', () => {
    useUiStore.getState().setActiveTab('closet');
    useUiStore.getState().openItem(2);
    expect(useUiStore.getState().selectedItemId).toBe(2);

    useUiStore.getState().setActiveTab('studio');
    expect(useUiStore.getState().selectedItemId).toBeNull();
  });

  it('renders docked end-side Item Inspector inside ClosetView on desktop when an item is selected', () => {
    useUiStore.getState().setActiveTab('closet');
    useUiStore.getState().openItem(1);

    render(<ClosetView />);

    const inspector = screen.getByLabelText('Piece Inspector');
    expect(inspector).toBeInTheDocument();
    expect(screen.getByText('Crisp White Oxford')).toBeInTheDocument();
    expect(screen.getByText('Cost / wear')).toBeInTheDocument();
    expect(screen.getByText('Archive')).toBeInTheDocument();
  });

  it('renders desktop batch drag-and-drop dropzone inside SnapOnboardingSheet modal', () => {
    useUiStore.getState().setSnapOpen(true);

    render(<SnapOnboardingSheet />);

    expect(screen.getByRole('dialog', { name: 'Batch Snap Studio' })).toBeInTheDocument();
    expect(screen.getByTestId('snap-dropzone')).toBeInTheDocument();
    expect(screen.getByText('Drop garment photos here')).toBeInTheDocument();
    expect(screen.getByText('Choose Files')).toBeInTheDocument();
  });

  it('renders desktop Quick Slot Picker in StudioView and swaps pieces onto the live canvas', () => {
    render(<StudioView />);

    expect(screen.getByText('Quick Slot Picker')).toBeInTheDocument();
    const skyButtons = screen.getAllByRole('button', { name: 'Sky Linen Shirt' });
    const desktopPickerButton = skyButtons.find((btn) => btn.hasAttribute('aria-pressed'));
    expect(desktopPickerButton).toBeDefined();
    expect(desktopPickerButton).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(desktopPickerButton!);
    expect(desktopPickerButton).toHaveAttribute('aria-pressed', 'true');
  });
});

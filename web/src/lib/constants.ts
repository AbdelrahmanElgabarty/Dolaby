import type { Occasion, OutfitSlot, Season } from './types';

export const OUTFIT_SLOTS: readonly OutfitSlot[] = [
  'top',
  'bottom',
  'full',
  'outerwear',
  'shoes',
  'accessory',
];

export const STUDIO_CANVAS_SLOTS: readonly OutfitSlot[] = [
  'top',
  'bottom',
  'outerwear',
  'shoes',
];

export const OCCASIONS: readonly Occasion[] = ['casual', 'work', 'formal', 'sport'];
export const SEASONS: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];
export const ITEM_SEASONS = ['All Season', 'Spring', 'Summer', 'Autumn', 'Winter'] as const;

export const QUICK_CATEGORIES = [
  'shirt',
  't shirt',
  'blouse',
  'sweater',
  'hoodie',
  'jeans',
  'trousers',
  'chinos',
  'skirt',
  'shorts',
  'sweatpants',
  'leggings',
  'dress',
  'suit',
  'blazer',
  'jacket',
  'coat',
  'sneakers',
  'dress shoes',
  'loafers',
  'heels',
  'boots',
  'sandals',
  'accessory',
] as const;

export const QUICK_COLORS = [
  'black',
  'white',
  'grey',
  'navy',
  'beige',
  'brown',
  'blue',
  'green',
  'red',
  'orange',
  'yellow',
  'pink',
  'purple',
] as const;

export const QUICK_FABRICS = [
  'cotton',
  'linen',
  'wool',
  'denim',
  'leather',
  'silk',
  'polyester',
  'cashmere',
  'knit',
] as const;

export const ITEM_CONDITIONS = [
  'new',
  'excellent',
  'good',
  'fair',
  'worn',
] as const;

const CATEGORY_TO_SLOT: Record<string, OutfitSlot> = {
  top: 'top',
  't shirt': 'top',
  tshirt: 'top',
  tee: 'top',
  shirt: 'top',
  blouse: 'top',
  sweater: 'top',
  jumper: 'top',
  hoodie: 'top',
  bottom: 'bottom',
  jeans: 'bottom',
  trousers: 'bottom',
  pants: 'bottom',
  chinos: 'bottom',
  skirt: 'bottom',
  shorts: 'bottom',
  sweatpants: 'bottom',
  joggers: 'bottom',
  leggings: 'bottom',
  dress: 'full',
  suit: 'full',
  blazer: 'outerwear',
  jacket: 'outerwear',
  coat: 'outerwear',
  shoes: 'shoes',
  sneakers: 'shoes',
  trainers: 'shoes',
  'dress shoes': 'shoes',
  loafers: 'shoes',
  heels: 'shoes',
  boots: 'shoes',
  sandals: 'shoes',
  accessory: 'accessory',
  accessories: 'accessory',
};

function clean(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
}

export function getSlotOfCategory(category: string): OutfitSlot {
  const key = clean(category);
  if (key in CATEGORY_TO_SLOT) return CATEGORY_TO_SLOT[key];
  const singular = key.replace(/s$/, '');
  return CATEGORY_TO_SLOT[singular] ?? 'top';
}

export const COLOR_SWATCHES: Record<string, string> = {
  black: '#1E1D1B',
  white: '#F6F4EF',
  grey: '#8C8984',
  gray: '#8C8984',
  navy: '#1F314D',
  'navy blue': '#1F314D',
  denim: '#3B587E',
  beige: '#D5C3A6',
  cream: '#EDE3CF',
  tan: '#C3A27C',
  khaki: '#B6A883',
  brown: '#6B4A35',
  blue: '#3D6FA5',
  'light blue': '#7FA9D6',
  teal: '#2D7F85',
  turquoise: '#3CA4A8',
  green: '#3E7254',
  olive: '#687344',
  red: '#A93A32',
  burgundy: '#6E2632',
  maroon: '#68242C',
  orange: '#D06B37',
  yellow: '#D9AE43',
  pink: '#D98CA3',
  purple: '#6B4E8A',
  lilac: '#A992C6',
};

export function getColorHex(color: string): string {
  const key = clean(color);
  if (key in COLOR_SWATCHES) return COLOR_SWATCHES[key];
  const lastWord = key.split(' ').pop() ?? key;
  return COLOR_SWATCHES[lastWord] ?? '#9E978D';
}

export function currentSeasonKey(date: Date = new Date()): Season {
  const month = date.getMonth();
  if (month >= 2 && month <= 4) return 'spring';
  if (month >= 5 && month <= 7) return 'summer';
  if (month >= 8 && month <= 10) return 'autumn';
  return 'winter';
}

export function todayDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isLightSwatch(hex: string): boolean {
  const normalized = hex.replace('#', '');
  if (normalized.length !== 6) return false;
  const r = parseInt(normalized.slice(0, 2), 16);
  const g = parseInt(normalized.slice(2, 4), 16);
  const b = parseInt(normalized.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 205;
}

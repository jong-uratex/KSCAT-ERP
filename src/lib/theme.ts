import type { SystemSettings } from '../types/erp';

export type ThemePresetKey =
  | 'terracotta'
  | 'cobalt'
  | 'emerald'
  | 'indigo'
  | 'teal'
  | 'crimson'
  | 'amber'
  | 'graphite'
  | 'custom';

export type ThemeSurfaceKey = 'zinc' | 'slate' | 'stone';
export type ThemeModeKey = 'light' | 'dark' | 'system';

export type ColorScale = {
  50: string;
  100: string;
  200: string;
  300: string;
  400: string;
  500: string;
  600: string;
  700: string;
  800: string;
  900: string;
  950: string;
};

export interface ThemePresetDefinition {
  key: Exclude<ThemePresetKey, 'custom'>;
  name: string;
  description: string;
  primaryHex: string;
  scale: ColorScale;
}

export const ERP_THEME_PRESETS: ThemePresetDefinition[] = [
  {
    key: 'terracotta',
    name: 'Terracotta',
    description: 'Warm burnt orange industrial accent',
    primaryHex: '#c2410c',
    scale: {
      50: '#fff7ed',
      100: '#ffedd5',
      200: '#fed7aa',
      300: '#fdba74',
      400: '#fb923c',
      500: '#f97316',
      600: '#ea580c',
      700: '#c2410c',
      800: '#9a3412',
      900: '#7c2d12',
      950: '#431407',
    },
  },
  {
    key: 'cobalt',
    name: 'Cobalt Blue',
    description: 'Crisp corporate enterprise blue',
    primaryHex: '#1d4ed8',
    scale: {
      50: '#eff6ff',
      100: '#dbeafe',
      200: '#bfdbfe',
      300: '#93c5fd',
      400: '#60a5fa',
      500: '#3b82f6',
      600: '#2563eb',
      700: '#1d4ed8',
      800: '#1e40af',
      900: '#1e3a8a',
      950: '#172554',
    },
  },
  {
    key: 'emerald',
    name: 'Forest Emerald',
    description: 'Balanced financial green accent',
    primaryHex: '#047857',
    scale: {
      50: '#ecfdf5',
      100: '#d1fae5',
      200: '#a7f3d0',
      300: '#6ee7b7',
      400: '#34d399',
      500: '#10b981',
      600: '#059669',
      700: '#047857',
      800: '#065f46',
      900: '#064e3b',
      950: '#022c22',
    },
  },
  {
    key: 'indigo',
    name: 'Royal Indigo',
    description: 'Modern executive slate-indigo',
    primaryHex: '#4338ca',
    scale: {
      50: '#eef2ff',
      100: '#e0e7ff',
      200: '#c7d2fe',
      300: '#a5b4fc',
      400: '#818cf8',
      500: '#6366f1',
      600: '#4f46e5',
      700: '#4338ca',
      800: '#3730a3',
      900: '#312e81',
      950: '#1e1b4b',
    },
  },
  {
    key: 'teal',
    name: 'Ocean Teal',
    description: 'Calm technical cyan-teal',
    primaryHex: '#0f766e',
    scale: {
      50: '#f0fdfa',
      100: '#ccfbf1',
      200: '#99f6e4',
      300: '#5eead4',
      400: '#2dd4bf',
      500: '#14b8a6',
      600: '#0d9488',
      700: '#0f766e',
      800: '#115e59',
      900: '#134e4a',
      950: '#042f2e',
    },
  },
  {
    key: 'crimson',
    name: 'Ruby Crimson',
    description: 'High-contrast burgundy rose',
    primaryHex: '#be123c',
    scale: {
      50: '#fff1f2',
      100: '#ffe4e6',
      200: '#fecdd3',
      300: '#fda4af',
      400: '#fb7185',
      500: '#f43f5e',
      600: '#e11d48',
      700: '#be123c',
      800: '#9f1239',
      900: '#881337',
      950: '#4c0519',
    },
  },
  {
    key: 'amber',
    name: 'Saffron Gold',
    description: 'Rich ochre and amber warmth',
    primaryHex: '#b45309',
    scale: {
      50: '#fffbeb',
      100: '#fef3c7',
      200: '#fde68a',
      300: '#fcd34d',
      400: '#fbbf24',
      500: '#f59e0b',
      600: '#d97706',
      700: '#b45309',
      800: '#92400e',
      900: '#78350f',
      950: '#451a03',
    },
  },
  {
    key: 'graphite',
    name: 'Graphite',
    description: 'Minimal monochrome charcoal',
    primaryHex: '#27272a',
    scale: {
      50: '#fafafa',
      100: '#f4f4f5',
      200: '#e4e4e7',
      300: '#d4d4d8',
      400: '#d4d4d8',
      500: '#a1a1aa',
      600: '#52525b',
      700: '#27272a',
      800: '#18181b',
      900: '#18181b',
      950: '#27272a',
    },
  },
];

export const ERP_SURFACE_PALETTES: Record<
  ThemeSurfaceKey,
  { name: string; description: string; previewBg: string; previewCard: string; scale: ColorScale }
> = {
  zinc: {
    name: 'Neutral Zinc',
    description: 'Clean pure architectural neutral',
    previewBg: '#fafafa',
    previewCard: '#ffffff',
    scale: {
      50: '#fafafa',
      100: '#f4f4f5',
      200: '#e4e4e7',
      300: '#d4d4d8',
      400: '#a1a1aa',
      500: '#71717a',
      600: '#52525b',
      700: '#3f3f46',
      800: '#27272a',
      900: '#18181b',
      950: '#09090b',
    },
  },
  slate: {
    name: 'Cool Slate',
    description: 'Crisp blue-tinted SaaS canvas',
    previewBg: '#f8fafc',
    previewCard: '#ffffff',
    scale: {
      50: '#f8fafc',
      100: '#f1f5f9',
      200: '#e2e8f0',
      300: '#cbd5e1',
      400: '#94a3b8',
      500: '#64748b',
      600: '#475569',
      700: '#334155',
      800: '#1e293b',
      900: '#0f172a',
      950: '#020617',
    },
  },
  stone: {
    name: 'Warm Stone',
    description: 'Soft sand & alabaster warmth',
    previewBg: '#fafaf9',
    previewCard: '#ffffff',
    scale: {
      50: '#fafaf9',
      100: '#f5f5f4',
      200: '#e7e5e4',
      300: '#d6d3d1',
      400: '#a8a29e',
      500: '#78716c',
      600: '#57534e',
      700: '#44403c',
      800: '#292524',
      900: '#1c1917',
      950: '#0c0a09',
    },
  },
};

export function normalizeHex(raw?: string | null, fallback = '#c2410c'): string {
  const clean = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toLowerCase();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean.toLowerCase()}`;
  return fallback;
}

export function hexToRgbTuple(hex?: string | null): [number, number, number] {
  const clean = normalizeHex(hex).slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function mixRgb(
  base: [number, number, number],
  target: [number, number, number],
  weight: number
): string {
  return rgbToHex(
    base[0] * (1 - weight) + target[0] * weight,
    base[1] * (1 - weight) + target[1] * weight,
    base[2] * (1 - weight) + target[2] * weight
  );
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const toLinear = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function buildScaleFromHex(rawHex: string): ColorScale {
  const hex = normalizeHex(rawHex);
  const rgb = hexToRgbTuple(hex);
  const white: [number, number, number] = [255, 255, 255];
  const black: [number, number, number] = [10, 10, 14];

  // Ensure -700 button background always passes readable contrast with white text
  const lum = relativeLuminance(rgb);
  const shade700 = lum > 0.28 ? mixRgb(rgb, black, 0.32) : hex;
  const rgb700 = hexToRgbTuple(shade700);

  return {
    50: mixRgb(rgb, white, 0.93),
    100: mixRgb(rgb, white, 0.85),
    200: mixRgb(rgb, white, 0.7),
    300: mixRgb(rgb, white, 0.48),
    400: mixRgb(rgb, white, 0.34),
    500: mixRgb(rgb, white, 0.16),
    600: lum > 0.35 ? mixRgb(rgb, black, 0.16) : mixRgb(rgb, white, 0.06),
    700: shade700,
    800: mixRgb(rgb700, black, 0.22),
    900: mixRgb(rgb700, black, 0.38),
    950: mixRgb(rgb700, black, 0.62),
  };
}

export function resolveThemeAccentScale(presetKey?: string | null, customHex?: string | null): {
  preset: ThemePresetKey;
  primaryHex: string;
  scale: ColorScale;
} {
  const matched = ERP_THEME_PRESETS.find((p) => p.key === presetKey);
  if (matched) {
    return {
      preset: matched.key,
      primaryHex: matched.primaryHex,
      scale: matched.scale,
    };
  }
  const normalized = normalizeHex(customHex);
  return {
    preset: 'custom',
    primaryHex: normalized,
    scale: buildScaleFromHex(normalized),
  };
}

export function resolveSystemDarkPreference(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveThemeModeToDark(mode?: string | null): boolean {
  if (mode === 'dark') return true;
  if (mode === 'system') return resolveSystemDarkPreference();
  return false;
}

export function applyErpThemeToDocument(
  settings?: Partial<SystemSettings> | null,
  options?: { applyColorMode?: boolean }
): { primaryHex: string; chartHex: string; darkMode?: boolean } {
  const resolvedAccent = resolveThemeAccentScale(
    settings?.theme_preset ?? 'terracotta',
    settings?.theme_accent ?? '#c2410c'
  );
  const surfaceKey = (
    settings?.theme_surface && settings.theme_surface in ERP_SURFACE_PALETTES
      ? settings.theme_surface
      : 'zinc'
  ) as ThemeSurfaceKey;
  const surfaceScale = ERP_SURFACE_PALETTES[surfaceKey].scale;

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    (Object.keys(resolvedAccent.scale) as unknown as Array<keyof ColorScale>).forEach((step) => {
      root.style.setProperty(`--erp-accent-${step}`, resolvedAccent.scale[step]);
    });
    (Object.keys(surfaceScale) as unknown as Array<keyof ColorScale>).forEach((step) => {
      root.style.setProperty(`--erp-surface-${step}`, surfaceScale[step]);
    });
    root.style.setProperty('--erp-accent-hex', resolvedAccent.scale[600]);
    root.style.setProperty('--erp-accent-primary', resolvedAccent.scale[700]);
  }

  let nextDark: boolean | undefined;
  if (options?.applyColorMode && settings?.theme_mode) {
    nextDark = resolveThemeModeToDark(settings.theme_mode);
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', nextDark);
    }
  }

  return {
    primaryHex: resolvedAccent.scale[700],
    chartHex: resolvedAccent.scale[600],
    darkMode: nextDark,
  };
}

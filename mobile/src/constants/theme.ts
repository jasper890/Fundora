import { Platform, useColorScheme } from 'react-native';

import type { Tone } from '@/lib/format/status';

// Light values are the Figma variables (color/*). Figma has no dark theme: dark keeps the same
// evergreen and lime identity at AA contrast. `primary` and `card*` are identical in both.
const shared = {
  primary: '#b4ed45',
  onPrimary: '#14251d',
  cardGradient: 'linear-gradient(90deg, #205c41 0%, #103e2b 43%, #0a281d 100%)',
  cardFallback: '#103e2b',
  cardLine: '#2b8058',
  onDark: '#f3fbef',
  quietDark: '#ccedd3',
} as const;

export const Colors = {
  light: {
    ...shared,
    background: '#faf8f2',
    surface: '#fffdf8',
    text: '#14251d',
    textSecondary: '#4c5c52',
    line: '#e0e6db',
    accent: '#103e2b',
    onAccent: '#ffffff',
    accentSoft: '#e4f3e6',
    coral: '#9a4a12',
    coralSoft: '#fff0e7',
    danger: '#a3261b',
    dangerSoft: '#fce9e6',
    warningSoft: '#fff3d1',
    warning: '#6f4b00',
  },
  dark: {
    ...shared,
    background: '#0e1a14',
    surface: '#15241c',
    text: '#eef5ea',
    textSecondary: '#a7b9ac',
    line: '#2a3d31',
    accent: '#b9e8c4',
    onAccent: '#0e1a14',
    accentSoft: '#1d3427',
    coral: '#f7a07a',
    coralSoft: '#3a2a22',
    danger: '#ff9c90',
    dangerSoft: '#3d1f1b',
    warningSoft: '#3a3018',
    warning: '#f2ce72',
  },
} as const;

export type Palette = (typeof Colors)['light' | 'dark'];

export function useTheme(): Palette {
  return Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
}

export function toneColors(theme: Palette, tone: Tone): { fg: string; bg: string } {
  switch (tone) {
    case 'success':
    case 'progress':
      return { fg: theme.accent, bg: theme.accentSoft };
    case 'danger':
      return { fg: theme.danger, bg: theme.dangerSoft };
    case 'warning':
      return { fg: theme.warning, bg: theme.warningSoft };
    default:
      return { fg: theme.textSecondary, bg: theme.line };
  }
}

export const Spacing = { one: 4, two: 8, three: 12, four: 16, page: 20, five: 24, six: 32 } as const;
export const Radius = { small: 12, button: 16, card: 20 } as const;

/** Figma text styles (Fundora/*). Android's system font is Roboto, so no font files are bundled. */
export const Type = {
  amount: { fontSize: 36, lineHeight: 40, fontWeight: '700' },
  title: { fontSize: 24, lineHeight: 32, fontWeight: '700' },
  section: { fontSize: 20, lineHeight: 28, fontWeight: '700' },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  meta: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
} as const;

export const Fonts = Platform.select({
  ios: { mono: 'ui-monospace' },
  default: { mono: 'monospace' },
});

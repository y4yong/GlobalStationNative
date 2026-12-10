export type ColorScheme = 'light' | 'dark';

const LIGHT_COLORS = {
  bg: '#f5f7f6',
  cardBg: '#ffffff',
  cardBorder: '#e1e8e4',
  cyan: '#176f5a',
  cyanDark: '#245f50',
  cyanSoft: '#e8f3ee',
  gold: '#946318',
  goldSoft: '#fff3d9',
  green: '#24734e',
  greenSoft: '#e7f4eb',
  greenBtn: '#176f5a',
  danger: '#a33c45',
  dangerSoft: '#fbecee',
  violet: '#7658d8',
  violetSoft: '#eee9ff',
  textLight: '#1d2d27',
  textMuted: '#52635b',
  textDim: '#708078',
} as const;

const DARK_COLORS = {
  bg: '#080d1b',
  cardBg: 'rgba(19, 31, 54, 0.78)',
  cardBorder: 'rgba(136, 174, 224, 0.22)',
  cyan: '#62e9ff',
  cyanDark: '#28b8d4',
  cyanSoft: 'rgba(38, 184, 220, 0.15)',
  gold: '#ffc83d',
  goldSoft: '#49391b',
  green: '#3bd6a1',
  greenSoft: '#153b35',
  greenBtn: '#128d7a',
  danger: '#ff7f8b',
  dangerSoft: '#452531',
  violet: '#a38aff',
  violetSoft: 'rgba(145, 117, 255, 0.16)',
  textLight: '#f2f6fc',
  textMuted: '#b0bdce',
  textDim: '#8293aa',
} as const;

export type ColorPalette = { [Key in keyof typeof LIGHT_COLORS]: string };

export let COLORS: ColorPalette = DARK_COLORS;

export function setColorScheme(scheme: ColorScheme): void {
  COLORS = scheme === 'dark' ? DARK_COLORS : LIGHT_COLORS;
}

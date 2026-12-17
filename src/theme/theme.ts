/**
 * Every colour, type size, spacing step and component size in the app.
 *
 * Screens and components read from here and never write a hex value or a font size
 * of their own. When Sonjog supplies its brand colours, `accent` and `accentSoft`
 * change here and nowhere else.
 *
 * The palette is deliberately neutral (a zinc grey scale and a slate accent) and
 * belongs to no other company's brand. Contrast ratios below are against white.
 */
import type { TextStyle } from 'react-native';

export const colors = {
  background: '#FFFFFF',
  /** Dial key circle, chips. */
  surface: '#F4F4F5',
  /** Dial key while pressed. Clearly darker, so a press is visible in sunlight. */
  surfacePressed: '#E4E4E7',
  /** Lines and the demo section's border. */
  border: '#D4D4D8',

  /** Number, digits, headings. 17.7:1. */
  textPrimary: '#18181B',
  /** Status line, labels. 7.7:1. */
  textSecondary: '#52525B',
  /** Placeholder, demo tool text. 4.8:1. */
  textMuted: '#71717A',
  textOnColor: '#FFFFFF',

  /**
   * Placeholder accent until Sonjog's brand colour arrives. 7.6:1.
   * Swap this and `accentSoft` together.
   */
  accent: '#475569',
  /** Tinted background behind accent content, e.g. the avatar circle. */
  accentSoft: '#E2E8F0',
  /** Primary button (Sign in) while pressed. */
  accentPressed: '#334155',

  /** Call button. White icon on it: 3.3:1 (icons need 3:1). */
  callGreen: '#16A34A',
  callGreenPressed: '#15803D',
  /** Hang-up button. 4.8:1. */
  hangUpRed: '#DC2626',
  hangUpRedPressed: '#B91C1C',
  /** A call button that cannot be pressed. */
  disabled: '#D4D4D8',

  /** Registration indicator dots. Always shown with a word, never colour alone. */
  statusOk: '#16A34A',
  statusWarn: '#D97706',
  statusError: '#DC2626',
  statusOff: '#A1A1AA',

  /**
   * In-call toggles (mute, speaker). "On" is an inverted, filled circle, not a shade
   * of "off": a glance must tell muted from unmuted. Icon on it: 17.7:1.
   */
  toggleOff: '#F4F4F5',
  toggleOffPressed: '#E4E4E7',
  toggleOn: '#18181B',
  toggleOnPressed: '#3F3F46',

  /** Demo section background: muted, so it never reads as part of the product. */
  demoSurface: '#FAFAFA',
  /** Dims the screen behind a bottom sheet. */
  scrim: 'rgba(0, 0, 0, 0.32)',
} as const;

/** Spacing scale, multiples of 4 dp. */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

/** Opacity of a control that exists but cannot be used yet. */
export const disabledOpacity = 0.4;

export const radius = {
  sm: 8,
  /** Top corners of a bottom sheet. */
  sheet: 16,
  pill: 999,
} as const;

/** Sizes of interactive elements, in dp. Google's minimum touch target is 48 dp. */
export const sizes = {
  appBarHeight: 56,
  /** Dial key diameter. Large on purpose: older users, outdoors. */
  dialKey: 80,
  /** On narrow phones keys shrink to fit, but never below this. */
  dialKeyMin: 72,
  dialKeyGapX: 24,
  dialKeyGapY: 14,
  /** Fixed height of the number display, so the keypad never moves while typing. */
  numberDisplayHeight: 96,
  /** Call and hang-up buttons. */
  actionButton: 72,
  actionIcon: 32,
  /** Backspace button. */
  secondaryButton: 56,
  secondaryIcon: 28,
  /** Mute and speaker toggles. */
  toggleButton: 64,
  toggleIcon: 28,
  /** Icon inside the "Muted" badge. */
  badgeIcon: 16,
  avatar: 112,
  avatarIcon: 56,
  statusDot: 10,
  /** Icon-only buttons in an app bar (back, call settings): the 48 dp touch target. */
  iconButton: 48,
  iconButtonIcon: 24,
  /** Status icon on a call-settings row. */
  statusIcon: 24,
  /** Pill buttons such as "Turn on". */
  pillButtonHeight: 40,
  /** Text fields and the full-width primary button (sign-in). */
  inputHeight: 52,
  primaryButtonHeight: 52,
} as const;

const tabular: TextStyle['fontVariant'] = ['tabular-nums'];

/** Type scale. System font (Roboto on Android). */
export const typography = {
  numberDisplay: { fontSize: 36, lineHeight: 44, fontWeight: '400', fontVariant: tabular },
  /** Smallest the number display shrinks to before it starts trimming from the front. */
  numberDisplayMin: { fontSize: 24 },
  numberPlaceholder: { fontSize: 20, lineHeight: 28, fontWeight: '400' },
  keyDigit: { fontSize: 32, lineHeight: 38, fontWeight: '400' },
  keySub: { fontSize: 14, lineHeight: 16, fontWeight: '500' },
  callNumber: { fontSize: 30, lineHeight: 36, fontWeight: '600', fontVariant: tabular },
  title: { fontSize: 20, lineHeight: 28, fontWeight: '600' },
  status: { fontSize: 18, lineHeight: 24, fontWeight: '400' },
  timer: { fontSize: 20, lineHeight: 28, fontWeight: '500', fontVariant: tabular },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
} as const satisfies Record<string, TextStyle>;

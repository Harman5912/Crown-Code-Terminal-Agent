/**
 * Crown Code Theme System
 *
 * A centralized theme providing consistent colors across all components.
 * Red is the accent/identity color. White provides clarity.
 */

export interface ThemeColors {
  background: {
    primary: string;
    secondary: string;
    panel: string;
    hover: string;
  };
  text: {
    primary: string;
    secondary: string;
    muted: string;
  };
  accent: {
    primary: string;
    bright: string;
    dark: string;
    soft: string;
  };
  status: {
    success: string;
    warning: string;
    error: string;
    info: string;
  };
  border: {
    primary: string;
    muted: string;
  };
  diff: {
    added: string;
    removed: string;
    addedBg: string;
    removedBg: string;
  };
}

export const theme: ThemeColors = {
  background: {
    primary: '#0B0B0D',
    secondary: '#111114',
    panel: '#17171B',
    hover: '#202026',
  },
  text: {
    primary: '#F5F5F5',
    secondary: '#C7C7CC',
    muted: '#85858D',
  },
  accent: {
    primary: '#E11D48',   // Crown red
    bright: '#F43F5E',    // Lighter crown red
    dark: '#9F1239',      // Darker crown red
    soft: '#FB7185',      // Soft crown red
  },
  status: {
    success: '#55D187',
    warning: '#FFCC66',
    error: '#FF453A',
    info: '#7FB3FF',
  },
  border: {
    primary: '#2A2A30',
    muted: '#1E1E24',
  },
  diff: {
    added: '#55D187',
    removed: '#FF453A',
    addedBg: '#1A3A2A',
    removedBg: '#3A1A1A',
  },
};

/**
 * Format a colored string using chalk-like color codes.
 * Returns ANSI escape sequences for terminal rendering.
 */
export const colors = {
  // Background colors
  bg: {
    primary: (text: string) => `\x1b[48;2;11;11;13m${text}\x1b[0m`,
    secondary: (text: string) => `\x1b[48;2;17;17;20m${text}\x1b[0m`,
    panel: (text: string) => `\x1b[48;2;23;23;27m${text}\x1b[0m`,
    hover: (text: string) => `\x1b[48;2;32;32;38m${text}\x1b[0m`,
  },
  // Foreground colors
  fg: {
    primary: (text: string) => `\x1b[38;2;245;245;245m${text}\x1b[0m`,
    secondary: (text: string) => `\x1b[38;2;199;199;204m${text}\x1b[0m`,
    muted: (text: string) => `\x1b[38;2;133;133;141m${text}\x1b[0m`,
  },
  // Accent colors
  accent: {
    primary: (text: string) => `\x1b[38;2;225;29;72m${text}\x1b[0m`,  // #E11D48
    bright: (text: string) => `\x1b[38;2;244;63;94m${text}\x1b[0m`,  // #F43F5E
    dark: (text: string) => `\x1b[38;2;159;18;57m${text}\x1b[0m`,    // #9F1239
    soft: (text: string) => `\x1b[38;2;251;113;133m${text}\x1b[0m`,  // #FB7185
  },
  // Status colors
  success: (text: string) => `\x1b[38;2;85;209;135m${text}\x1b[0m`,
  warning: (text: string) => `\x1b[38;2;255;204;102m${text}\x1b[0m`,
  error: (text: string) => `\x1b[38;2;255;69;58m${text}\x1b[0m`,
  info: (text: string) => `\x1b[38;2;127;179;255m${text}\x1b[0m`,
  // Diff colors
  diff: {
    added: (text: string) => `\x1b[38;2;85;209;135m${text}\x1b[0m`,
    removed: (text: string) => `\x1b[38;2;255;69;58m${text}\x1b[0m`,
    addedBg: (text: string) => `\x1b[48;2;26;58;42m\x1b[38;2;85;209;135m${text}\x1b[0m`,
    removedBg: (text: string) => `\x1b[48;2;58;26;26m\x1b[38;2;255;69;58m${text}\x1b[0m`,
  },
  // Text aliases (convenience)
  text: {
    primary: (text: string) => `\x1b[38;2;245;245;245m${text}\x1b[0m`,
    secondary: (text: string) => `\x1b[38;2;199;199;204m${text}\x1b[0m`,
    muted: (text: string) => `\x1b[38;2;133;133;141m${text}\x1b[0m`,
  },
  // Border
  border: {
    primary: (text: string) => `\x1b[38;2;42;42;48m${text}\x1b[0m`,
    muted: (text: string) => `\x1b[38;2;30;30;36m${text}\x1b[0m`,
  },
  // Utilities
  bold: (text: string) => `\x1b[1m${text}\x1b[0m`,
  dim: (text: string) => `\x1b[2m${text}\x1b[0m`,
  italic: (text: string) => `\x1b[3m${text}\x1b[0m`,
  underline: (text: string) => `\x1b[4m${text}\x1b[0m`,
  strikethrough: (text: string) => `\x1b[9m${text}\x1b[0m`,
  reset: '\x1b[0m',
};

/**
 * Detect terminal color support level
 */
export type ColorSupport = 'truecolor' | '256color' | '16color' | 'monochrome';

export function detectColorSupport(): ColorSupport {
  const term = process.env.TERM || '';
  const colorterm = process.env.COLORTERM || '';
  const forceColor = process.env.FORCE_COLOR;

  if (forceColor === 'truecolor' || forceColor === '24bit') return 'truecolor';
  if (forceColor === '256') return '256color';
  if (forceColor === '16') return '16color';
  if (forceColor === '0' || forceColor === 'false') return 'monochrome';

  if (colorterm === 'truecolor' || colorterm === '24bit') return 'truecolor';
  if (term.includes('256color')) return '256color';
  if (term.includes('color')) return '16color';

  return 'monochrome';
}

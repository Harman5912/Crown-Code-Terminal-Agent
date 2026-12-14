/**
 * Terminal capability detection
 */

export interface TerminalCapabilities {
  width: number;
  height: number;
  colorSupport: 'truecolor' | '256color' | '16color' | 'monochrome';
  unicode: boolean;
  interactive: boolean;
}

export function detectTerminal(): TerminalCapabilities {
  return {
    width: process.stdout.columns || 80,
    height: process.stdout.rows || 24,
    colorSupport: detectColorSupport(),
    unicode: supportsUnicode(),
    interactive: Boolean(process.stdout.isTTY),
  };
}

function detectColorSupport(): 'truecolor' | '256color' | '16color' | 'monochrome' {
  const term = process.env.TERM || '';
  const colorterm = process.env.COLORTERM || '';

  if (colorterm === 'truecolor' || colorterm === '24bit') return 'truecolor';
  if (term.includes('256color')) return '256color';
  if (term.includes('color')) return '16color';
  return 'monochrome';
}

function supportsUnicode(): boolean {
  const term = process.env.TERM || '';
  if (term.includes('unicode') || term.includes('utf')) return true;
  if (process.env.LANG?.includes('UTF-8')) return true;
  // Most modern terminals support unicode
  return true;
}

/**
 * Get layout mode based on terminal width
 */
export type LayoutMode = 'compact' | 'normal' | 'wide';

export function getLayoutMode(width: number): LayoutMode {
  if (width < 60) return 'compact';
  if (width < 100) return 'normal';
  return 'wide';
}

/**
 * Truncate a string to a maximum length, adding ellipsis if needed
 */
export function truncate(str: string, maxWidth: number): string {
  if (str.length <= maxWidth) return str;
  if (maxWidth <= 3) return str.slice(0, maxWidth);
  return str.slice(0, maxWidth - 1) + '…';
}

/**
 * Pad a string to a specific width
 */
export function pad(str: string, width: number): string {
  const visible = str.replace(/\x1b\[[0-9;]*m/g, '');
  const padding = Math.max(0, width - visible.length);
  return str + ' '.repeat(padding);
}

/**
 * Pad left
 */
export function padLeft(str: string, width: number): string {
  const visible = str.replace(/\x1b\[[0-9;]*m/g, '');
  const padding = Math.max(0, width - visible.length);
  return ' '.repeat(padding) + str;
}

/**
 * Center a string
 */
export function center(str: string, width: number): string {
  const visible = str.replace(/\x1b\[[0-9;]*m/g, '');
  const totalPadding = Math.max(0, width - visible.length);
  const leftPad = Math.floor(totalPadding / 2);
  const rightPad = totalPadding - leftPad;
  return ' '.repeat(leftPad) + str + ' '.repeat(rightPad);
}

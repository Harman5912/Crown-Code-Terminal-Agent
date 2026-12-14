/**
 * CrownCodeLogo — Branded ASCII art logo component
 *
 * Renders "CROWN CODE" in giant block-letter art.
 * CROWN in red, CODE in white.
 * Supports full-size (empty state, splash) and compact (header) modes.
 */

import { Box, Text } from 'ink';
import { theme } from '../theme/index.js';

// Helpers for building ASCII art
const B = '\u2588'; // █ Full Block
const S = (n: number) => ' '.repeat(n);

// ── Individual letter definitions (6 lines each, consistent width) ──

const C: string[] = [
  B.repeat(5) + S(1),     // █████_
  B + S(5),                // B_____
  B + S(5),                // B_____
  B + S(5),                // B_____
  B + S(5),                // B_____
  B.repeat(5) + S(1),     // █████_
];

const R: string[] = [
  B.repeat(5) + S(1),              // █████_
  B + S(3) + B.repeat(2),          // B___BB
  B.repeat(5) + S(1),              // █████_
  B + S(2) + B.repeat(2) + S(1),   // B__BB_
  B + S(3) + B.repeat(2),          // B___BB
  B + S(3) + B.repeat(2),          // B___BB
];

const O: string[] = [
  S(1) + B.repeat(4) + S(1),       // _BBBB_
  B + S(3) + B.repeat(2),          // B___BB
  B + S(3) + B.repeat(2),          // B___BB
  B + S(3) + B.repeat(2),          // B___BB
  B + S(3) + B.repeat(2),          // B___BB
  S(1) + B.repeat(4) + S(1),       // _BBBB_
];

const W: string[] = [
  B + S(5) + B,                              // B_____B
  B.repeat(2) + S(3) + B.repeat(2),          // BB___BB
  S(1) + B.repeat(2) + S(1) + B.repeat(2) + S(1), // _BB_BB_
  S(1) + B.repeat(5) + S(1),                 // _BBBBB_
  B.repeat(2) + S(3) + B.repeat(2),          // BB___BB
  B + S(5) + B,                              // B_____B
];

const N: string[] = [
  B + S(3) + B.repeat(2),                   // B___BB
  B + S(3) + B.repeat(2),                   // B___BB
  B.repeat(2) + S(2) + B.repeat(2),         // BB__BB
  S(1) + B.repeat(2) + S(1) + B.repeat(2),  // _BB_BB
  B + S(1) + B.repeat(4),                   // B_BBBB
  B + S(3) + B.repeat(2),                   // B___BB
];

const D: string[] = [
  B.repeat(5) + S(1),              // █████_
  B + S(3) + B.repeat(2),          // B___BB
  B + S(3) + B.repeat(2),          // B___BB
  B + S(3) + B.repeat(2),          // B___BB
  B + S(3) + B.repeat(2),          // B___BB
  B.repeat(5) + S(1),              // █████_
];

const E: string[] = [
  B.repeat(5),      // BBBBB
  B + S(4),         // B____
  B.repeat(5),      // BBBBB
  B + S(4),         // B____
  B + S(4),         // B____
  B.repeat(5),      // BBBBB
];

// ── Combine letters into word art ──

function combine(letters: string[][], gap: number = 1): string[] {
  const lines = letters[0].length;
  const g = ' '.repeat(gap);
  return Array.from({ length: lines }, (_, i) =>
    letters.map(l => l[i]).join(g),
  );
}

const CROWN_LINES = combine([C, R, O, W, N]);
const CODE_LINES  = combine([C, O, D, E]);

// ── Component ──

interface CrownCodeLogoProps {
  /** Show the large ASCII art version (default: true) */
  large?: boolean;
  /** Extra top padding */
  paddingTop?: number;
}

export function CrownCodeLogo({ large = true, paddingTop = 0 }: CrownCodeLogoProps) {
  const RED   = theme.accent.primary;
  const WHITE = theme.text.primary;
  const DIM   = theme.text.muted;

  if (!large) {
    return (
      <Box gap={0}>
        <Text bold color={RED}>Crown</Text>
        <Text bold color={WHITE}> Code</Text>
      </Box>
    );
  }

  const crownW = CROWN_LINES[0].length;
  const codeW  = CODE_LINES[0].length;
  const codePad = Math.floor((crownW - codeW) / 2);

  return (
    <Box flexDirection="column" alignItems="center">
      {paddingTop > 0 && <Text>{' '.repeat(paddingTop)}</Text>}

      {/* Top decorative rule */}
      <Text color={DIM}>{'═'.repeat(crownW + 4)}</Text>

      {/* CROWN — red */}
      {CROWN_LINES.map((line, i) => (
        <Text key={`cr-${i}`} color={RED}>{line}</Text>
      ))}

      {/* Blank separator */}
      <Text>{' '.repeat(crownW)}</Text>

      {/* CODE — white */}
      {CODE_LINES.map((line, i) => (
        <Text key={`co-${i}`} color={WHITE}>{' '.repeat(codePad)}{line}</Text>
      ))}

      {/* Bottom decorative rule */}
      <Text color={DIM}>{'═'.repeat(crownW + 4)}</Text>
    </Box>
  );
}

import { describe, it, expect } from 'vitest';
import { theme, colors, detectColorSupport } from '../../src/ui/theme/index.js';

describe('Theme System', () => {
  it('should have all background colors defined', () => {
    expect(theme.background.primary).toBeDefined();
    expect(theme.background.secondary).toBeDefined();
    expect(theme.background.panel).toBeDefined();
    expect(theme.background.hover).toBeDefined();
  });

  it('should have all text colors defined', () => {
    expect(theme.text.primary).toBeDefined();
    expect(theme.text.secondary).toBeDefined();
    expect(theme.text.muted).toBeDefined();
  });

  it('should have all accent colors defined', () => {
    expect(theme.accent.primary).toBeDefined();
    expect(theme.accent.bright).toBeDefined();
    expect(theme.accent.dark).toBeDefined();
    expect(theme.accent.soft).toBeDefined();
  });

  it('should have all status colors defined', () => {
    expect(theme.status.success).toBeDefined();
    expect(theme.status.warning).toBeDefined();
    expect(theme.status.error).toBeDefined();
    expect(theme.status.info).toBeDefined();
  });

  it('should have valid hex colors', () => {
    const hexPattern = /^#[0-9a-fA-F]{6}$/;
    expect(theme.background.primary).toMatch(hexPattern);
    expect(theme.accent.primary).toMatch(hexPattern);
    expect(theme.status.success).toMatch(hexPattern);
  });

  it('should have border colors', () => {
    expect(theme.border.primary).toBeDefined();
    expect(theme.border.muted).toBeDefined();
  });

  it('should have diff colors', () => {
    expect(theme.diff.added).toBeDefined();
    expect(theme.diff.removed).toBeDefined();
  });
});

describe('Color Functions', () => {
  it('should wrap text with ANSI codes', () => {
    const result = colors.accent.primary('hello');
    expect(result).toContain('hello');
    expect(result).toContain('\x1b[');
  });

  it('should support bold', () => {
    const result = colors.bold('test');
    expect(result).toContain('\x1b[1m');
    expect(result).toContain('test');
    expect(result).toContain('\x1b[0m');
  });

  it('should support dim', () => {
    const result = colors.dim('test');
    expect(result).toContain('\x1b[2m');
  });

  it('should have a reset code', () => {
    expect(colors.reset).toBe('\x1b[0m');
  });
});

describe('detectColorSupport', () => {
  it('should return a valid color support level', () => {
    const result = detectColorSupport();
    expect(['truecolor', '256color', '16color', 'monochrome']).toContain(result);
  });
});

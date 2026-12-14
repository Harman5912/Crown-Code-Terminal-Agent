import { describe, it, expect } from 'vitest';
import { truncate, pad, padLeft, center, getLayoutMode } from '../../src/utils/terminal.js';

describe('truncate', () => {
  it('should not truncate short strings', () => {
    expect(truncate('hello', 10)).toBe('hello');
  });

  it('should truncate long strings with ellipsis', () => {
    expect(truncate('hello world this is long', 10)).toBe('hello wor…');
  });

  it('should handle exact length', () => {
    expect(truncate('hello', 5)).toBe('hello');
  });
});

describe('pad', () => {
  it('should pad short strings', () => {
    expect(pad('hi', 5)).toBe('hi   ');
  });

  it('should not pad already-long strings', () => {
    expect(pad('hello', 3)).toBe('hello');
  });
});

describe('padLeft', () => {
  it('should pad left', () => {
    expect(padLeft('hi', 5)).toBe('   hi');
  });

  it('should not pad already-long strings', () => {
    expect(padLeft('hello', 3)).toBe('hello');
  });
});

describe('center', () => {
  it('should center a string', () => {
    const result = center('hi', 6);
    expect(result).toBe('  hi  ');
  });

  it('should handle odd padding', () => {
    const result = center('hi', 7);
    expect(result).toBe('  hi   ');
  });
});

describe('getLayoutMode', () => {
  it('should return compact for narrow terminals', () => {
    expect(getLayoutMode(40)).toBe('compact');
  });

  it('should return normal for medium terminals', () => {
    expect(getLayoutMode(80)).toBe('normal');
  });

  it('should return wide for wide terminals', () => {
    expect(getLayoutMode(120)).toBe('wide');
  });
});

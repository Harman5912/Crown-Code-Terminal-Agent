import { describe, it, expect } from 'vitest';
import { formatDuration, formatTokens, formatBytes, generateId } from '../../src/utils/format.js';

describe('formatDuration', () => {
  it('should format milliseconds', () => {
    expect(formatDuration(500)).toBe('500ms');
  });

  it('should format seconds', () => {
    expect(formatDuration(1500)).toBe('1.5s');
  });

  it('should format minutes', () => {
    expect(formatDuration(90000)).toBe('1m 30s');
  });
});

describe('formatTokens', () => {
  it('should format small numbers', () => {
    expect(formatTokens(500)).toBe('500');
  });

  it('should format thousands', () => {
    expect(formatTokens(1500)).toBe('1.5k');
  });

  it('should format millions', () => {
    expect(formatTokens(1500000)).toBe('1.5M');
  });
});

describe('formatBytes', () => {
  it('should format bytes', () => {
    expect(formatBytes(512)).toBe('512B');
  });

  it('should format kilobytes', () => {
    expect(formatBytes(1536)).toBe('1.5KB');
  });

  it('should format megabytes', () => {
    expect(formatBytes(1048576)).toBe('1.0MB');
  });
});

describe('generateId', () => {
  it('should generate a unique id', () => {
    const id1 = generateId();
    const id2 = generateId();
    expect(id1).not.toBe(id2);
    expect(typeof id1).toBe('string');
    expect(id1.length).toBeGreaterThan(0);
  });
});

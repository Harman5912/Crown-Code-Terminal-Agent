import { describe, it, expect } from 'vitest';
import { getDefaultConfig } from '../../src/config/index.js';

describe('Config', () => {
  it('should return a valid default config', () => {
    const config = getDefaultConfig();
    expect(config.model.provider).toBeDefined();
    expect(config.model.maxTokens).toBeGreaterThan(0);
    expect(config.permissions.shell).toBeDefined();
    expect(config.permissions.filesystem).toBeDefined();
    expect(config.permissions.dangerous).toBeDefined();
    expect(typeof config.ui.animations).toBe('boolean');
    expect(typeof config.ui.compactMode).toBe('boolean');
    expect(typeof config.ui.verbose).toBe('boolean');
  });

  it('should have sensible defaults', () => {
    const config = getDefaultConfig();
    expect(config.model.provider).toBe('anthropic');
    expect(config.permissions.shell).toBe('ask');
    expect(config.permissions.filesystem).toBe('ask');
    expect(config.permissions.dangerous).toBe('ask');
  });
});

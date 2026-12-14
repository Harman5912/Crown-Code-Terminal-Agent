import { describe, it, expect } from 'vitest';
import { ProviderRegistry } from '../../src/providers/registry/ProviderRegistry.js';
import type { ProviderDescriptor, ModelDescriptor } from '../../src/providers/registry/types.js';

function makeProvider(id: string): ProviderDescriptor {
  return {
    id,
    name: id.charAt(0).toUpperCase() + id.slice(1),
    type: 'cloud',
    enabled: true,
    accounts: [],
    health: { state: 'healthy', lastChecked: Date.now() },
    models: [],
  };
}

function makeModel(id: string, providerId: string): ModelDescriptor {
  return {
    id,
    providerId,
    displayName: id,
    capabilities: { chat: true, coding: true, reasoning: false, vision: false, toolCalling: true, structuredOutput: false, streaming: true },
    contextWindow: 128000,
  };
}

describe('ProviderRegistry', () => {
  it('should register and list providers', () => {
    const reg = new ProviderRegistry();
    reg.registerProvider(makeProvider('anthropic'));
    reg.registerProvider(makeProvider('openai'));

    expect(reg.listProviders()).toHaveLength(2);
    expect(reg.getProvider('anthropic')).toBeDefined();
    expect(reg.getProvider('openai')).toBeDefined();
  });

  it('should enable/disable providers', () => {
    const reg = new ProviderRegistry();
    reg.registerProvider(makeProvider('anthropic'));
    reg.disableProvider('anthropic');
    expect(reg.listEnabledProviders()).toHaveLength(0);
    reg.enableProvider('anthropic');
    expect(reg.listEnabledProviders()).toHaveLength(1);
  });

  it('should remove providers', () => {
    const reg = new ProviderRegistry();
    reg.registerProvider(makeProvider('anthropic'));
    expect(reg.removeProvider('anthropic')).toBe(true);
    expect(reg.getProvider('anthropic')).toBeUndefined();
  });

  it('should add and list models', () => {
    const reg = new ProviderRegistry();
    reg.registerProvider(makeProvider('anthropic'));
    reg.addModels('anthropic', [makeModel('claude-3', 'anthropic'), makeModel('claude-2', 'anthropic')]);

    expect(reg.listAllModels()).toHaveLength(2);
    expect(reg.findModel('anthropic', 'claude-3')).toBeDefined();
  });

  it('should merge duplicate models', () => {
    const reg = new ProviderRegistry();
    reg.registerProvider(makeProvider('anthropic'));
    reg.addModels('anthropic', [makeModel('claude-3', 'anthropic')]);
    reg.addModels('anthropic', [{ ...makeModel('claude-3', 'anthropic'), displayName: 'Updated' }]);

    expect(reg.listAllModels()).toHaveLength(1);
    expect(reg.findModel('anthropic', 'claude-3')?.displayName).toBe('Updated');
  });

  it('should add and manage accounts', () => {
    const reg = new ProviderRegistry();
    reg.registerProvider(makeProvider('anthropic'));
    reg.addAccount('anthropic', {
      id: 'key1',
      label: 'personal',
      apiKey: 'sk-test-123',
      health: { state: 'healthy', lastChecked: Date.now() },
    });

    expect(reg.getAccounts('anthropic')).toHaveLength(1);
    expect(reg.getHealthyAccounts('anthropic')).toHaveLength(1);
  });

  it('should filter healthy accounts', () => {
    const reg = new ProviderRegistry();
    reg.registerProvider(makeProvider('anthropic'));
    reg.addAccount('anthropic', {
      id: 'key1',
      label: 'good',
      apiKey: 'sk-good',
      health: { state: 'healthy', lastChecked: Date.now() },
    });
    reg.addAccount('anthropic', {
      id: 'key2',
      label: 'bad',
      apiKey: 'sk-bad',
      health: { state: 'auth_failed', lastChecked: Date.now() },
    });

    expect(reg.getHealthyAccounts('anthropic')).toHaveLength(1);
    expect(reg.getHealthyAccounts('anthropic')[0]?.id).toBe('key1');
  });

  it('should filter models by capability', () => {
    const reg = new ProviderRegistry();
    reg.registerProvider(makeProvider('anthropic'));
    reg.addModels('anthropic', [
      { ...makeModel('claude-3', 'anthropic'), capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: true, structuredOutput: false, streaming: true } },
      { ...makeModel('claude-vision', 'anthropic'), capabilities: { chat: true, coding: true, reasoning: true, vision: true, toolCalling: true, structuredOutput: false, streaming: true } },
    ]);

    const visionModels = reg.filterModels({ vision: true });
    expect(visionModels).toHaveLength(1);
    expect(visionModels[0]?.id).toBe('claude-vision');
  });

  it('should compute stats', () => {
    const reg = new ProviderRegistry();
    reg.registerProvider(makeProvider('anthropic'));
    reg.registerProvider(makeProvider('openai'));
    reg.addModels('anthropic', [makeModel('claude-3', 'anthropic')]);
    reg.addAccount('anthropic', { id: 'k1', label: 'key', apiKey: 'sk', health: { state: 'healthy', lastChecked: Date.now() } });

    const stats = reg.getStats();
    expect(stats.totalProviders).toBe(2);
    expect(stats.enabledProviders).toBe(2);
    expect(stats.totalModels).toBe(1);
    expect(stats.healthyProviders).toBe(2);
    expect(stats.totalAccounts).toBe(1);
  });

  it('should find model across providers', () => {
    const reg = new ProviderRegistry();
    reg.registerProvider(makeProvider('anthropic'));
    reg.registerProvider(makeProvider('openai'));
    reg.addModels('anthropic', [makeModel('claude-3', 'anthropic')]);
    reg.addModels('openai', [makeModel('gpt-4', 'openai')]);

    expect(reg.findModelByIdAcrossProviders('gpt-4')?.providerId).toBe('openai');
    expect(reg.findModelByIdAcrossProviders('claude-3')?.providerId).toBe('anthropic');
    expect(reg.findModelByIdAcrossProviders('nonexistent')).toBeUndefined();
  });
});

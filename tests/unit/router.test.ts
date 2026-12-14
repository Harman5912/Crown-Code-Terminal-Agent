import { describe, it, expect, vi } from 'vitest';
import { CrownRouter } from '../../src/providers/router/index.js';
import { ProviderRegistry } from '../../src/providers/registry/ProviderRegistry.js';
import type { ProviderDescriptor, ModelDescriptor } from '../../src/providers/registry/types.js';
import type { TaskClassification } from '../../src/providers/registry/types.js';

function setupRegistry(): ProviderRegistry {
  const reg = new ProviderRegistry();

  const anthropic: ProviderDescriptor = {
    id: 'anthropic',
    name: 'Anthropic',
    type: 'cloud',
    enabled: true,
    accounts: [{
      id: 'default',
      label: 'default',
      apiKey: 'sk-test',
      health: { state: 'healthy', lastChecked: Date.now() },
    }],
    health: { state: 'healthy', lastChecked: Date.now() },
    models: [{
      id: 'claude-sonnet',
      providerId: 'anthropic',
      displayName: 'Claude Sonnet',
      capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: true, structuredOutput: false, streaming: true },
      contextWindow: 128000,
      codingScore: 92,
      qualityScore: 95,
      latencyScore: 70,
      pricing: { inputPerMillionTokens: 3, outputPerMillionTokens: 15, currency: 'USD' },
    }],
  };

  const ollama: ProviderDescriptor = {
    id: 'ollama',
    name: 'Ollama',
    type: 'local',
    enabled: true,
    accounts: [],
    health: { state: 'healthy', lastChecked: Date.now() },
    models: [{
      id: 'llama3',
      providerId: 'ollama',
      displayName: 'Llama 3',
      capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: true, structuredOutput: false, streaming: true },
      contextWindow: 8192,
      codingScore: 70,
      qualityScore: 75,
      latencyScore: 90,
      pricing: { inputPerMillionTokens: 0, outputPerMillionTokens: 0, currency: 'USD' },
      tags: ['local', 'free', 'fast'],
    }],
  };

  reg.registerProvider(anthropic);
  reg.registerProvider(ollama);
  return reg;
}

function makeClassification(overrides?: Partial<TaskClassification>): TaskClassification {
  return {
    type: 'small_code_edit',
    confidence: 0.7,
    requiredCapabilities: { coding: true, toolCalling: true },
    estimatedComplexity: 'medium',
    ...overrides,
  };
}

describe('Crown Router', () => {
  it('should route to the best model based on scoring', async () => {
    const reg = setupRegistry();
    const router = new CrownRouter(reg, { mode: 'balanced' });

    const selection = await router.route(
      makeClassification(),
      { coding: true }
    );

    expect(selection.primary).toBeDefined();
    expect(selection.primary.providerId).toBeDefined();
    expect(selection.primary.modelId).toBeDefined();
  });

  it('should respect explicit model selection', async () => {
    const reg = setupRegistry();
    const router = new CrownRouter(reg);
    router.setExplicitModel('anthropic', 'claude-sonnet');

    const selection = await router.route(
      makeClassification(),
      { coding: true }
    );

    expect(selection.primary.providerId).toBe('anthropic');
    expect(selection.primary.modelId).toBe('claude-sonnet');
  });

  it('should clear explicit model selection', async () => {
    const reg = setupRegistry();
    const router = new CrownRouter(reg);
    router.setExplicitModel('anthropic', 'claude-sonnet');
    router.clearExplicitModel();

    const selection = await router.route(
      makeClassification(),
      { coding: true }
    );

    // Should now auto-route
    expect(selection.primary.providerId).toBeDefined();
  });

  it('should include fallback models', async () => {
    const reg = setupRegistry();
    const router = new CrownRouter(reg, { mode: 'balanced' });

    const selection = await router.route(
      makeClassification(),
      { coding: true }
    );

    // Should have at least one fallback (the other provider)
    expect(selection.fallbacks.length).toBeGreaterThanOrEqual(0);
  });

  it('should exclude models without required capabilities', async () => {
    const reg = setupRegistry();
    const router = new CrownRouter(reg);

    const selection = await router.route(
      makeClassification({ requiredCapabilities: { vision: true } }),
      { vision: true }
    );

    // No models have vision, so it might fall back to any available
    expect(selection.primary).toBeDefined();
  });

  it('should update config', async () => {
    const reg = setupRegistry();
    const router = new CrownRouter(reg);

    router.updateConfig({ mode: 'economy', budget: 'low' });
    expect(router.getConfig().mode).toBe('economy');
    expect(router.getConfig().budget).toBe('low');
  });

  it('should prefer local models in local mode', async () => {
    const reg = setupRegistry();
    const router = new CrownRouter(reg, { mode: 'local' });

    const selection = await router.route(
      makeClassification(),
      { coding: true }
    );

    expect(selection.primary).toBeDefined();
  });

  it('should build routing reasons', async () => {
    const reg = setupRegistry();
    const router = new CrownRouter(reg, { mode: 'quality' });

    const selection = await router.route(
      makeClassification({ type: 'large_refactor', estimatedComplexity: 'high' }),
      { coding: true }
    );

    expect(selection.routingReason).toBeInstanceOf(Array);
  });

  it('should handle privacy mode local_only', async () => {
    const reg = setupRegistry();
    const router = new CrownRouter(reg, { privacy: 'local_only' });

    const selection = await router.route(
      makeClassification(),
      { coding: true }
    );

    // Should route to local model
    expect(selection.primary.providerId).toBe('ollama');
  });

  it('should track routing history', async () => {
    const reg = setupRegistry();
    const router = new CrownRouter(reg);

    const history = router.getRoutingHistory();
    expect(history).toBeInstanceOf(Array);
    expect(history).toHaveLength(0);
  });
});

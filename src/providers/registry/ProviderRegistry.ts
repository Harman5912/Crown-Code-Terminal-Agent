/**
 * Provider Registry for Crown Code
 *
 * Central data store for providers, accounts, models, and health.
 * Supports discovery, registration, health monitoring, and querying.
 */

import type {
  ProviderDescriptor,
  ProviderAccount,
  ModelDescriptor,
  ModelProviderAdapter,
  ProviderHealth,
  HealthState,
  ProviderType,
} from './types.js';

export class ProviderRegistry {
  private providers = new Map<string, ProviderDescriptor>();
  private adapters = new Map<string, ModelProviderAdapter>();

  // ── Adapter Registration ──────────────────────────────────

  registerAdapter(adapter: ModelProviderAdapter): void {
    this.adapters.set(adapter.id, adapter);
  }

  getAdapter(providerId: string): ModelProviderAdapter | undefined {
    return this.adapters.get(providerId);
  }

  listAdapters(): ModelProviderAdapter[] {
    return Array.from(this.adapters.values());
  }

  // ── Provider Management ───────────────────────────────────

  registerProvider(descriptor: ProviderDescriptor): void {
    this.providers.set(descriptor.id, descriptor);
  }

  getProvider(id: string): ProviderDescriptor | undefined {
    return this.providers.get(id);
  }

  listProviders(): ProviderDescriptor[] {
    return Array.from(this.providers.values());
  }

  listEnabledProviders(): ProviderDescriptor[] {
    return this.listProviders().filter((p) => p.enabled);
  }

  enableProvider(id: string): void {
    const provider = this.providers.get(id);
    if (provider) provider.enabled = true;
  }

  disableProvider(id: string): void {
    const provider = this.providers.get(id);
    if (provider) provider.enabled = false;
  }

  removeProvider(id: string): boolean {
    return this.providers.delete(id);
  }

  // ── Account Management ────────────────────────────────────

  addAccount(providerId: string, account: ProviderAccount): void {
    const provider = this.providers.get(providerId);
    if (provider) {
      provider.accounts.push(account);
    }
  }

  removeAccount(providerId: string, accountId: string): boolean {
    const provider = this.providers.get(providerId);
    if (!provider) return false;
    const idx = provider.accounts.findIndex((a) => a.id === accountId);
    if (idx === -1) return false;
    provider.accounts.splice(idx, 1);
    return true;
  }

  getAccounts(providerId: string): ProviderAccount[] {
    return this.providers.get(providerId)?.accounts ?? [];
  }

  getHealthyAccounts(providerId: string): ProviderAccount[] {
    return this.getAccounts(providerId).filter(
      (a) => !a.health.state.includes('auth_failed') && a.health.state !== 'unavailable'
    );
  }

  // ── Model Management ──────────────────────────────────────

  addModels(providerId: string, models: ModelDescriptor[]): void {
    const provider = this.providers.get(providerId);
    if (provider) {
      // Merge: update existing, add new
      for (const model of models) {
        const existing = provider.models.find((m) => m.id === model.id);
        if (existing) {
          Object.assign(existing, model);
        } else {
          provider.models.push(model);
        }
      }
    }
  }

  listAllModels(): ModelDescriptor[] {
    const all: ModelDescriptor[] = [];
    for (const provider of this.listEnabledProviders()) {
      all.push(...provider.models);
    }
    return all;
  }

  findModel(providerId: string, modelId: string): ModelDescriptor | undefined {
    const provider = this.providers.get(providerId);
    return provider?.models.find((m) => m.id === modelId);
  }

  findModelByIdAcrossProviders(modelId: string): ModelDescriptor | undefined {
    for (const provider of this.listEnabledProviders()) {
      const model = provider.models.find((m) => m.id === modelId);
      if (model) return model;
    }
    return undefined;
  }

  /**
   * Filter models by capability
   */
  filterModels(caps: Partial<{
    chat: boolean;
    coding: boolean;
    reasoning: boolean;
    vision: boolean;
    toolCalling: boolean;
    structuredOutput: boolean;
    streaming: boolean;
  }>): ModelDescriptor[] {
    return this.listAllModels().filter((m) => {
      for (const [key, required] of Object.entries(caps)) {
        if (required && !(m.capabilities as unknown as Record<string, unknown>)[key]) return false;
      }
      return true;
    });
  }

  /**
   * Filter models by tag
   */
  filterByTag(tag: string): ModelDescriptor[] {
    return this.listAllModels().filter((m) => m.tags?.includes(tag));
  }

  // ── Health Monitoring ─────────────────────────────────────

  updateProviderHealth(providerId: string, health: ProviderHealth): void {
    const provider = this.providers.get(providerId);
    if (provider) provider.health = health;
  }

  updateAccountHealth(providerId: string, accountId: string, health: ProviderHealth): void {
    const provider = this.providers.get(providerId);
    if (!provider) return;
    const account = provider.accounts.find((a) => a.id === accountId);
    if (account) account.health = health;
  }

  /**
   * Run health checks on all enabled providers using their adapters
   */
  async runHealthChecks(): Promise<Map<string, ProviderHealth>> {
    const results = new Map<string, ProviderHealth>();

    for (const provider of this.listEnabledProviders()) {
      const adapter = this.adapters.get(provider.id);
      if (!adapter) continue;

      try {
        const account = provider.accounts[0];
        const health = await adapter.healthCheck(account);
        provider.health = health;
        results.set(provider.id, health);
      } catch (error) {
        const health: ProviderHealth = {
          state: 'unavailable',
          lastChecked: Date.now(),
          message: error instanceof Error ? error.message : String(error),
        };
        provider.health = health;
        results.set(provider.id, health);
      }
    }

    return results;
  }

  /**
   * Mark a provider's account as rate-limited
   */
  markRateLimited(providerId: string, accountId: string, retryAfterMs: number): void {
    const provider = this.providers.get(providerId);
    if (!provider) return;
    const account = provider.accounts.find((a) => a.id === accountId);
    if (account) {
      account.rateLimitState = {
        isLimited: true,
        retryAfter: Date.now() + retryAfterMs,
      };
    }
  }

  /**
   * Mark a provider's account as auth failed
   */
  markAuthFailed(providerId: string, accountId: string): void {
    this.updateAccountHealth(providerId, accountId, {
      state: 'auth_failed',
      lastChecked: Date.now(),
      message: 'Authentication failed',
    });
  }

  // ── Model Discovery ───────────────────────────────────────

  /**
   * Discover models from all enabled providers using adapters
   */
  async discoverAllModels(): Promise<ModelDescriptor[]> {
    const allModels: ModelDescriptor[] = [];

    for (const provider of this.listEnabledProviders()) {
      const adapter = this.adapters.get(provider.id);
      if (!adapter) continue;

      try {
        const models = await adapter.discoverModels();
        this.addModels(provider.id, models);
        allModels.push(...models);
        provider.lastModelScan = Date.now();
      } catch {
        // Skip providers that fail discovery
      }
    }

    return allModels;
  }

  // ── Stats ─────────────────────────────────────────────────

  getStats(): {
    totalProviders: number;
    enabledProviders: number;
    totalModels: number;
    healthyProviders: number;
    totalAccounts: number;
  } {
    const providers = this.listProviders();
    let totalModels = 0;
    let healthyProviders = 0;
    let totalAccounts = 0;

    for (const p of providers) {
      totalModels += p.models.length;
      totalAccounts += p.accounts.length;
      if (p.health.state === 'healthy') healthyProviders++;
    }

    return {
      totalProviders: providers.length,
      enabledProviders: providers.filter((p) => p.enabled).length,
      totalModels,
      healthyProviders,
      totalAccounts,
    };
  }
}

// ── Factory: Create registry with default providers ──────────

export function createDefaultRegistry(): ProviderRegistry {
  const registry = new ProviderRegistry();

  // Register built-in provider descriptors
  registry.registerProvider(createProviderDescriptor('anthropic', 'Anthropic', 'cloud'));
  registry.registerProvider(createProviderDescriptor('openai', 'OpenAI', 'cloud'));
  registry.registerProvider(createProviderDescriptor('google', 'Google', 'cloud'));
  registry.registerProvider(createProviderDescriptor('nvidia', 'NVIDIA NIM', 'cloud'));
  registry.registerProvider(createProviderDescriptor('openrouter', 'OpenRouter', 'aggregator'));
  registry.registerProvider(createProviderDescriptor('ollama', 'Ollama', 'local'));
  registry.registerProvider(createProviderDescriptor('vllm', 'vLLM', 'local'));
  registry.registerProvider(createProviderDescriptor('lmstudio', 'LM Studio', 'local'));
  registry.registerProvider(createProviderDescriptor('groq', 'Groq', 'cloud'));
  registry.registerProvider(createProviderDescriptor('mistral', 'Mistral', 'cloud'));
  registry.registerProvider(createProviderDescriptor('deepseek', 'DeepSeek', 'cloud'));
  registry.registerProvider(createProviderDescriptor('cohere', 'Cohere', 'cloud'));
  registry.registerProvider(createProviderDescriptor('together', 'Together AI', 'cloud'));
  registry.registerProvider(createProviderDescriptor('fireworks', 'Fireworks AI', 'cloud'));
  registry.registerProvider(createProviderDescriptor('perplexity', 'Perplexity', 'cloud'));
  registry.registerProvider(createProviderDescriptor('xai', 'xAI', 'cloud'));
  registry.registerProvider(createProviderDescriptor('alibaba', 'Alibaba Cloud', 'cloud'));
  registry.registerProvider(createProviderDescriptor('baidu', 'Baidu', 'cloud'));
  registry.registerProvider(createProviderDescriptor('tencent', 'Tencent', 'cloud'));
  registry.registerProvider(createProviderDescriptor('sambanova', 'SambaNova', 'cloud'));
  registry.registerProvider(createProviderDescriptor('cerebras', 'Cerebras', 'cloud'));
  registry.registerProvider(createProviderDescriptor('replicate', 'Replicate', 'cloud'));
  registry.registerProvider(createProviderDescriptor('cloudflare', 'Cloudflare Workers AI', 'cloud'));
  registry.registerProvider(createProviderDescriptor('azure', 'Azure OpenAI', 'cloud'));
  registry.registerProvider(createProviderDescriptor('bedrock', 'AWS Bedrock', 'cloud'));
  registry.registerProvider(createProviderDescriptor('vertex', 'Google Vertex AI', 'cloud'));
  registry.registerProvider(createProviderDescriptor('deepinfra', 'DeepInfra', 'cloud'));
  registry.registerProvider(createProviderDescriptor('novita', 'Novita AI', 'cloud'));
  registry.registerProvider(createProviderDescriptor('openai_compatible', 'Custom OpenAI-Compat', 'custom'));

  return registry;
}

function createProviderDescriptor(
  id: string,
  name: string,
  type: ProviderType
): ProviderDescriptor {
  return {
    id,
    name,
    type,
    enabled: true,
    accounts: [],
    health: { state: 'unknown', lastChecked: 0 },
    models: [],
  };
}

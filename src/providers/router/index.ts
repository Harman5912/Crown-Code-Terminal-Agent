/**
 * Crown Router — Intelligent Model Routing
 *
 * Scores candidates dynamically based on task fit, quality, reliability,
 * quota, latency, cost, and privacy. Manages fallback chains and
 * key rotation for multi-account setups.
 */

import type { ProviderRegistry } from '../registry/ProviderRegistry.js';
import type {
  ModelDescriptor,
  ProviderDescriptor,
  ProviderAccount,
  ProviderType,
  RoutingScore,
  RouteSelection,
  RouterConfig,
  TaskClassification,
  RoutingMode,
  PrivacyMode,
  BudgetMode,
  ModelCapabilities,
  NormalizedModelRequest,
  ModelEvent,
  ProviderHealth,
} from '../registry/types.js';

// ── Routing Weights ────────────────────────────────────────

interface RoutingWeights {
  taskFit: number;
  quality: number;
  reliability: number;
  quotaAvailability: number;
  latency: number;
  cost: number;
  privacy: number;
}

const WEIGHT_PRESETS: Record<RoutingMode, RoutingWeights> = {
  auto: { taskFit: 0.30, quality: 0.25, reliability: 0.15, quotaAvailability: 0.10, latency: 0.05, cost: 0.10, privacy: 0.05 },
  economy: { taskFit: 0.20, quality: 0.10, reliability: 0.15, quotaAvailability: 0.15, latency: 0.10, cost: 0.30, privacy: 0.05 },
  balanced: { taskFit: 0.25, quality: 0.25, reliability: 0.15, quotaAvailability: 0.15, latency: 0.10, cost: 0.05, privacy: 0.05 },
  quality: { taskFit: 0.20, quality: 0.40, reliability: 0.15, quotaAvailability: 0.10, latency: 0.05, cost: 0.05, privacy: 0.05 },
  local: { taskFit: 0.20, quality: 0.15, reliability: 0.25, quotaAvailability: 0.15, latency: 0.10, cost: 0.10, privacy: 0.05 },
  multi: { taskFit: 0.20, quality: 0.35, reliability: 0.15, quotaAvailability: 0.10, latency: 0.10, cost: 0.05, privacy: 0.05 },
};

const BUDGET_MULTIPLIERS: Record<BudgetMode, number> = {
  low: 0.3,
  balanced: 0.6,
  quality: 0.9,
  unlimited: 1.0,
};

// ── Crown Router ───────────────────────────────────────────

export class CrownRouter {
  private registry: ProviderRegistry;
  private config: RouterConfig;
  private routingHistory: Array<{
    timestamp: number;
    providerId: string;
    modelId: string;
    success: boolean;
    latencyMs: number;
    tokens: number;
  }> = [];

  constructor(registry: ProviderRegistry, config?: Partial<RouterConfig>) {
    this.registry = registry;
    this.config = {
      mode: 'auto',
      privacy: 'any',
      budget: 'balanced',
      ...config,
    };
  }

  // ── Config ──────────────────────────────────────────────

  updateConfig(updates: Partial<RouterConfig>): void {
    Object.assign(this.config, updates);
  }

  getConfig(): RouterConfig {
    return { ...this.config };
  }

  setExplicitModel(providerId: string, modelId: string): void {
    this.config.explicitModel = { providerId, modelId };
    this.config.mode = 'auto'; // explicit selection overrides mode
  }

  /**
   * Lock routing to a specific provider (any model from that provider).
   * Used when the user selects a provider but not a specific model.
   */
  setExplicitProvider(providerId: string): void {
    this.config.explicitProvider = providerId;
  }

  clearExplicitModel(): void {
    this.config.explicitModel = undefined;
    this.config.explicitProvider = undefined;
  }

  // ── Routing ─────────────────────────────────────────────

  /**
   * Route a request to the best model
   */
  async route(
    classification: TaskClassification,
    requiredCapabilities: Partial<ModelCapabilities>
  ): Promise<RouteSelection> {
    // If user explicitly selected a model, respect it
    if (this.config.explicitModel) {
      const { providerId, modelId } = this.config.explicitModel;
      return {
        primary: { providerId, modelId },
        fallbacks: await this.getFallbacks(providerId, modelId, requiredCapabilities),
        routingReason: ['User explicitly selected this model'],
        scores: [],
      };
    }

    // Get candidate models (filtered by explicitProvider if set)
    const candidates = this.getCandidates(requiredCapabilities, this.config.explicitProvider);

    // Score candidates
    const scores = candidates.map((c) =>
      this.scoreCandidate(c.provider, c.model, c.account, classification)
    );

    // Sort by total score descending
    scores.sort((a, b) => b.totalScore - a.totalScore);

    // Filter out models with auth failures or unavailable
    const eligible = scores.filter((s) => {
      const provider = this.registry.getProvider(s.providerId);
      if (!provider) return false;
      if (provider.health.state === 'unavailable' || provider.health.state === 'auth_failed') return false;
      if (!provider.enabled) return false;
      return true;
    });

    if (eligible.length === 0) {
      // Last resort: widest candidates that still respect privacy mode and
      // account availability. We intentionally do NOT ignore privacy here.
      const relaxed = this.getCandidates({}, this.config.explicitProvider)
        .map((c) => this.scoreCandidate(c.provider, c.model, c.account, classification))
        .sort((a, b) => b.totalScore - a.totalScore);
      if (relaxed.length > 0) {
        const first = relaxed[0]!;
        return {
          primary: { providerId: first.providerId, modelId: first.modelId },
          fallbacks: relaxed.slice(1, 4).map((s) => ({ providerId: s.providerId, modelId: s.modelId })),
          routingReason: ['No fully-eligible models found, using best relaxed candidate'],
          scores: relaxed,
        };
      }
      throw new Error('No models available for routing');
    }

    const primary = eligible[0]!;
    const fallbacks = eligible.slice(1, 4).map((s) => ({
      providerId: s.providerId,
      modelId: s.modelId,
    }));

    const reasons = this.buildRoutingReasons(primary, classification);

    return {
      primary: { providerId: primary.providerId, modelId: primary.modelId },
      fallbacks,
      routingReason: reasons,
      scores: eligible,
    };
  }

  /**
   * Execute a request with fallback chain
   */
  async *executeWithFallback(
    request: NormalizedModelRequest,
    classification: TaskClassification,
    requiredCapabilities: Partial<ModelCapabilities>
  ): AsyncIterable<{ event: ModelEvent; providerId: string; modelId: string }> {
    const selection = await this.route(classification, requiredCapabilities);

    const candidates = [
      selection.primary,
      ...selection.fallbacks,
    ];

    for (const candidate of candidates) {
      const adapter = this.registry.getAdapter(candidate.providerId);
      const provider = this.registry.getProvider(candidate.providerId);
      const account = this.registry.getHealthyAccounts(candidate.providerId)[0];

      if (!adapter || !provider || !account) continue;

      const requestWithModel = { ...request, model: candidate.modelId };
      const startTime = Date.now();

      try {
        let hasError = false;
        let lastError = '';
        for await (const event of adapter.stream(requestWithModel, account)) {
          if (event.type === 'error') {
            hasError = true;
            lastError = event.error || '';
            // Yield the error so the agent can display it
            yield { event, providerId: candidate.providerId, modelId: candidate.modelId };
            // If retriable, try next candidate
            if (this.isRetriableError(event.error)) {
              break;
            }
            // Non-retriable error (auth, bad request) — still break to try fallbacks
            break;
          }
          yield { event, providerId: candidate.providerId, modelId: candidate.modelId };
        }

        // Record routing result
        this.recordRouting({
          timestamp: Date.now(),
          providerId: candidate.providerId,
          modelId: candidate.modelId,
          success: !hasError,
          latencyMs: Date.now() - startTime,
          tokens: 0,
        });

        // If no error or non-retriable error, we're done
        if (!hasError || !this.isRetriableError(lastError)) {
          return;
        }
        // Retriable error — fall through to next candidate
      } catch (error) {
        this.recordRouting({
          timestamp: Date.now(),
          providerId: candidate.providerId,
          modelId: candidate.modelId,
          success: false,
          latencyMs: Date.now() - startTime,
          tokens: 0,
        });
        // Continue to next candidate
      }
    }
  }

  // ── Scoring ─────────────────────────────────────────────

  private scoreCandidate(
    provider: ProviderDescriptor,
    model: ModelDescriptor,
    account: ProviderAccount | undefined,
    classification: TaskClassification
  ): RoutingScore {
    const weights = this.getWeights();

    // Task fit (0-1)
    const taskFit = this.calculateTaskFit(model, classification);

    // Quality (0-1)
    const quality = this.calculateQuality(model);

    // Reliability (0-1)
    const reliability = this.calculateReliability(provider, account);

    // Quota availability (0-1)
    const quotaAvailability = this.calculateQuotaAvailability(account);

    // Latency (0-1, higher = better = lower latency)
    const latency = this.calculateLatency(model, provider);

    // Cost (0-1, higher = better = lower cost)
    const cost = this.calculateCost(model);

    // Privacy (0-1, higher = more private)
    const privacy = this.calculatePrivacy(provider);

    const totalScore =
      taskFit * weights.taskFit +
      quality * weights.quality +
      reliability * weights.reliability +
      quotaAvailability * weights.quotaAvailability +
      latency * weights.latency +
      cost * weights.cost +
      privacy * weights.privacy;

    return {
      providerId: provider.id,
      modelId: model.id,
      totalScore,
      breakdown: { taskFit, quality, reliability, quotaAvailability, latency, cost, privacy },
    };
  }

  private calculateTaskFit(model: ModelDescriptor, classification: TaskClassification): number {
    let score = 0.5; // baseline

    const req = classification.requiredCapabilities;        const caps = model.capabilities as unknown as Record<string, boolean>;
        if (req.coding && caps.coding) score += 0.15;
        if (req.reasoning && caps.reasoning) score += 0.15;
        if (req.toolCalling && caps.toolCalling) score += 0.1;
        if (req.vision && caps.vision) score += 0.1;

    // Context window fit
    if (classification.preferredContextWindow && model.contextWindow) {
      if (model.contextWindow >= classification.preferredContextWindow) {
        score += 0.1;
      } else {
        score -= 0.2;
      }
    }

    return Math.max(0, Math.min(1, score));
  }

  private calculateQuality(model: ModelDescriptor): number {
    const coding = (model.codingScore || model.qualityScore || 70) / 100;
    const reasoning = (model.reasoningScore || model.qualityScore || 70) / 100;
    return (coding + reasoning) / 2;
  }

  private calculateReliability(provider: ProviderDescriptor, account?: ProviderAccount): number {
    if (provider.health.state === 'healthy') return 1.0;
    if (provider.health.state === 'degraded') return 0.5;
    if (provider.health.state === 'unavailable') return 0.0;
    if (provider.health.state === 'auth_failed') return 0.0;

    // Check account-specific health
    if (account) {
      if (account.health.state === 'healthy') return 1.0;
      if (account.rateLimitState?.isLimited) return 0.1;
    }

    return 0.6; // unknown
  }

  private calculateQuotaAvailability(account?: ProviderAccount): number {
    if (!account || !account.usage) return 0.8; // assume available
    // Simple heuristic — based on whether there are rate limit issues
    if (account.rateLimitState?.isLimited) return 0.1;
    return 0.9;
  }

  private calculateLatency(model: ModelDescriptor, _provider: ProviderDescriptor): number {
    if (model.latencyScore) return model.latencyScore / 100;
    // Estimate: local models are generally faster for inference
    if (model.tags?.includes('local')) return 0.8;
    return 0.6;
  }

  private calculateCost(model: ModelDescriptor): number {
    if (model.pricing?.inputPerMillionTokens === 0) return 1.0; // free
    if (!model.pricing?.inputPerMillionTokens) return 0.5; // unknown

    const cost = model.pricing.inputPerMillionTokens;
    const budgetMultiplier = BUDGET_MULTIPLIERS[this.config.budget];

    // Invert: lower cost = higher score
    // $0-1/M → high score, $10+/M → low score
    const normalized = Math.max(0, 1 - (cost / 15));
    return normalized * budgetMultiplier + (1 - budgetMultiplier) * 0.5;
  }

  private calculatePrivacy(provider: ProviderDescriptor): number {
    const ptype = provider.type as string;
    if (ptype === 'local') return 1.0;
    if (this.config.privacy === 'local_only' && ptype !== 'local') return 0.0;
    if (this.config.privacy === 'configured') return 0.7;
    return 0.5;
  }

  private getWeights(): RoutingWeights {
    return WEIGHT_PRESETS[this.config.mode] || WEIGHT_PRESETS.auto;
  }

  // ── Helpers ─────────────────────────────────────────────

  private getCandidates(
    requiredCapabilities?: Partial<ModelCapabilities>,
    onlyProvider?: string,
  ): Array<{ provider: ProviderDescriptor; model: ModelDescriptor; account: ProviderAccount }> {
    const candidates: Array<{ provider: ProviderDescriptor; model: ModelDescriptor; account: ProviderAccount }> = [];

    for (const provider of this.registry.listEnabledProviders()) {
      // If user locked to a specific provider, skip others
      if (onlyProvider && provider.id !== onlyProvider) continue;

      // Filter by privacy
      if (this.config.privacy === 'local_only' && (provider.type as string) !== 'local') continue;
      if (this.config.privacy === 'configured' && (provider.type as string) === 'local') continue;

      // Check health
      if (provider.health.state === 'unavailable' || provider.health.state === 'auth_failed') continue;

      const accounts = this.registry.getHealthyAccounts(provider.id);

      for (const model of provider.models) {
        // Check capabilities
        let hasAllCaps = true;
        for (const [key, required] of Object.entries(requiredCapabilities || {})) {
          if (required && !(model.capabilities as unknown as Record<string, unknown>)[key]) {
            hasAllCaps = false;
            break;
          }
        }
        if (!hasAllCaps) continue;

        // Need at least one healthy account (or no accounts for local)
        if (provider.type === 'local' || accounts.length > 0) {
          candidates.push({
            provider,
            model,
            account: accounts[0] || { id: 'local', label: 'local', apiKey: '', health: { state: 'healthy', lastChecked: Date.now() } },
          });
        }
      }
    }

    return candidates;
  }

  private async getFallbacks(
    primaryProviderId: string,
    primaryModelId: string,
    requiredCapabilities?: Partial<ModelCapabilities>
  ): Promise<{ providerId: string; modelId: string }[]> {
    const candidates = this.getCandidates(requiredCapabilities || {});
    return candidates
      .filter((c) => !(c.provider.id === primaryProviderId && c.model.id === primaryModelId))
      .slice(0, 3)
      .map((c) => ({ providerId: c.provider.id, modelId: c.model.id }));
  }

  private isRetriableError(error?: string): boolean {
    if (!error) return true;
    const lower = error.toLowerCase();
    // Retriable: timeouts, rate limits, temporary failures
    if (lower.includes('timeout') || lower.includes('rate limit') || lower.includes('503') || lower.includes('429')) return true;
    // Not retriable: auth failures, bad requests
    if (lower.includes('401') || lower.includes('403') || lower.includes('invalid') || lower.includes('unauthorized')) return false;
    return true;
  }

  private buildRoutingReasons(
    score: RoutingScore,
    classification: TaskClassification
  ): string[] {
    const reasons: string[] = [];
    if (score.breakdown.taskFit > 0.7) reasons.push('Strong task fit');
    if (score.breakdown.quality > 0.8) reasons.push('High quality score');
    if (score.breakdown.reliability > 0.8) reasons.push('Healthy provider');
    if (score.breakdown.cost > 0.7) reasons.push('Cost-effective');
    if (score.breakdown.privacy > 0.8) reasons.push('Data stays local');
    if (classification.estimatedComplexity === 'low') reasons.push('Simple task — efficient routing');
    return reasons;
  }

  private recordRouting(entry: typeof this.routingHistory[0]): void {
    this.routingHistory.push(entry);
    // Keep last 100 entries
    if (this.routingHistory.length > 100) {
      this.routingHistory = this.routingHistory.slice(-100);
    }
  }

  getRoutingHistory(): typeof this.routingHistory {
    return [...this.routingHistory];
  }
}

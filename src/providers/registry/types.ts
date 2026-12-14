/**
 * Crown Code Model Orchestration — Core Types
 *
 * Normalized interface for 50+ providers, local models, and aggregators.
 */

// ── Health ────────────────────────────────────────────────────

export type HealthState = 'healthy' | 'degraded' | 'unknown' | 'rate_limited' | 'unavailable' | 'auth_failed';

export interface ProviderHealth {
  state: HealthState;
  lastChecked: number;
  latencyMs?: number;
  message?: string;
}

// ── Capabilities ──────────────────────────────────────────────

export interface ModelCapabilities {
  chat: boolean;
  coding: boolean;
  reasoning: boolean;
  vision: boolean;
  toolCalling: boolean;
  structuredOutput: boolean;
  streaming: boolean;
}

// ── Pricing ───────────────────────────────────────────────────

export interface ModelPricing {
  inputPerMillionTokens?: number;   // USD
  outputPerMillionTokens?: number;  // USD
  currency: string;
}

// ── Rate Limits ───────────────────────────────────────────────

export interface RateLimits {
  requestsPerMinute?: number;
  tokensPerMinute?: number;
  dailyLimit?: number;
  monthlyLimit?: number;
}

// ── Model Descriptor ──────────────────────────────────────────

export interface ModelDescriptor {
  id: string;               // e.g. "claude-sonnet-4-20250514"
  providerId: string;        // e.g. "anthropic"
  displayName: string;       // e.g. "Claude Sonnet 4"
  shortName?: string;        // e.g. "Sonnet 4"

  capabilities: ModelCapabilities;
  contextWindow?: number;
  maxOutputTokens?: number;

  pricing?: ModelPricing;
  qualityScore?: number;     // 0-100
  codingScore?: number;      // 0-100
  reasoningScore?: number;   // 0-100
  latencyScore?: number;     // 0-100
  reliabilityScore?: number; // 0-100

  tags?: string[];           // e.g. ["fast", "cheap", "local"]
}

// ── Account / Key ─────────────────────────────────────────────

export interface ProviderAccount {
  id: string;
  label: string;
  apiKey: string;            // never persisted in plaintext
  health: ProviderHealth;
  usage?: UsageSnapshot;
  rateLimitState?: {
    isLimited: boolean;
    retryAfter?: number;
  };
}

export interface UsageSnapshot {
  requestsToday?: number;
  tokensToday?: number;
  requestsThisMonth?: number;
  tokensThisMonth?: number;
  estimatedCostToday?: number;
  estimatedCostMonth?: number;
}

// ── Provider Descriptor ───────────────────────────────────────

export type ProviderType = 'cloud' | 'aggregator' | 'local' | 'custom';

export interface ProviderDescriptor {
  id: string;
  name: string;              // e.g. "Anthropic"
  type: ProviderType;
  baseUrl?: string;
  enabled: boolean;
  accounts: ProviderAccount[];
  health: ProviderHealth;
  models: ModelDescriptor[];
  lastModelScan?: number;
}

// ── Normalized Request / Response ─────────────────────────────

export interface NormalizedModelRequest {
  messages: ProviderMessage[];
  tools?: ToolDefinition[];
  model?: string;            // specific model override
  maxTokens?: number;
  temperature?: number;
  system?: string;
  stream: boolean;
}

export interface NormalizedModelResponse {
  text?: string;
  toolCalls?: { id: string; name: string; input: Record<string, unknown> }[];
  usage?: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  model?: string;
  providerId?: string;
  finishReason?: string;
}

export interface ModelEvent {
  type: 'text_delta' | 'tool_use' | 'tool_result' | 'message_stop' | 'error';
  delta?: string;
  toolCall?: { id: string; name: string; input: Record<string, unknown> };
  content?: string;
  error?: string;
  usage?: { inputTokens: number; outputTokens: number };
}

// ── Messages (re-export from provider types) ──────────────────

export interface ProviderMessage {
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string | ToolUseContent[];
  tool_use_id?: string;
}

export interface ToolUseContent {
  type: 'text' | 'tool_use' | 'tool_result';
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: string;
  is_error?: boolean;
}

export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export interface StreamOptions {
  maxTokens?: number;
  temperature?: number;
  system?: string;
}

// ── Task Classification ───────────────────────────────────────

export type TaskType =
  | 'simple_question'
  | 'small_code_edit'
  | 'large_refactor'
  | 'architecture_decision'
  | 'repo_analysis'
  | 'summarization'
  | 'tool_heavy'
  | 'unknown';

export interface TaskClassification {
  type: TaskType;
  confidence: number;        // 0-1
  requiredCapabilities: Partial<ModelCapabilities>;
  estimatedComplexity: 'low' | 'medium' | 'high';
  preferredContextWindow?: number;
}

// ── Routing Score ─────────────────────────────────────────────

export interface RoutingScore {
  providerId: string;
  modelId: string;
  totalScore: number;
  breakdown: {
    taskFit: number;
    quality: number;
    reliability: number;
    quotaAvailability: number;
    latency: number;
    cost: number;
    privacy: number;
  };
}

// ── Route Selection ───────────────────────────────────────────

export interface RouteSelection {
  primary: { providerId: string; modelId: string };
  fallbacks: { providerId: string; modelId: string }[];
  routingReason: string[];
  scores: RoutingScore[];
}

// ── Provider Adapter Interface ────────────────────────────────

export interface ModelProviderAdapter {
  id: string;
  name: string;
  type: ProviderType;

  /**
   * Discover available models
   */
  discoverModels(): Promise<ModelDescriptor[]>;

  /**
   * Check provider health
   */
  healthCheck(account?: ProviderAccount): Promise<ProviderHealth>;

  /**
   * Stream a completion
   */
  stream(
    request: NormalizedModelRequest,
    account: ProviderAccount
  ): AsyncIterable<ModelEvent>;

  /**
   * Get usage/quota info if available
   */
  getUsage?(account: ProviderAccount): Promise<UsageSnapshot>;
}

// ── Router Config ─────────────────────────────────────────────

export type RoutingMode = 'auto' | 'economy' | 'balanced' | 'quality' | 'local' | 'multi';
export type PrivacyMode = 'local_only' | 'configured' | 'any';
export type BudgetMode = 'low' | 'balanced' | 'quality' | 'unlimited';

export interface RouterConfig {
  mode: RoutingMode;
  privacy: PrivacyMode;
  budget: BudgetMode;
  explicitModel?: { providerId: string; modelId: string };
  explicitProvider?: string;  // Lock routing to a specific provider
  taskOverrides?: Partial<Record<TaskType, { providerId: string; modelId: string }>>;
}

/**
 * OpenAI-Compatible Provider Adapter
 *
 * A reusable adapter for any provider exposing an OpenAI-compatible API.
 * This single adapter handles: Groq, Together, Fireworks, DeepSeek,
 * Mistral, Ollama (via v1), OpenRouter, and many more.
 *
 * Converts normalized messages to proper OpenAI format including
 * tool result handling.
 */

import type {
  ModelProviderAdapter,
  ModelDescriptor,
  ProviderHealth,
  ProviderAccount,
  NormalizedModelRequest,
  ModelEvent,
  ModelCapabilities,
  ModelPricing,
} from '../registry/types.js';

export interface OpenAICompatibleConfig {
  id: string;
  name: string;
  baseUrl: string;
  authHeader?: string;
  authPrefix?: string;
  defaultModel?: string;
  supportsToolCalling?: boolean;
  supportsStreaming?: boolean;
  discoverModelsPath?: string;
  chatPath?: string;
  extraHeaders?: Record<string, string>;
  models?: ModelDescriptor[];
  pricing?: Record<string, ModelPricing>;
}

export class OpenAICompatibleProvider implements ModelProviderAdapter {
  id: string;
  name: string;
  type = 'cloud' as const;
  private config: OpenAICompatibleConfig;

  constructor(config: OpenAICompatibleConfig) {
    this.id = config.id;
    this.name = config.name;
    this.config = {
      authHeader: 'Authorization',
      authPrefix: 'Bearer ',
      discoverModelsPath: '/v1/models',
      chatPath: '/v1/chat/completions',
      supportsToolCalling: true,
      supportsStreaming: true,
      ...config,
    };
  }

  async discoverModels(): Promise<ModelDescriptor[]> {
    if (this.config.models && this.config.models.length > 0) {
      return this.config.models;
    }

    try {
      const response = await fetch(`${this.config.baseUrl}${this.config.discoverModelsPath}`, {
        headers: {
          [this.config.authHeader!]: `${this.config.authPrefix}dummy`,
          ...this.config.extraHeaders,
        },
      });

      if (!response.ok) return [];

      const data = await response.json() as { data?: { id: string }[] };
      const models = (data.data || []).map((m) => this.modelIdToDescriptor(m.id));
      return models;
    } catch {
      return [];
    }
  }

  async healthCheck(account?: ProviderAccount): Promise<ProviderHealth> {
    const startTime = Date.now();
    try {
      const response = await fetch(`${this.config.baseUrl}${this.config.discoverModelsPath}`, {
        method: 'GET',
        headers: this.buildHeaders(account),
        signal: AbortSignal.timeout(5000),
      });

      const latencyMs = Date.now() - startTime;

      if (response.status === 401 || response.status === 403) {
        return { state: 'auth_failed', lastChecked: Date.now(), latencyMs };
      }
      if (response.status === 429) {
        return { state: 'rate_limited', lastChecked: Date.now(), latencyMs };
      }
      if (!response.ok) {
        return { state: 'degraded', lastChecked: Date.now(), latencyMs, message: `HTTP ${response.status}` };
      }

      return { state: 'healthy', lastChecked: Date.now(), latencyMs };
    } catch (error) {
      return {
        state: 'unavailable',
        lastChecked: Date.now(),
        latencyMs: Date.now() - startTime,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async *stream(
    request: NormalizedModelRequest,
    account: ProviderAccount,
  ): AsyncIterable<ModelEvent> {
    const model = request.model || this.config.defaultModel || 'default';

    // Convert messages to OpenAI format
    const messages = this.convertMessages(request);

    const body: Record<string, unknown> = {
      model,
      messages,
      stream: true,
    };

    if (request.maxTokens) body.max_tokens = request.maxTokens;
    if (request.temperature !== undefined) body.temperature = request.temperature;

    if (request.tools && request.tools.length > 0 && this.config.supportsToolCalling) {
      body.tools = request.tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.input_schema,
        },
      }));
    }

    try {
      const response = await fetch(`${this.config.baseUrl}${this.config.chatPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          [this.config.authHeader!]: `${this.config.authPrefix}${account.apiKey}`,
          ...this.config.extraHeaders,
        },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const errorBody = await response.text();
        yield { type: 'error', error: `API error ${response.status}: ${errorBody.slice(0, 500)}` };
        return;
      }

      if (!response.body) {
        yield { type: 'error', error: 'No response body' };
        return;
      }

      yield* this.readSSEStream(response.body);
    } catch (error) {
      yield { type: 'error', error: error instanceof Error ? error.message : String(error) };
    }
  }

  // ── Message Conversion ─────────────────────────────────────

  private convertMessages(request: NormalizedModelRequest): Array<Record<string, unknown>> {
    const messages: Array<Record<string, unknown>> = [];

    if (request.system) {
      messages.push({ role: 'system', content: request.system });
    }

    for (const msg of request.messages) {
      // String content
      if (typeof msg.content === 'string') {
        messages.push({ role: msg.role, content: msg.content });
        continue;
      }

      // Array content blocks
      if (Array.isArray(msg.content)) {
        const blocks = msg.content as unknown as Array<Record<string, unknown>>;

        // Tool results → 'tool' role messages
        const toolResults = blocks.filter((b) => b.type === 'tool_result');
        if (toolResults.length > 0) {
          for (const tr of toolResults) {
            messages.push({
              role: 'tool',
              tool_call_id: String(tr.tool_use_id || ''),
              content: String(tr.content || ''),
            });
          }
          continue;
        }

        // Tool use blocks → assistant message with tool_calls
        const toolUses = blocks.filter((b) => b.type === 'tool_use') as unknown as Array<Record<string, unknown>>;
        const textBlocks = blocks.filter((b) => b.type === 'text') as unknown as Array<Record<string, unknown>>;

        if (toolUses.length > 0) {
          const assistantMsg: Record<string, unknown> = { role: 'assistant' };

          const textParts = textBlocks.map((b) => String(b.text || ''));
          if (textParts.length > 0) {
            assistantMsg.content = textParts.join('\n');
          }

          assistantMsg.tool_calls = toolUses.map((tu) => ({
            id: tu.id,
            type: 'function',
            function: {
              name: tu.name,
              arguments: JSON.stringify(tu.input || {}),
            },
          }));

          messages.push(assistantMsg);
          continue;
        }

        // Plain text
        const textParts = textBlocks.filter((b) => b.text).map((b) => String(b.text));
        if (textParts.length > 0) {
          messages.push({ role: msg.role, content: textParts.join('\n') });
        }
      }
    }

    return messages;
  }

  private async *readSSEStream(body: ReadableStream<Uint8Array>): AsyncIterable<ModelEvent> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const toolCalls = new Map<number, { id: string; name: string; args: string }>();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const data = line.slice(6).trim();
        if (data === '[DONE]') {
          for (const [, tc] of toolCalls) {
            if (tc.name) {
              try {
                const input = JSON.parse(tc.args);
                yield { type: 'tool_use', toolCall: { id: tc.id, name: tc.name, input } };
              } catch { /* skip */ }
            }
          }
          yield { type: 'message_stop' };
          return;
        }

        try {
          const event = JSON.parse(data);
          const choice = event.choices?.[0];
          if (!choice) continue;

          const delta = choice.delta;
          if (!delta) continue;

          if (delta.content) {
            yield { type: 'text_delta', delta: delta.content };
          }

          if (delta.tool_calls) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              if (!toolCalls.has(idx)) {
                toolCalls.set(idx, { id: tc.id || `call_${idx}`, name: '', args: '' });
              }
              const existing = toolCalls.get(idx)!;
              if (tc.id) existing.id = tc.id;
              if (tc.function?.name) existing.name = tc.function.name;
              if (tc.function?.arguments) existing.args += tc.function.arguments;
            }
          }

          if (choice.finish_reason === 'tool_calls') {
            for (const [, tc] of toolCalls) {
              if (tc.name) {
                try {
                  const input = JSON.parse(tc.args);
                  yield { type: 'tool_use', toolCall: { id: tc.id, name: tc.name, input } };
                } catch { /* skip */ }
              }
            }
          }
        } catch { /* skip malformed */ }
      }
    }

    yield { type: 'message_stop' };
  }

  private buildHeaders(account?: ProviderAccount): Record<string, string> {
    const headers: Record<string, string> = { ...this.config.extraHeaders };
    if (account) {
      headers[this.config.authHeader!] = `${this.config.authPrefix}${account.apiKey}`;
    }
    return headers;
  }

  private modelIdToDescriptor(modelId: string): ModelDescriptor {
    const caps: ModelCapabilities = {
      chat: true,
      coding: true,
      reasoning: true,
      vision: false,
      toolCalling: this.config.supportsToolCalling ?? false,
      structuredOutput: false,
      streaming: this.config.supportsStreaming ?? true,
    };

    const pricing = this.config.pricing?.[modelId];

    return {
      id: modelId,
      providerId: this.id,
      displayName: modelId,
      capabilities: caps,
      pricing: pricing ? { ...pricing, currency: 'USD' } : undefined,
    };
  }
}

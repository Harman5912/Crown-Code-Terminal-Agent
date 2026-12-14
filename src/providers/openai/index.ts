/**
 * OpenAI API provider for Crown Code
 *
 * Implements ModelProviderAdapter for integration with the Provider Registry.
 * Supports GPT-4o, GPT-4, and other OpenAI models.
 */

import type {
  ModelProviderAdapter,
  ModelDescriptor,
  ProviderHealth,
  ProviderAccount,
  NormalizedModelRequest,
  ModelEvent,
} from '../registry/types.js';

export class OpenAIProvider implements ModelProviderAdapter {
  id = 'openai';
  name = 'OpenAI';
  type = 'cloud' as const;

  private defaultModel: string;
  private baseUrl: string;

  constructor(config?: { model?: string; baseUrl?: string }) {
    this.defaultModel = config?.model || 'gpt-4o';
    this.baseUrl = config?.baseUrl || 'https://api.openai.com';
  }

  // ── Discovery ──────────────────────────────────────────────

  async discoverModels(): Promise<ModelDescriptor[]> {
    return KNOWN_MODELS.map((m) => ({ ...m, providerId: 'openai' }));
  }

  // ── Health Check ───────────────────────────────────────────

  async healthCheck(account?: ProviderAccount): Promise<ProviderHealth> {
    const startTime = Date.now();
    const apiKey = account?.apiKey || process.env.OPENAI_API_KEY || '';

    if (!apiKey) {
      return { state: 'auth_failed', lastChecked: Date.now(), message: 'No API key configured' };
    }

    try {
      const response = await fetch(`${this.baseUrl}/v1/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(10000),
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

  // ── Stream ─────────────────────────────────────────────────

  async *stream(
    request: NormalizedModelRequest,
    account: ProviderAccount,
  ): AsyncIterable<ModelEvent> {
    const apiKey = account.apiKey;
    if (!apiKey) {
      yield { type: 'error', error: 'OpenAI API key not configured.' };
      return;
    }

    const model = request.model || this.defaultModel;

    // Convert messages to OpenAI format
    const messages = this.convertMessages(request);

    const body: Record<string, unknown> = {
      model,
      max_tokens: request.maxTokens || 16384,
      messages,
      stream: true,
    };

    if (request.temperature !== undefined) {
      body.temperature = request.temperature;
    }

    if (request.tools && request.tools.length > 0) {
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
      const response = await fetch(`${this.baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const errorBody = await response.text();
        yield { type: 'error', error: `OpenAI API error ${response.status}: ${errorBody.slice(0, 500)}` };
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

  /**
   * Convert normalized messages to OpenAI format.
   *
   * OpenAI expects:
   *  - system messages
   *  - user messages (plain text)
   *  - assistant messages (text + optional tool_calls)
   *  - tool messages (role: 'tool', tool_call_id, content)
   */
  private convertMessages(request: NormalizedModelRequest): Array<{ role: string; content?: string; tool_calls?: unknown[]; tool_call_id?: string }> {
    const messages: Array<{ role: string; content?: string; tool_calls?: unknown[]; tool_call_id?: string }> = [];

    // System prompt goes as system message
    if (request.system) {
      messages.push({ role: 'system', content: request.system });
    }

    for (const msg of request.messages) {
      // String content — simple message
      if (typeof msg.content === 'string') {
        messages.push({ role: msg.role, content: msg.content });
        continue;
      }

      // Array of content blocks
      if (Array.isArray(msg.content)) {
        const blocks = msg.content as unknown as Array<Record<string, unknown>>;

        // Check for tool_result blocks → convert to 'tool' role messages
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

        // Check for tool_use blocks → assistant message with tool_calls
        const toolUses = blocks.filter((b) => b.type === 'tool_use') as unknown as Array<Record<string, unknown>>;
        const textBlocks = blocks.filter((b) => b.type === 'text') as unknown as Array<Record<string, unknown>>;

        if (toolUses.length > 0) {
          const assistantMsg: { role: string; content?: string; tool_calls?: unknown[] } = {
            role: 'assistant',
          };

          // Text content
          const textParts = textBlocks.map((b) => String(b.text || ''));
          if (textParts.length > 0) {
            assistantMsg.content = textParts.join('\n');
          }

          // Tool calls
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

        // Plain text content blocks — flatten to string
        const textParts = textBlocks
          .filter((b) => b.text)
          .map((b) => String(b.text));
        if (textParts.length > 0) {
          messages.push({
            role: msg.role,
            content: textParts.join('\n'),
          });
        }
      }
    }

    return messages;
  }

  // ── SSE Parsing ────────────────────────────────────────────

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
          // Flush accumulated tool calls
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

          // Text content
          if (delta.content) {
            yield { type: 'text_delta', delta: delta.content };
          }

          // Tool calls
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

          // Finish reason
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
        } catch { /* skip malformed events */ }
      }
    }

    yield { type: 'message_stop' };
  }
}

// ── Known OpenAI Models ────────────────────────────────────

const KNOWN_MODELS: ModelDescriptor[] = [
  {
    id: 'gpt-4o',
    providerId: 'openai',
    displayName: 'GPT-4o',
    shortName: '4o',
    capabilities: { chat: true, coding: true, reasoning: true, vision: true, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 128000,
    maxOutputTokens: 16384,
    pricing: { inputPerMillionTokens: 2.5, outputPerMillionTokens: 10, currency: 'USD' },
    codingScore: 88,
    reasoningScore: 85,
    latencyScore: 85,
    reliabilityScore: 95,
  },
  {
    id: 'gpt-4o-mini',
    providerId: 'openai',
    displayName: 'GPT-4o Mini',
    shortName: '4o Mini',
    capabilities: { chat: true, coding: true, reasoning: true, vision: true, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 128000,
    maxOutputTokens: 16384,
    pricing: { inputPerMillionTokens: 0.15, outputPerMillionTokens: 0.6, currency: 'USD' },
    codingScore: 72,
    reasoningScore: 70,
    latencyScore: 95,
    reliabilityScore: 95,
    tags: ['fast', 'cheap'],
  },
  {
    id: 'o1',
    providerId: 'openai',
    displayName: 'o1',
    shortName: 'o1',
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: false, structuredOutput: false, streaming: true },
    contextWindow: 200000,
    maxOutputTokens: 100000,
    pricing: { inputPerMillionTokens: 15, outputPerMillionTokens: 60, currency: 'USD' },
    codingScore: 94,
    reasoningScore: 96,
    latencyScore: 40,
    reliabilityScore: 90,
    tags: ['reasoning'],
  },
  {
    id: 'o3-mini',
    providerId: 'openai',
    displayName: 'o3-mini',
    shortName: 'o3-mini',
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: false, structuredOutput: false, streaming: true },
    contextWindow: 200000,
    maxOutputTokens: 100000,
    pricing: { inputPerMillionTokens: 1.1, outputPerMillionTokens: 4.4, currency: 'USD' },
    codingScore: 88,
    reasoningScore: 90,
    latencyScore: 60,
    reliabilityScore: 90,
    tags: ['reasoning', 'cheap'],
  },
];

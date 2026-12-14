/**
 * Anthropic API provider for Crown Code
 *
 * Implements ModelProviderAdapter for integration with the Provider Registry
 * and Crown Router. Supports streaming, tool calling, and health checks.
 *
 * Handles Anthropic's unique message format:
 *  - tool_result blocks inside user messages
 *  - tool_use blocks inside assistant messages
 *  - System prompt as separate field
 */

import type {
  ModelProviderAdapter,
  ModelDescriptor,
  ProviderHealth,
  ProviderAccount,
  NormalizedModelRequest,
  ModelEvent,
} from '../registry/types.js';

export class AnthropicProvider implements ModelProviderAdapter {
  id = 'anthropic';
  name = 'Anthropic';
  type = 'cloud' as const;

  private defaultModel: string;
  private baseUrl: string;

  constructor(config?: { model?: string; baseUrl?: string }) {
    this.defaultModel = config?.model || 'claude-sonnet-4-20250514';
    this.baseUrl = config?.baseUrl || 'https://api.anthropic.com';
  }

  // ── Discovery ──────────────────────────────────────────────

  async discoverModels(): Promise<ModelDescriptor[]> {
    return KNOWN_MODELS.map((m) => ({
      ...m,
      providerId: 'anthropic',
    }));
  }

  // ── Health Check ───────────────────────────────────────────

  async healthCheck(account?: ProviderAccount): Promise<ProviderHealth> {
    const startTime = Date.now();
    const apiKey = account?.apiKey || process.env.ANTHROPIC_API_KEY || '';

    if (!apiKey) {
      return { state: 'auth_failed', lastChecked: Date.now(), message: 'No API key configured' };
    }

    try {
      const response = await fetch(`${this.baseUrl}/v1/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: this.defaultModel,
          max_tokens: 1,
          messages: [{ role: 'user', content: 'hi' }],
        }),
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
      yield { type: 'error', error: 'Anthropic API key not configured.' };
      return;
    }

    const model = request.model || this.defaultModel;

    // Convert messages to Anthropic format
    const messages = this.convertMessages(request.messages);

    const body: Record<string, unknown> = {
      model,
      max_tokens: request.maxTokens || 16384,
      messages,
      stream: true,
    };

    if (request.system) {
      body.system = request.system;
    }

    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.input_schema,
      }));
    }

    try {
      const response = await fetch(`${this.baseUrl}/v1/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const errorBody = await response.text();
        yield { type: 'error', error: `Anthropic API error ${response.status}: ${errorBody.slice(0, 500)}` };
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

  // ── Message Conversion ──────────────────────────────────────

  /**
   * Convert normalized messages to Anthropic format.
   *
   * Anthropic expects:
   *  - assistant messages with text + tool_use content blocks
   *  - user messages with text + tool_result content blocks
   *  - Consecutive same-role messages merged
   */
  private convertMessages(
    messages: Array<{ role: string; content: unknown }>
  ): Array<{ role: string; content: unknown }> {
    const result: Array<{ role: string; content: unknown }> = [];

    for (const msg of messages) {
      // Already a string — simple user/assistant message
      if (typeof msg.content === 'string') {
        if (msg.content.trim()) {
          result.push({
            role: msg.role === 'tool' ? 'user' : msg.role,
            content: msg.content,
          });
        }
        continue;
      }

      // Array of content blocks
      if (Array.isArray(msg.content)) {
        const blocks = msg.content as Array<Record<string, unknown>>;

        // Check if this has tool_result blocks
        const hasToolResults = blocks.some((b) => b.type === 'tool_result');
        if (hasToolResults) {
          // Tool results go in a user message
          const toolResultBlocks = blocks
            .filter((b) => b.type === 'tool_result')
            .map((b) => ({
              type: 'tool_result',
              tool_use_id: b.tool_use_id,
              content: String(b.content || ''),
              is_error: b.is_error || false,
            }));

          result.push({
            role: 'user',
            content: toolResultBlocks,
          });
          continue;
        }

        // Check if this has tool_use blocks (assistant message)
        const hasToolUse = blocks.some((b) => b.type === 'tool_use');
        if (hasToolUse) {
          const contentBlocks: unknown[] = [];

          for (const block of blocks) {
            if (block.type === 'text' && block.text) {
              contentBlocks.push({ type: 'text', text: block.text });
            } else if (block.type === 'tool_use') {
              contentBlocks.push({
                type: 'tool_use',
                id: block.id,
                name: block.name,
                input: block.input || {},
              });
            }
          }

          if (contentBlocks.length > 0) {
            result.push({
              role: 'assistant',
              content: contentBlocks,
            });
          }
          continue;
        }

        // Plain text content blocks — flatten to string
        const textParts = blocks
          .filter((b) => b.type === 'text' && b.text)
          .map((b) => String(b.text));
        if (textParts.length > 0) {
          result.push({
            role: msg.role,
            content: textParts.join('\n'),
          });
        }
      }
    }

    return result;
  }

  // ── SSE Parsing ────────────────────────────────────────────

  private async *readSSEStream(body: ReadableStream<Uint8Array>): AsyncIterable<ModelEvent> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let currentToolId = '';
    let currentToolName = '';
    let toolInputJson = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const data = line.slice(6).trim();
        if (data === '[DONE]') continue;

        try {
          const event = JSON.parse(data) as Record<string, unknown>;

          switch (event.type) {
            case 'content_block_start': {
              const block = event.content_block as Record<string, unknown> | undefined;
              if (block?.type === 'tool_use') {
                currentToolId = String(block.id || '');
                currentToolName = String(block.name || '');
                toolInputJson = '';
              }
              break;
            }

            case 'content_block_delta': {
              const delta = event.delta as Record<string, unknown> | undefined;
              if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
                yield { type: 'text_delta', delta: delta.text };
              }
              if (delta?.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
                toolInputJson += delta.partial_json;
              }
              break;
            }

            case 'content_block_stop': {
              if (currentToolId && currentToolName) {
                try {
                  const input = toolInputJson ? JSON.parse(toolInputJson) : {};
                  yield {
                    type: 'tool_use',
                    toolCall: { id: currentToolId, name: currentToolName, input },
                  };
                } catch {
                  // Skip malformed tool args
                }
                currentToolId = '';
                currentToolName = '';
                toolInputJson = '';
              }
              break;
            }

            case 'message_stop':
              yield { type: 'message_stop' };
              return;

            case 'error':
              yield { type: 'error', error: String(event.error || 'Unknown error') };
              return;
          }
        } catch {
          // Skip malformed events
        }
      }
    }

    yield { type: 'message_stop' };
  }
}

// ── Known Anthropic Models ─────────────────────────────────

const KNOWN_MODELS: ModelDescriptor[] = [
  {
    id: 'claude-sonnet-4-20250514',
    providerId: 'anthropic',
    displayName: 'Claude Sonnet 4',
    shortName: 'Sonnet 4',
    capabilities: { chat: true, coding: true, reasoning: true, vision: true, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 200000,
    maxOutputTokens: 16384,
    pricing: { inputPerMillionTokens: 3, outputPerMillionTokens: 15, currency: 'USD' },
    codingScore: 92,
    reasoningScore: 88,
    latencyScore: 80,
    reliabilityScore: 95,
  },
  {
    id: 'claude-3-5-sonnet-20241022',
    providerId: 'anthropic',
    displayName: 'Claude 3.5 Sonnet',
    shortName: '3.5 Sonnet',
    capabilities: { chat: true, coding: true, reasoning: true, vision: true, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 200000,
    maxOutputTokens: 16384,
    pricing: { inputPerMillionTokens: 3, outputPerMillionTokens: 15, currency: 'USD' },
    codingScore: 90,
    reasoningScore: 86,
    latencyScore: 82,
    reliabilityScore: 95,
  },
  {
    id: 'claude-3-5-haiku-20241022',
    providerId: 'anthropic',
    displayName: 'Claude 3.5 Haiku',
    shortName: '3.5 Haiku',
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 200000,
    maxOutputTokens: 8192,
    pricing: { inputPerMillionTokens: 0.8, outputPerMillionTokens: 4, currency: 'USD' },
    codingScore: 75,
    reasoningScore: 72,
    latencyScore: 95,
    reliabilityScore: 95,
    tags: ['fast', 'cheap'],
  },
];

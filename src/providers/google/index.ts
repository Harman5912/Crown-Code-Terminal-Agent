/**
 * Google AI (Gemini) provider for Crown Code
 *
 * Supports Gemini models via Google's Generative AI API.
 * Handles Gemini's unique format:
 *  - Uppercase types (STRING, OBJECT)
 *  - required at schema level
 *  - functionResponse in user messages for tool results
 */

import type {
  ModelProviderAdapter,
  ModelDescriptor,
  ProviderHealth,
  ProviderAccount,
  NormalizedModelRequest,
  ModelEvent,
} from '../registry/types.js';

export class GoogleProvider implements ModelProviderAdapter {
  id = 'google';
  name = 'Google';
  type = 'cloud' as const;

  private defaultModel: string;
  private apiKey: string;

  constructor(config?: { model?: string; apiKey?: string }) {
    this.defaultModel = config?.model || 'gemini-2.5-flash';
    this.apiKey = config?.apiKey || process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || '';
  }

  async discoverModels(): Promise<ModelDescriptor[]> {
    return KNOWN_MODELS.map((m) => ({ ...m, providerId: 'google' }));
  }

  async healthCheck(account?: ProviderAccount): Promise<ProviderHealth> {
    const startTime = Date.now();
    const key = account?.apiKey || this.apiKey;
    if (!key) {
      return { state: 'auth_failed', lastChecked: Date.now(), message: 'No API key configured' };
    }

    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${key}`,
        { signal: AbortSignal.timeout(10000) }
      );

      const latencyMs = Date.now() - startTime;
      if (response.status === 400 || response.status === 403) {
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
    const apiKey = account.apiKey;
    if (!apiKey) {
      yield { type: 'error', error: 'Google API key not configured.' };
      return;
    }

    const model = request.model || this.defaultModel;

    // Convert messages to Gemini format
    const { contents, toolResults } = this.convertMessages(request.messages);

    const body: Record<string, unknown> = {
      contents,
      generationConfig: {
        maxOutputTokens: request.maxTokens || 16384,
      },
    };

    if (request.system) {
      body.systemInstruction = { parts: [{ text: request.system }] };
    }

    if (request.tools && request.tools.length > 0) {
      body.tools = [{
        functionDeclarations: request.tools.map((t) => ({
          name: t.name,
          description: t.description,
          parameters: convertToGoogleSchema(t.input_schema),
        })),
      }];
    }

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${apiKey}`;

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const errorBody = await response.text();
        yield { type: 'error', error: `Google API error ${response.status}: ${errorBody.slice(0, 500)}` };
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

  private convertMessages(
    messages: Array<{ role: string; content: unknown }>
  ): { contents: Array<{ role: string; parts: unknown[] }>; toolResults: Array<{ name: string; response: unknown }> } {
    const contents: Array<{ role: string; parts: unknown[] }> = [];
    const toolResults: Array<{ name: string; response: unknown }> = [];

    for (const msg of messages) {
      // String content
      if (typeof msg.content === 'string') {
        if (msg.content.trim()) {
          contents.push({
            role: msg.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: msg.content }],
          });
        }
        continue;
      }

      // Array content blocks
      if (Array.isArray(msg.content)) {
        const blocks = msg.content as Array<Record<string, unknown>>;

        // Tool results → functionResponse in user message
        const toolResultBlocks = blocks.filter((b) => b.type === 'tool_result');
        if (toolResultBlocks.length > 0) {
          const parts = toolResultBlocks.map((tr) => ({
            functionResponse: {
              name: String(tr.functionName || tr.name || 'unknown'),
              response: {
                result: String(tr.content || ''),
                error: tr.is_error ? String(tr.content || '') : undefined,
              },
            },
          }));

          contents.push({ role: 'user', parts });
          continue;
        }

        // Tool use blocks → model response with functionCall
        const toolUseBlocks = blocks.filter((b) => b.type === 'tool_use');
        const textBlocks = blocks.filter((b) => b.type === 'text');

        if (toolUseBlocks.length > 0) {
          const parts: unknown[] = [];

          // Text before tool calls
          const textParts = textBlocks.filter((b) => b.text).map((b) => ({ text: String(b.text) }));
          if (textParts.length > 0) parts.push(...textParts);

          // Function calls
          for (const tu of toolUseBlocks) {
            parts.push({
              functionCall: {
                name: tu.name,
                args: tu.input || {},
              },
            });
          }

          if (parts.length > 0) {
            contents.push({ role: 'model', parts });
          }
          continue;
        }

        // Plain text content
        const textParts = blocks
          .filter((b) => b.type === 'text' && b.text)
          .map((b) => ({ text: String(b.text) }));
        if (textParts.length > 0) {
          contents.push({
            role: msg.role === 'assistant' ? 'model' : 'user',
            parts: textParts,
          });
        }
      }
    }

    return { contents, toolResults };
  }

  private async *readSSEStream(body: ReadableStream<Uint8Array>): AsyncIterable<ModelEvent> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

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
          const event = JSON.parse(data);
          const candidate = event.candidates?.[0];
          if (!candidate) continue;

          const content = candidate.content;
          if (content?.parts) {
            for (const part of content.parts) {
              if (part.text) {
                yield { type: 'text_delta', delta: part.text };
              }
              if (part.functionCall) {
                yield {
                  type: 'tool_use',
                  toolCall: {
                    id: `google_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                    name: part.functionCall.name,
                    input: part.functionCall.args || {},
                  },
                };
              }
            }
          }

          if (candidate.finishReason === 'STOP') {
            yield { type: 'message_stop' };
            return;
          }
        } catch { /* skip malformed */ }
      }
    }

    yield { type: 'message_stop' };
  }
}

// ── Known Google Models ──────────────────────────────────────

const KNOWN_MODELS: ModelDescriptor[] = [
  {
    id: 'gemini-2.5-flash',
    providerId: 'google',
    displayName: 'Gemini 2.5 Flash',
    shortName: 'Flash 2.5',
    capabilities: { chat: true, coding: true, reasoning: true, vision: true, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    pricing: { inputPerMillionTokens: 0.15, outputPerMillionTokens: 0.6, currency: 'USD' },
    codingScore: 85,
    reasoningScore: 86,
    latencyScore: 88,
    reliabilityScore: 90,
    tags: ['fast', 'cheap'],
  },
  {
    id: 'gemini-2.5-pro',
    providerId: 'google',
    displayName: 'Gemini 2.5 Pro',
    shortName: 'Pro 2.5',
    capabilities: { chat: true, coding: true, reasoning: true, vision: true, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    pricing: { inputPerMillionTokens: 1.25, outputPerMillionTokens: 10, currency: 'USD' },
    codingScore: 90,
    reasoningScore: 92,
    latencyScore: 70,
    reliabilityScore: 90,
  },
  {
    id: 'gemini-2.0-flash',
    providerId: 'google',
    displayName: 'Gemini 2.0 Flash',
    shortName: 'Flash 2.0',
    capabilities: { chat: true, coding: true, reasoning: true, vision: true, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 1048576,
    maxOutputTokens: 8192,
    pricing: { inputPerMillionTokens: 0.075, outputPerMillionTokens: 0.3, currency: 'USD' },
    codingScore: 82,
    reasoningScore: 80,
    latencyScore: 92,
    reliabilityScore: 90,
    tags: ['fast', 'cheap'],
  },
];

// ── Google Schema Converter ──────────────────────────────

/**
 * Convert OpenAI-style JSON Schema to Google's format.
 *
 * Key differences:
 *  - Types must be UPPERCASE: STRING, OBJECT, NUMBER, BOOLEAN, ARRAY
 *  - 'required' is an array at the schema level (not per-property boolean)
 *  - No extra fields like 'additionalProperties'
 */
function convertToGoogleSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  // Convert top-level type
  if (schema.type && typeof schema.type === 'string') {
    result.type = schema.type.toUpperCase();
  }

  // Convert properties
  if (schema.properties && typeof schema.properties === 'object') {
    const props = schema.properties as Record<string, Record<string, unknown>>;
    const convertedProps: Record<string, Record<string, unknown>> = {};
    const requiredFields: string[] = [];

    for (const [key, prop] of Object.entries(props)) {
      const cp: Record<string, unknown> = {};
      if (prop.type && typeof prop.type === 'string') cp.type = prop.type.toUpperCase();
      if (prop.description) cp.description = prop.description;
      if (prop.enum) cp.enum = prop.enum;
      convertedProps[key] = cp;

      // Collect required fields (OpenAI puts 'required: true' on each property)
      if (prop.required === true) {
        requiredFields.push(key);
      }
    }
    result.properties = convertedProps;

    // Set required array at schema level
    if (Array.isArray(schema.required)) {
      result.required = schema.required;
    } else if (requiredFields.length > 0) {
      result.required = requiredFields;
    }
  }

  return result;
}

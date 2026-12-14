/**
 * NVIDIA NIM provider for Crown Code
 *
 * Supports NVIDIA's inference models via their API.
 * Uses OpenAI-compatible endpoint at https://integrate.api.nvidia.com/v1
 */

import type {
  ModelProviderAdapter,
  ModelDescriptor,
  ProviderHealth,
  ProviderAccount,
  NormalizedModelRequest,
  ModelEvent,
} from '../registry/types.js';

export class NvidiaProvider implements ModelProviderAdapter {
  id = 'nvidia';
  name = 'NVIDIA NIM';
  type = 'cloud' as const;

  private defaultModel: string;
  private baseUrl: string;

  constructor(config?: { model?: string; baseUrl?: string }) {
    this.defaultModel = config?.model || 'nvidia/llama-3.1-nemotron-70b-instruct';
    this.baseUrl = config?.baseUrl || 'https://integrate.api.nvidia.com/v1';
  }

  async discoverModels(): Promise<ModelDescriptor[]> {
    return KNOWN_MODELS.map((m) => ({ ...m, providerId: 'nvidia' }));
  }

  async healthCheck(account?: ProviderAccount): Promise<ProviderHealth> {
    const startTime = Date.now();
    const key = account?.apiKey || process.env.NVIDIA_API_KEY || '';
    if (!key) {
      return { state: 'auth_failed', lastChecked: Date.now(), message: 'No API key configured' };
    }

    try {
      const response = await fetch(`${this.baseUrl}/models`, {
        headers: { Authorization: `Bearer ${key}` },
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

  async *stream(
    request: NormalizedModelRequest,
    account: ProviderAccount,
  ): AsyncIterable<ModelEvent> {
    const apiKey = account.apiKey;
    if (!apiKey) {
      yield { type: 'error', error: 'NVIDIA API key not configured.' };
      return;
    }

    const model = request.model || this.defaultModel;

    // Build messages
    const messages: Array<{ role: string; content: string }> = [];
    if (request.system) {
      messages.push({ role: 'system', content: request.system });
    }

    for (const msg of request.messages) {
      if (typeof msg.content === 'string') {
        messages.push({ role: msg.role, content: msg.content });
      } else {
        const textParts = msg.content
          .filter((c) => c.type === 'text' && c.text)
          .map((c) => c.text!);
        if (textParts.length > 0) {
          messages.push({ role: msg.role, content: textParts.join('\n') });
        }
      }
    }

    const body: Record<string, unknown> = {
      model,
      messages,
      max_tokens: request.maxTokens || 8192,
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
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const errorBody = await response.text();
        yield { type: 'error', error: `NVIDIA API error ${response.status}: ${errorBody.slice(0, 500)}` };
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
}

// ── Known NVIDIA NIM Models ─────────────────────────────────

const KNOWN_MODELS: ModelDescriptor[] = [
  {
    id: 'nvidia/llama-3.1-nemotron-70b-instruct',
    providerId: 'nvidia',
    displayName: 'Nemotron 70B',
    shortName: 'Nemotron 70B',
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 131072,
    maxOutputTokens: 4096,
    codingScore: 82,
    reasoningScore: 84,
    latencyScore: 70,
    reliabilityScore: 88,
  },
  {
    id: 'nvidia/llama-3.3-70b-instruct',
    providerId: 'nvidia',
    displayName: 'Llama 3.3 70B',
    shortName: 'Llama 3.3 70B',
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 131072,
    maxOutputTokens: 4096,
    codingScore: 80,
    reasoningScore: 82,
    latencyScore: 75,
    reliabilityScore: 88,
  },
  {
    id: 'nvidia/llama-3.1-8b-instruct',
    providerId: 'nvidia',
    displayName: 'Llama 3.1 8B',
    shortName: 'Llama 3.1 8B',
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 131072,
    maxOutputTokens: 4096,
    codingScore: 65,
    reasoningScore: 63,
    latencyScore: 92,
    reliabilityScore: 90,
    tags: ['fast', 'cheap'],
  },
  {
    id: 'nvidia/deepseek-r1',
    providerId: 'nvidia',
    displayName: 'DeepSeek R1 (NVIDIA)',
    shortName: 'DS R1',
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: false, structuredOutput: false, streaming: true },
    contextWindow: 131072,
    maxOutputTokens: 16384,
    codingScore: 88,
    reasoningScore: 90,
    latencyScore: 55,
    reliabilityScore: 85,
    tags: ['reasoning'],
  },
  {
    id: 'nvidia/mistral-nemo-12b-instruct',
    providerId: 'nvidia',
    displayName: 'Mistral Nemo 12B',
    shortName: 'Mistral Nemo',
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 131072,
    maxOutputTokens: 4096,
    codingScore: 68,
    reasoningScore: 66,
    latencyScore: 90,
    reliabilityScore: 90,
    tags: ['fast', 'cheap'],
  },
];

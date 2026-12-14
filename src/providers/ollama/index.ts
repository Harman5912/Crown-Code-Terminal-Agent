/**
 * Ollama Local Model Provider
 *
 * Handles detection, model discovery, health checks, and inference
 * for locally-hosted Ollama models. Supports standard NDJSON streaming,
 * native `tool_calls`, and XML/Qwen-style tool calls.
 *
 * Multi-turn tool calling follows the official Ollama chat API contract:
 *  - assistant history carries `tool_calls: [{ function: { name, arguments } }]`
 *  - tool results are sent as `{ role: 'tool', tool_name, content }` messages
 *  - streamed tool_calls must be ACCUMULATED across chunks (args may be split)
 *  - `options` like num_predict/temperature are nested under `options`
 */

import type {
  ModelProviderAdapter,
  ModelDescriptor,
  ProviderHealth,
  ProviderAccount,
  NormalizedModelRequest,
  ModelEvent,
  ModelCapabilities,
  ToolUseContent,
} from '../registry/types.js';
import { parseXmlToolCalls, parseJsonToolCalls } from './xml-parser.js';

export interface OllamaConfig {
  baseUrl?: string;
  autoDetect?: boolean;
}

interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: Array<{
    function: { name: string; arguments: Record<string, unknown> };
  }>;
  tool_name?: string;
}

export class OllamaProvider implements ModelProviderAdapter {
  id = 'ollama';
  name = 'Ollama';
  type = 'local' as const;
  private baseUrl: string;
  private toolCallCounter = 0;
  /** model name → context window advertised by Ollama (tokens) */
  private contextWindows = new Map<string, number>();
  /** models whose template can emit a reasoning/"thinking" stream */
  private thinkingModels = new Set<string>();

  constructor(config?: OllamaConfig) {
    this.baseUrl = config?.baseUrl || process.env.OLLAMA_HOST || 'http://localhost:11434';
  }

  async isInstalled(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/api/version`, { signal: AbortSignal.timeout(3000) });
      return response.ok;
    } catch { return false; }
  }

  async getVersion(): Promise<string | null> {
    try {
      const response = await fetch(`${this.baseUrl}/api/version`, { signal: AbortSignal.timeout(3000) });
      if (!response.ok) return null;
      const data = await response.json() as { version?: string };
      return data.version || null;
    } catch { return null; }
  }

  async discoverModels(): Promise<ModelDescriptor[]> {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) return [];
      const data = await response.json() as {
        models?: Array<{
          name: string; size?: number;
          details?: { context_length?: number };
          capabilities?: string[];
        }>;
      };
      const models = data.models || [];
      for (const m of models) {
        // Remember each model's real window so stream() can size num_ctx.
        const win = m.details?.context_length;
        if (win && win > 0) this.contextWindows.set(m.name, win);
        if ((m.capabilities || []).includes('thinking')) this.thinkingModels.add(m.name);
      }
      return models.map((m) => this.modelToDescriptor(m));
    } catch { return []; }
  }

  /** True when the model's template can emit thinking output. */
  private supportsThinking(model: string): boolean {
    if (this.thinkingModels.has(model)) return true;
    // Fallback for models discovered before /api/tags carried capabilities.
    const base = model.split(':')[0]!.toLowerCase();
    return base.startsWith('qwen3') || base.startsWith('deepseek-r1') || base.startsWith('qwq')
      || base.startsWith('magistral') || base.startsWith('granite4');
  }

  async healthCheck(): Promise<ProviderHealth> {
    const startTime = Date.now();
    try {
      const response = await fetch(`${this.baseUrl}/api/version`, { signal: AbortSignal.timeout(3000) });
      const latencyMs = Date.now() - startTime;
      if (!response.ok) return { state: 'degraded', lastChecked: Date.now(), latencyMs };
      return { state: 'healthy', lastChecked: Date.now(), latencyMs };
    } catch (error) {
      return { state: 'unavailable', lastChecked: Date.now(), latencyMs: Date.now() - startTime, message: error instanceof Error ? error.message : 'Ollama not reachable' };
    }
  }

  async pullModel(modelName: string, onProgress?: (p: { status: string }) => void): Promise<void> {
    const response = await fetch(`${this.baseUrl}/api/pull`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: modelName }),
    });
    if (!response.ok) throw new Error(`Failed to pull model: ${response.status}`);
    if (response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.trim()) continue;
          try { onProgress?.(JSON.parse(line)); } catch { /* skip */ }
        }
      }
    }
  }

  async getRunningModels(): Promise<Array<{ name: string; size?: number; size_vram?: number }>> {
    try {
      const response = await fetch(`${this.baseUrl}/api/ps`, { signal: AbortSignal.timeout(3000) });
      if (!response.ok) return [];
      const data = await response.json() as { models?: Array<{ name: string; size?: number; size_vram?: number }> };
      return data.models || [];
    } catch { return []; }
  }

  async deleteModel(modelName: string): Promise<void> {
    const response = await fetch(`${this.baseUrl}/api/delete`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: modelName }),
    });
    if (!response.ok) throw new Error(`Failed to delete model: ${response.status}`);
  }

  /**
   * Convert normalized internal messages to Ollama chat format.
   * Key conversions per official Ollama docs:
   *  - assistant tool_use blocks → assistant message with `tool_calls`
   *  - tool_result blocks → separate `{ role: 'tool', tool_name, content }` messages
   */
  toOllamaMessages(request: NormalizedModelRequest): OllamaChatMessage[] {
    const messages: OllamaChatMessage[] = [];
    if (request.system) messages.push({ role: 'system', content: request.system });

    // tool_use blocks may live in a different message than their tool_result,
    // so resolve names via a conversation-wide id → name map.
    const toolNamesById = new Map<string, string>();
    for (const msg of request.messages) {
      if (typeof msg.content !== 'string') {
        for (const c of msg.content) {
          if (c.type === 'tool_use' && c.id && c.name) toolNamesById.set(c.id, c.name);
        }
      }
    }

    for (const msg of request.messages) {
      if (typeof msg.content === 'string') {
        messages.push({ role: msg.role === 'tool' ? 'tool' : msg.role, content: msg.content });
        continue;
      }

      // Structured content: split text / tool_use / tool_result blocks
      const textParts: string[] = [];
      const toolUses: NonNullable<OllamaChatMessage['tool_calls']> = [];
      const toolResults: Array<{ name: string; content: string }> = [];

      for (const c of msg.content) {
        if (c.type === 'text' && c.text) textParts.push(c.text);
        else if (c.type === 'tool_use' && c.name) {
          toolUses.push({ function: { name: c.name, arguments: (c.input || {}) as Record<string, unknown> } });
        } else if (c.type === 'tool_result') {
          toolResults.push({
            name: c.name || (c.tool_use_id ? toolNamesById.get(c.tool_use_id) : undefined) || 'tool',
            content: c.content || '',
          });
        }
      }

      if (toolUses.length > 0) {
        messages.push({ role: 'assistant', content: textParts.join('\n'), tool_calls: toolUses });
      } else if (textParts.length > 0) {
        messages.push({ role: msg.role, content: textParts.join('\n') });
      } else if (msg.role !== 'user' && toolResults.length === 0) {
        // Nothing usable in this message but keep role parity so history stays aligned
        messages.push({ role: msg.role, content: '' });
      } else if (toolResults.length === 0 && msg.role === 'user') {
        // user message with only empty text — skip to avoid confusing the model
      }

      for (const tr of toolResults) {
        messages.push({ role: 'tool', tool_name: tr.name, content: tr.content });
      }
    }

    return messages;
  }

  async *stream(request: NormalizedModelRequest, _account: ProviderAccount): AsyncIterable<ModelEvent> {
    const model = request.model || 'llama3';
    const messages = this.toOllamaMessages(request);

    const tools = request.tools?.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.input_schema },
    }));

    // Ollama defaults to a 4096-token context. A real coding run (system prompt
    // + tool schemas + conversation + the file being generated) exceeds that,
    // and Ollama then silently drops the oldest messages — the model "forgets"
    // the task mid-run and files come out truncated. Ask for a usable context,
    // clamped to what the model itself advertises.
    const modelWindow = this.contextWindows.get(model) || 0;
    const numCtx = Math.min(Math.max(modelWindow || 8192, 8192), 16384);

    const body: Record<string, unknown> = {
      model,
      messages,
      stream: true,
      options: {
        num_ctx: numCtx,
        ...(request.maxTokens ? { num_predict: request.maxTokens } : {}),
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
      },
    };

    // Reasoning/thinking models emit a long private scratchpad before every
    // answer. In an agent loop every turn ends in a tool call, and on a
    // CPU-only machine that scratchpad is pure latency (it can be the whole
    // timeout budget) — so it is off by default. Set CROWN_OLLAMA_THINK=1 to
    // get the model's reasoning back. Only thinking-capable models ever get
    // the flag: Ollama rejects `think: true` on the rest.
    if (this.supportsThinking(model)) {
      const wantThinking = ['1', 'true', 'yes', 'on'].includes(
        (process.env.CROWN_OLLAMA_THINK || '').toLowerCase(),
      );
      body.think = wantThinking;
    }
    if (tools && tools.length > 0) body.tools = tools;

    try {
      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        yield { type: 'error', error: `Ollama error ${response.status}: ${(await response.text()).slice(0, 500)}` } as ModelEvent;
        return;
      }
      if (!response.body) { yield { type: 'error', error: 'No response body' } as ModelEvent; return; }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulatedContent = '';
      let accumulatedThinking = '';
      let hasYieldedToolCalls = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.trim()) continue;
          let data: {
            message?: { content?: string; thinking?: string; tool_calls?: Array<{ function?: { name?: string; arguments?: Record<string, unknown> } }> };
            error?: string;
            done?: boolean;
            thinking?: string;
          };
          try {
            data = JSON.parse(line);
          } catch { /* skip malformed line */ continue; }

          if (data.error) {
            yield { type: 'error', error: data.error } as ModelEvent;
            return;
          }

          // Reasoning models (qwen3, deepseek-r1, etc.) stream a separate
          // 'thinking' field — keep it OUT of displayed content.
          const thinkingChunk = data.message?.thinking ?? data.thinking;
          if (thinkingChunk) {
            accumulatedThinking += thinkingChunk;
          }

          if (data.message?.content) {
            accumulatedContent += data.message.content;
            yield { type: 'text_delta', delta: data.message.content } as ModelEvent;
          }

          // Standard tool_calls format — may arrive split across chunks
          if (data.message?.tool_calls) {
            for (const tc of data.message.tool_calls) {
              hasYieldedToolCalls = true;
              this.toolCallCounter += 1;
              yield {
                type: 'tool_use',
                toolCall: {
                  id: `ollama_${Date.now()}_${this.toolCallCounter}`,
                  name: tc.function?.name || '',
                  input: tc.function?.arguments || {},
                },
              } as ModelEvent;
            }
          }

          if (data.done) {
            // Fallback when no native tool_calls were emitted: some models
            // advertise the `tools` capability but write the call as plain
            // text instead. Try XML-shaped first, then bare-JSON-shaped —
            // validated against the tools this request actually offered so
            // prose that merely contains JSON can never execute a tool.
            if (!hasYieldedToolCalls && accumulatedContent) {
              const offeredTools = tools?.map((t) => t.function.name) ?? [];
              let fallbackCalls = parseXmlToolCalls(accumulatedContent);
              if (fallbackCalls.length === 0) {
                fallbackCalls = parseJsonToolCalls(accumulatedContent, offeredTools);
              }
              for (const tc of fallbackCalls) {
                this.toolCallCounter += 1;
                yield {
                  type: 'tool_use',
                  toolCall: {
                    id: `ollama_${Date.now()}_${this.toolCallCounter}`,
                    name: tc.name,
                    input: tc.input,
                  },
                } as ModelEvent;
              }
            }
            yield { type: 'message_stop' } as ModelEvent;
            return;
          }
        }
      }

      // Handle streams that end without an explicit done:true chunk
      yield { type: 'message_stop' } as ModelEvent;
    } catch (error) {
      yield { type: 'error', error: error instanceof Error ? error.message : String(error) } as ModelEvent;
      yield { type: 'message_stop' } as ModelEvent;
    }
  }

  private modelToDescriptor(model: {
    name: string; size?: number;
    details?: { context_length?: number };
    capabilities?: string[];
  }): ModelDescriptor {
    const hasTools = model.capabilities?.includes('tools') ?? true;
    const caps: ModelCapabilities = {
      chat: true, coding: true, reasoning: true,
      vision: this.isVisionModel(model.name),
      toolCalling: hasTools, structuredOutput: false, streaming: true,
    };
    const tags: string[] = ['local', 'free'];
    if (model.size && model.size < 4_000_000_000) tags.push('fast', 'small');
    else if (model.size && model.size > 20_000_000_000) tags.push('large');

    return {
      id: model.name, providerId: 'ollama', displayName: model.name,
      capabilities: caps, contextWindow: model.details?.context_length || 8192, tags,
      pricing: { inputPerMillionTokens: 0, outputPerMillionTokens: 0, currency: 'USD' },
      latencyScore: model.size && model.size < 4_000_000_000 ? 90 : 70,
    };
  }

  private isVisionModel(name: string): boolean {
    return ['llava', 'bakllava', 'moondream', 'minicpm-v', 'llama3.2-vision'].some((kw) => name.toLowerCase().includes(kw));
  }
}

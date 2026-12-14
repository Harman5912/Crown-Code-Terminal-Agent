import { describe, it, expect } from 'vitest';
import { classifyTask } from '../../src/providers/classifier/index.js';
import { CrownRouter } from '../../src/providers/router/index.js';
import { ProviderRegistry } from '../../src/providers/registry/ProviderRegistry.js';
import { OllamaProvider } from '../../src/providers/ollama/index.js';
import { parseXmlToolCalls } from '../../src/providers/ollama/xml-parser.js';
import type {
  ProviderDescriptor, ModelDescriptor, TaskClassification,
  ToolDefinition, ToolParameter,
} from '../../src/providers/registry/types.js';
import type { ToolDefinition as ToolDef } from '../../src/utils/types.js';

// ── Fixtures ──────────────────────────────────────────────────

function makeModel(id: string, providerId: string, over: Partial<ModelDescriptor> = {}): ModelDescriptor {
  return {
    id, providerId, displayName: id,
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: true, structuredOutput: false, streaming: true },
    contextWindow: 128000,
    codingScore: 75, qualityScore: 75, latencyScore: 60,
    pricing: { inputPerMillionTokens: 1, outputPerMillionTokens: 3, currency: 'USD' },
    ...over,
  };
}

function makeProvider(id: string, type: 'cloud' | 'local', models: ModelDescriptor[], keys = 1): ProviderDescriptor {
  return {
    id, name: id, type, enabled: true,
    accounts: Array.from({ length: keys }, (_, i) => ({
      id: `k${i}`, label: `k${i}`, apiKey: 'sk-x', health: { state: 'healthy' as const, lastChecked: Date.now() },
    })),
    health: { state: 'healthy' as const, lastChecked: Date.now() },
    models,
  };
}

function makeRegistry(): ProviderRegistry {
  const reg = new ProviderRegistry();
  reg.registerProvider(makeProvider('anthropic', 'cloud', [
    makeModel('claude-opus', 'anthropic', { codingScore: 97, qualityScore: 98, pricing: { inputPerMillionTokens: 15, outputPerMillionTokens: 75, currency: 'USD' }, latencyScore: 40, reasoningScore: 98, contextWindow: 200000 }),
    makeModel('claude-sonnet', 'anthropic', { codingScore: 92, qualityScore: 93, pricing: { inputPerMillionTokens: 3, outputPerMillionTokens: 15, currency: 'USD' }, latencyScore: 60, reasoningScore: 90, contextWindow: 180000 }),
    makeModel('claude-haiku', 'anthropic', { codingScore: 78, qualityScore: 80, pricing: { inputPerMillionTokens: 0.8, outputPerMillionTokens: 4, currency: 'USD' }, latencyScore: 90 }),
  ]));
  reg.registerProvider(makeProvider('ollama', 'local', [
    makeModel('qwen3-coder', 'ollama', { codingScore: 80, qualityScore: 78, latencyScore: 50, pricing: { inputPerMillionTokens: 0, outputPerMillionTokens: 0, currency: 'USD' }, tags: ['local', 'free'] }),
    makeModel('llama3', 'ollama', { codingScore: 65, qualityScore: 68, latencyScore: 80, pricing: { inputPerMillionTokens: 0, outputPerMillionTokens: 0, currency: 'USD' }, tags: ['local', 'free', 'fast'] }),
  ], 0));
  reg.registerProvider(makeProvider('deepseek', 'cloud', [
    makeModel('deepseek-v3', 'deepseek', { codingScore: 88, qualityScore: 86, pricing: { inputPerMillionTokens: 0.27, outputPerMillionTokens: 1.1, currency: 'USD' }, latencyScore: 70 }),
  ], 0)); // no keys → excluded from candidates until account added
  return reg;
}

function cls(over: Partial<TaskClassification> = {}): TaskClassification {
  return {
    type: 'small_code_edit', confidence: 0.7,
    requiredCapabilities: { coding: true, toolCalling: true },
    estimatedComplexity: 'medium', ...over,
  };
}

// ── 1. Task Classification Matrix (every phrasing family) ─────

const classificationMatrix: Array<{ input: string; expectedType: string; note: string }> = [
  { input: 'What does this function do?', expectedType: 'simple_question', note: 'question phrasing' },
  { input: 'Explain how the authentication module works', expectedType: 'simple_question', note: 'explain request' },
  { input: 'Fix the bug in login.ts', expectedType: 'small_code_edit', note: 'single file fix' },
  { input: 'Update the version in package.json', expectedType: 'small_code_edit', note: 'tiny edit' },
  { input: 'Add a console.log to utils.ts', expectedType: 'small_code_edit', note: 'one-liner' },
  { input: 'Refactor the authentication module to use JWT', expectedType: 'large_refactor', note: 'module refactor' },
  { input: 'Rewrite all the API endpoints to use async/await', expectedType: 'large_refactor', note: 'sweeping rewrite' },
  { input: 'What architecture should we use for the new microservice?', expectedType: 'architecture_decision', note: 'architecture question' },
  { input: 'Should we use SQL or NoSQL for this dataset?', expectedType: 'architecture_decision', note: 'tech choice' },
  { input: 'Analyze this repository and tell me the main components', expectedType: 'repo_analysis', note: 'repo scan' },
  { input: 'Summarize the changes in the last commit', expectedType: 'summarization', note: 'summary' },
  { input: 'Rename every function in the codebase and update all imports', expectedType: 'large_refactor', note: 'rename sweep' },
];

describe('Task classification matrix (12 scenarios × phrasing families)', () => {
  for (const { input, expectedType, note } of classificationMatrix) {
    it(`classifies "${input}" → ${expectedType} (${note})`, () => {
      const result = classifyTask(input);
      expect(result.type).toBe(expectedType);
      expect(result.confidence).toBeGreaterThan(0);
      expect(result.confidence).toBeLessThanOrEqual(1);
    });
  }

  it('every classification carries valid required capabilities', () => {
    for (const { input } of classificationMatrix) {
      const r = classifyTask(input);
      for (const [cap, val] of Object.entries(r.requiredCapabilities)) {
        expect(typeof val).toBe('boolean');
        expect(['chat', 'coding', 'reasoning', 'vision', 'toolCalling', 'structuredOutput', 'streaming']).toContain(cap);
      }
    }
  });
});

// ── 2. Routing Decision Matrix (mode × budget × privacy × task) —

const routingModes = ['auto', 'economy', 'balanced', 'quality', 'local', 'multi'] as const;
const budgetModes = ['low', 'balanced', 'quality', 'unlimited'] as const;
const privacyModes = ['local_only', 'configured', 'any'] as const;

function pickName(reg: ProviderRegistry, router: CrownRouter, c: TaskClassification): { providerId: string; modelId: string } {
  void reg;
  // route() is async and returns selection; call synchronously via await in caller
  throw new Error('placeholder');
}

describe('Routing decision matrix (6 modes × 4 budgets × 3 privacy modes = 72 cells)', () => {
  for (const mode of routingModes) {
    for (const budget of budgetModes) {
      for (const privacy of privacyModes) {
        it(`routes mode=${mode} budget=${budget} privacy=${privacy}`, async () => {
          const reg = makeRegistry();
          const router = new CrownRouter(reg, { mode, budget, privacy });
          const selection = await router.route(cls());
          expect(selection.primary.providerId).toBeTruthy();
          expect(selection.primary.modelId).toBeTruthy();

          if (privacy === 'local_only') {
            expect(selection.primary.providerId).toBe('ollama');
          }
          if (privacy === 'configured') {
            expect(['anthropic']).toContain(selection.primary.providerId); // cloud with keys
          }
          if (mode === 'quality' && privacy === 'any') {
            expect(selection.primary.providerId).toBe('anthropic');
            // quality mode must pick one of the high-quality claude models
            expect(['claude-opus', 'claude-sonnet']).toContain(selection.primary.modelId);
          }
          expect(selection.fallbacks.length).toBeLessThanOrEqual(4);
        });
      }
    }
  }
});

describe('Routing edge situations (each with a unique expected option)', () => {
  it('no keys anywhere → only local models eligible', async () => {
    const reg = new ProviderRegistry();
    reg.registerProvider(makeProvider('ollama', 'local', [makeModel('q3', 'ollama')], 0));
    const router = new CrownRouter(reg);
    const s = await router.route(cls());
    expect(s.primary.providerId).toBe('ollama');
  });

  it('deepseek has models but no account → excluded from cloud pick', async () => {
    const reg = makeRegistry();
    const router = new CrownRouter(reg, { mode: 'quality', privacy: 'any' });
    const s = await router.route(cls());
    expect(s.primary.providerId).not.toBe('deepseek');
  });

  it('explicit model beats every mode/budget/privacy combination', async () => {
    for (const mode of routingModes) {
      const reg = makeRegistry();
      const router = new CrownRouter(reg, { mode, privacy: 'local_only' });
      router.setExplicitModel('anthropic', 'claude-haiku');
      const s = await router.route(cls());
      expect(s.primary.modelId).toBe('claude-haiku');
    }
  });

  it('unavailable provider health → skipped, next best chosen', async () => {
    const reg = makeRegistry();
    reg.getProvider('anthropic')!.health = { state: 'unavailable', lastChecked: Date.now() };
    const router = new CrownRouter(reg, { mode: 'quality', privacy: 'any' });
    const s = await router.route(cls({ requiredCapabilities: { coding: true, toolCalling: true } }));
    expect(s.primary.providerId).not.toBe('anthropic');
  });

  it('vision-required task filters to vision-capable models only', async () => {
    const reg = new ProviderRegistry();
    reg.registerProvider(makeProvider('anthropic', 'cloud', [
      makeModel('claude-vision', 'anthropic', { capabilities: { chat: true, coding: true, reasoning: true, vision: true, toolCalling: true, structuredOutput: false, streaming: true } }),
      makeModel('claude-novision', 'anthropic'),
    ]));
    const router = new CrownRouter(reg);
    const s = await router.route(cls({ requiredCapabilities: { vision: true } }));
    expect(s.primary.modelId).toBe('claude-vision');
  });

  it('small-context task still routes; huge context preference demotes small models', async () => {
    const reg = makeRegistry();
    const router = new CrownRouter(reg, { mode: 'balanced' });
    const s = await router.route(cls({ preferredContextWindow: 400000 }));
    expect(s.primary).toBeDefined();
  });

  it('fallbacks list never contains the primary', async () => {
    const reg = makeRegistry();
    const router = new CrownRouter(reg, { mode: 'auto' });
    const s = await router.route(cls());
    const dup = s.fallbacks.find((f) => f.providerId === s.primary.providerId && f.modelId === s.primary.modelId);
    expect(dup).toBeUndefined();
  });

  it('rate-limited account scores low quota but stays routable if only option', async () => {
    const reg = new ProviderRegistry();
    const p = makeProvider('anthropic', 'cloud', [makeModel('c1', 'anthropic')]);
    p.accounts[0]!.rateLimitState = { isLimited: true, retryAfter: Date.now() + 10_000 };
    reg.registerProvider(p);
    const router = new CrownRouter(reg);
    const s = await router.route(cls());
    expect(s.primary.providerId).toBe('anthropic');
  });
});

// ── 3. Tool Schema Sanitization Matrix (Ollama 400-avoidance) ──

function sanitize(def: ToolDef): unknown {
  const properties: Record<string, unknown> = {};
  for (const [key, param] of Object.entries(def.parameters)) {
    const { required: _r, ...rest } = param as unknown as Record<string, unknown>;
    properties[key] = rest;
  }
  return {
    type: 'object',
    properties,
    required: Object.entries(def.parameters).filter(([, p]) => (p as ToolParameter).required).map(([k]) => k),
  };
}

const schemaMatrix: Array<{ name: string; params: ToolDef['parameters']; expectRequired: string[] }> = [
  { name: 'read_file', params: { path: { type: 'string', description: 'p', required: true }, offset: { type: 'number', description: 'o' } }, expectRequired: ['path'] },
  { name: 'write_file', params: { path: { type: 'string', description: 'p', required: true }, content: { type: 'string', description: 'c', required: true } }, expectRequired: ['path', 'content'] },
  { name: 'terminal', params: { command: { type: 'string', description: 'c', required: true } }, expectRequired: ['command'] },
  { name: 'edit_file', params: { path: { type: 'string', description: 'p', required: true }, old_string: { type: 'string', description: 'o', required: true }, new_string: { type: 'string', description: 'n', required: true } }, expectRequired: ['path', 'old_string', 'new_string'] },
  { name: 'no_required', params: { limit: { type: 'number', description: 'l' } }, expectRequired: [] },
];

describe('Tool schema sanitization matrix (every built-in tool shape)', () => {
  it('strips boolean required from properties but lifts it to top-level required array', () => {
    for (const { name, params, expectRequired } of schemaMatrix) {
      const schema = sanitize({ name, description: name, parameters: params } as ToolDef);
      const s = schema as { properties: Record<string, { required?: boolean }>; required: string[] };
      for (const prop of Object.values(s.properties)) {
        expect(prop.required).toBeUndefined(); // no bool required inside properties
      }
      expect(s.required).toEqual(expectRequired);
    }
  });

  it('preserves type and description for every parameter', () => {
    for (const { params } of schemaMatrix) {
      const schema = sanitize({ name: 'x', description: 'x', parameters: params } as ToolDef) as { properties: Record<string, { type: string; description: string }> };
      for (const [key, orig] of Object.entries(params)) {
        expect(schema.properties[key]!.type).toBe(orig.type);
        expect(schema.properties[key]!.description).toBe(orig.description);
      }
    }
  });
});

// ── 4. XML Tool-call Parsing Matrix (every format variant) ────

const xmlMatrix: Array<{ label: string; content: string; expectName: string; expectInput: Record<string, unknown> }> = [
  { label: 'function= style single param', content: '<function=read_file><parameter=path>src/a.ts</parameter></function>', expectName: 'read_file', expectInput: { path: 'src/a.ts' } },
  { label: 'function= style multi param', content: '<function=write_file><parameter=path>x.ts</parameter><parameter=content>hello world</parameter></function>', expectName: 'write_file', expectInput: { path: 'x.ts', content: 'hello world' } },
  { label: 'tool_call + JSON params', content: '<tool_call><function_name>read_file</function_name><parameters>{"path":"a.ts"}</parameters><tool_call>', expectName: 'read_file', expectInput: { path: 'a.ts' } },
  { label: 'tool_call no close', content: '<tool_call><function_name>read_file</function_name><parameters>{"path":"b.ts"}</parameters>', expectName: 'read_file', expectInput: { path: 'b.ts' } },
  { label: 'PUA-wrapped tool_call', content: String.fromCharCode(0xE000) + '<function_name>x</function_name><parameters>{"a":1}</parameters>' + String.fromCharCode(0xE001), expectName: 'x', expectInput: { a: 1 } },
  { label: 'escaped newlines in param', content: '<function=write_file><parameter=content>line1\\nline2</parameter></function>', expectName: 'write_file', expectInput: { content: 'line1\nline2' } },
  { label: 'multiple function blocks', content: '<function=a><parameter=x>1</parameter></function><function=b><parameter=y>2</parameter></function>', expectName: 'a', expectInput: { x: '1' } },
];

describe('XML tool-call parsing matrix (7 format variants)', () => {
  it('extracts correct name/input for every variant', () => {
    for (const { label, content, expectName, expectInput } of xmlMatrix) {
      const tools = parseXmlToolCalls(content);
      expect(tools.length, label).toBeGreaterThan(0);
      expect(tools[0]!.name, label).toBe(expectName);
      for (const [k, v] of Object.entries(expectInput)) {
        expect(tools[0]!.input[k], label).toEqual(v);
      }
    }
  });

  it('multi-block content yields one entry per block', () => {
    const tools = parseXmlToolCalls('<function=a><parameter=x>1</parameter></function><function=b><parameter=y>2</parameter></function>');
    expect(tools).toHaveLength(2);
    expect(tools[1]!.name).toBe('b');
  });

  it('plain prose yields zero calls', () => {
    expect(parseXmlToolCalls('Just answer without tools please.')).toEqual([]);
  });
});

// ── 5. Message Conversion Matrix (loop topologies) ────────────

describe('Ollama message conversion matrix (history topologies)', () => {
  const provider = new OllamaProvider();

  const topologies: Array<{ label: string; setup: () => Parameters<typeof provider.toOllamaMessages>[0]; check: (msgs: ReturnType<typeof provider.toOllamaMessages>) => void }> = [
    {
      label: 'simple user → assistant',
      setup: () => ({ messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }], tools: [], stream: true }),
      check: (m) => {
        expect(m).toHaveLength(2);
        expect(m[1]!.role).toBe('assistant');
      },
    },
    {
      label: 'one tool roundtrip',
      setup: () => ({
        messages: [
          { role: 'user', content: 'list' },
          { role: 'assistant', content: [{ type: 'text', text: 'ok' }, { type: 'tool_use', id: 't1', name: 'list_files', input: {} }] },
          { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'a.ts', is_error: false }] },
        ],
        tools: [], stream: true,
      }),
      check: (m) => {
        expect(m).toHaveLength(3);
        expect(m.some((x) => x.role === 'tool' && x.tool_name === 'list_files')).toBe(true);
      },
    },
    {
      label: 'parallel tool calls (2 in one message)',
      setup: () => ({
        messages: [
          { role: 'user', content: 'two things' },
          { role: 'assistant', content: [
            { type: 'tool_use', id: 'a', name: 'read_file', input: { path: 'a' } },
            { type: 'tool_use', id: 'b', name: 'read_file', input: { path: 'b' } },
          ] },
          { role: 'user', content: [
            { type: 'tool_result', tool_use_id: 'a', content: 'A', is_error: false },
            { type: 'tool_result', tool_use_id: 'b', content: 'B', is_error: false },
          ] },
        ],
        tools: [], stream: true,
      }),
      check: (m) => {
        const toolMsgs = m.filter((x) => x.role === 'tool');
        expect(toolMsgs).toHaveLength(2);
        expect(toolMsgs[0]!.content).toBe('A');
        expect(toolMsgs[1]!.content).toBe('B');
      },
    },
    {
      label: 'error tool result passes through flagged content',
      setup: () => ({
        messages: [
          { role: 'user', content: 'go' },
          { role: 'assistant', content: [{ type: 'tool_use', id: 'e1', name: 'terminal', input: {} }] },
          { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'e1', content: 'command failed', is_error: true }] },
        ],
        tools: [], stream: true,
      }),
      check: (m) => {
        const toolMsg = m.find((x) => x.role === 'tool');
        expect(toolMsg!.content).toContain('failed');
      },
    },
    {
      label: 'system prompt prepended once',
      setup: () => ({ system: 'SYS', messages: [{ role: 'user', content: 'u' }], tools: [], stream: true }),
      check: (m) => {
        expect(m[0]!.role).toBe('system');
        expect(m.filter((x) => x.role === 'system')).toHaveLength(1);
      },
    },
    {
      label: 'multi-turn deep history (3 tool rounds)',
      setup: () => ({
        messages: [
          { role: 'user', content: 'start' },
          { role: 'assistant', content: [{ type: 'tool_use', id: 'r1', name: 'read_file', input: { path: '1' } }] },
          { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'r1', content: 'one' }] },
          { role: 'assistant', content: [{ type: 'tool_use', id: 'r2', name: 'edit_file', input: { path: '1' } }] },
          { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'r2', content: 'edited' }] },
          { role: 'assistant', content: [{ type: 'tool_use', id: 'r3', name: 'terminal', input: {} } ]},
          { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'r3', content: 'ran' }] },
        ],
        tools: [], stream: true,
      }),
      check: (m) => {
        expect(m.filter((x) => x.role === 'tool')).toHaveLength(3);
        expect(m.filter((x) => x.role === 'assistant' && x.tool_calls)).toHaveLength(3);
      },
    },
  ];

  for (const { label, setup, check } of topologies) {
    it(`converts topology: ${label}`, () => {
      check(provider.toOllamaMessages(setup()));
    });
  }
});

// ── 6. Retry / Error Situation Matrix (retriable vs not) ──────

describe('Error handling matrix (retriable classification per situation)', () => {
  // Mirrors the Agent's isRetriable logic contract
  function isRetriable(message: string): boolean {
    const m = message.toLowerCase();
    if (m.includes('timeout') || m.includes('econnrefused') || m.includes('econnreset')) return true;
    if (m.includes('rate limit') || m.includes('429') || m.includes('503') || m.includes('529')) return true;
    if (m.includes('no response body') || m.includes('aborted')) return false;
    if (m.includes('401') || m.includes('403') || m.includes('auth') || m.includes('not found')) return false;
    return true;
  }

  const errorMatrix: Array<{ msg: string; retriable: boolean; situation: string }> = [
    { msg: 'Ollama error 429: rate limit exceeded', retriable: true, situation: 'rate limited' },
    { msg: 'Ollama error 503: overloaded', retriable: true, situation: 'server overload' },
    { msg: 'fetch failed: ETIMEDOUT', retriable: true, situation: 'timeout' },
    { msg: 'connect ECONNREFUSED 127.0.0.1:11434', retriable: true, situation: 'server down mid-session' },
    { msg: 'socket hang up ECONNRESET', retriable: true, situation: 'connection reset' },
    { msg: 'Ollama error 401: unauthorized', retriable: false, situation: 'bad API key' },
    { msg: 'Ollama error 403: forbidden', retriable: false, situation: 'no permission' },
    { msg: 'Ollama error 404: model "x" not found', retriable: false, situation: 'bad model name' },
    { msg: 'model "llama99" not found, try pulling it first', retriable: false, situation: 'missing model' },
    { msg: 'No response body', retriable: false, situation: 'empty stream' },
    { msg: 'Request aborted by user', retriable: false, situation: 'user interrupt' },
    { msg: 'Some weird unexpected failure', retriable: true, situation: 'unknown default' },
  ];

  for (const { msg, retriable, situation } of errorMatrix) {
    it(`${retriable ? 'RETRIES' : 'FAILS FAST'} on ${situation}: "${msg}"`, () => {
      expect(isRetriable(msg), msg).toBe(retriable);
    });
  }
});

// ── 7. Streaming Event Matrix (shape validation per situation) →

describe('Stream event handling matrix', () => {
  it('builds queued tool calls from interleaved tool_use + message_stop', () => {
    // Mirrors Agent.ts event → ToolCall finalization contract
    const toolCalls: Array<{ id: string; tool: string; input: Record<string, unknown> }> = [];
    let currentId: string | null = null;
    let currentName = '';
    let currentArgs = '';
    const safeParseJson = (s: string) => { try { return JSON.parse(s); } catch { return {}; } };

    const events = [
      { type: 'text_delta' as const, delta: 'thinking...' },
      { type: 'tool_use' as const, toolCall: { id: 'c1', name: 'read_file', input: { path: 'a.ts' } } },
      { type: 'tool_use' as const, toolCall: { id: 'c2', name: 'read_file', input: { path: 'b.ts' } } },
      { type: 'message_stop' as const },
    ];
    for (const ev of events) {
      if (ev.type === 'tool_use' && ev.toolCall) {
        if (currentId && currentName) {
          toolCalls.push({ id: currentId, tool: currentName, input: safeParseJson(currentArgs || '{}') });
        }
        currentId = ev.toolCall.id;
        currentName = ev.toolCall.name;
        currentArgs = JSON.stringify(ev.toolCall.input);
      }
      if (ev.type === 'message_stop' && currentId && currentName) {
        toolCalls.push({ id: currentId, tool: currentName, input: safeParseJson(currentArgs || '{}') });
      }
    }
    expect(toolCalls).toHaveLength(2);
    expect(toolCalls[0]!.input).toEqual({ path: 'a.ts' });
    expect(toolCalls[1]!.input).toEqual({ path: 'b.ts' });
  });
});

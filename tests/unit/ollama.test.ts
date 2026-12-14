import { describe, it, expect } from 'vitest';
import { OllamaProvider } from '../../src/providers/ollama/index.js';
import { parseXmlToolCalls, parseJsonToolCalls } from '../../src/providers/ollama/xml-parser.js';
import type { NormalizedModelRequest, ProviderAccount } from '../../src/providers/registry/types.js';

const account: ProviderAccount = {
  id: 'default',
  label: 'default',
  apiKey: '',
  health: { state: 'healthy', lastChecked: Date.now() },
};

function makeRequest(overrides?: Partial<NormalizedModelRequest>): NormalizedModelRequest {
  return {
    messages: [{ role: 'user', content: 'hello' }],
    tools: [],
    stream: true,
    ...overrides,
  };
}

describe('parseXmlToolCalls', () => {
  it('parses function/parameter XML style', () => {
    const content = '<function=read_file><parameter=path>src/index.ts</parameter></function>';
    const tools = parseXmlToolCalls(content);
    expect(tools).toHaveLength(1);
    expect(tools[0]!.name).toBe('read_file');
    expect(tools[0]!.input.path).toBe('src/index.ts');
  });

  it('parses <tool_call> function_name style with JSON parameters', () => {
    const content = '<tool_call><function_name>write_file</function_name><parameters>{"path":"a.txt","content":"hi"}</parameters><tool_call>';
    const tools = parseXmlToolCalls(content);
    expect(tools).toHaveLength(1);
    expect(tools[0]!.name).toBe('write_file');
    expect(tools[0]!.input).toEqual({ path: 'a.txt', content: 'hi' });
  });

  it('parses <tool_call> without explicit closing tag', () => {
    const content = '<tool_call><function_name>write_file</function_name><parameters>{"path":"a.txt"}</parameters>';
    const tools = parseXmlToolCalls(content);
    expect(tools).toHaveLength(1);
    expect(tools[0]!.name).toBe('write_file');
    expect(tools[0]!.input).toEqual({ path: 'a.txt' });
  });

  it('parses PUA-wrapped <tool_call> (Qwen template chars)', () => {
    const OPEN = String.fromCharCode(0xE000);
    const CLOSE = String.fromCharCode(0xE001);
    const content = OPEN + '<function_name>write_file</function_name><parameters>{"path":"a.txt"}</parameters>' + CLOSE;
    const tools = parseXmlToolCalls(content);
    expect(tools).toHaveLength(1);
    expect(tools[0]!.name).toBe('write_file');
  });

  it('decodes JSON escape sequences in parameter bodies', () => {
    const content = '<function=write_file><parameter=path>x\\n</parameter><parameter=content>line1\\nline2</parameter></function>';
    const tools = parseXmlToolCalls(content);
    expect(tools[0]!.input.path).toBe('x\n');
    expect(tools[0]!.input.content).toBe('line1\nline2');
  });

  it('returns empty for no tool XML', () => {
    expect(parseXmlToolCalls('just plain text')).toEqual([]);
  });
});

describe('parseJsonToolCalls', () => {
  it('parses a bare JSON tool call emitted as plain content', () => {
    const content = JSON.stringify({
      name: 'write_file',
      arguments: { path: 'hello.txt', content: 'HI_THERE' },
    });
    const tools = parseJsonToolCalls(content, ['write_file']);
    expect(tools).toHaveLength(1);
    expect(tools[0]!.name).toBe('write_file');
    expect(tools[0]!.input).toEqual({ path: 'hello.txt', content: 'HI_THERE' });
  });

  it('parses tool/input shape and nested function shape', () => {
    const a = parseJsonToolCalls('{"tool":"read_file","input":{"path":"src/a.ts"}}', ['read_file']);
    expect(a).toHaveLength(1);
    expect(a[0]!.name).toBe('read_file');
    expect(a[0]!.input).toEqual({ path: 'src/a.ts' });

    const b = parseJsonToolCalls(
      '{"function":{"name":"terminal","arguments":{"command":"ls"}}}',
      ['terminal'],
    );
    expect(b).toHaveLength(1);
    expect(b[0]!.name).toBe('terminal');
    expect(b[0]!.input).toEqual({ command: 'ls' });
  });

  it('finds the call inside prose / markdown fences', () => {
    const content =
      'Sure! Creating the file now:\n```json\n' +
      '{"name":"write_file","arguments":{"path":"a.txt","content":"hi"}}' +
      '\n```\nDone.';
    const tools = parseJsonToolCalls(content, ['write_file']);
    expect(tools).toHaveLength(1);
    expect(tools[0]!.input).toEqual({ path: 'a.txt', content: 'hi' });
  });

  it('rejects names not in the offered tool list', () => {
    const content = '{"name":"rm_rf_everything","arguments":{}}';
    expect(parseJsonToolCalls(content, ['write_file'])).toEqual([]);
  });

  it('rejects plain prose containing JSON without a call shape', () => {
    expect(parseJsonToolCalls('The config is {"name":"keysai","version":1}', ['name'])).toEqual([]);
    expect(parseJsonToolCalls('just plain text', ['write_file'])).toEqual([]);
  });

  it('parses arguments that arrive as a JSON string', () => {
    const content = '{"name":"write_file","arguments":"{\\"path\\":\\"b.txt\\"}"}';
    const tools = parseJsonToolCalls(content, ['write_file']);
    expect(tools).toHaveLength(1);
    expect(tools[0]!.input).toEqual({ path: 'b.txt' });
  });
});

describe('OllamaProvider.toOllamaMessages', () => {
  const provider = new OllamaProvider();

  it('converts Anthropic-style tool_use/tool_result blocks to Ollama format', () => {
    const request = makeRequest({
      messages: [
        { role: 'user', content: 'list files' },
        {
          role: 'assistant',
          content: [
            { type: 'text', text: 'Let me check.' },
            { type: 'tool_use', id: 'call-1', name: 'list_files', input: { path: '.' } },
          ],
        },
        {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: 'call-1', content: 'a.ts\nb.ts', is_error: false },
          ],
        },
      ],
    });

    const msgs = provider.toOllamaMessages(request);
    // user + assistant(tool_calls) + tool result = 3 messages
    expect(msgs).toHaveLength(3);
    expect(msgs[0]).toEqual({ role: 'user', content: 'list files' });
    expect(msgs[1]!.role).toBe('assistant');
    expect(msgs[1]!.tool_calls).toEqual([
      { function: { name: 'list_files', arguments: { path: '.' } } },
    ]);
    // Tool result becomes its own tool-role message with tool_name
    const toolMsg = msgs.find((m) => m.role === 'tool');
    expect(toolMsg).toBeDefined();
    expect(toolMsg!.tool_name).toBe('list_files');
    expect(toolMsg!.content).toBe('a.ts\nb.ts');
  });

  it('passes system prompt through', () => {
    const request = makeRequest({ system: 'You are Crown Code.' });
    const msgs = provider.toOllamaMessages(request);
    expect(msgs[0]!.role).toBe('system');
    expect(msgs[0]!.content).toBe('You are Crown Code.');
  });

  it('keeps plain string messages intact', () => {
    const request = makeRequest({
      messages: [
        { role: 'user', content: 'first' },
        { role: 'assistant', content: 'second' },
      ],
    });
    const msgs = provider.toOllamaMessages(request);
    expect(msgs).toEqual([
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'second' },
    ]);
  });
});

describe('OllamaProvider.stream', () => {
  it('emits error then message_stop when server unreachable', { timeout: 15000 }, async () => {
    const provider = new OllamaProvider({ baseUrl: 'http://localhost:59999' });
    const events = [];
    for await (const e of provider.stream(makeRequest(), account)) {
      events.push(e);
    }
    expect(events.some((e) => e.type === 'error')).toBe(true);
    expect(events[events.length - 1]!.type).toBe('message_stop');
  });

  it('emits each native tool_call as a separate tool_use event with unique ids', { timeout: 15000 }, async () => {
    const http = await import('node:http');
    // Simulate Ollama streaming: tool_calls can arrive across multiple chunks.
    // Note: Ollama sends complete arguments per tool call object (not split),
    // so two chunks here represent TWO separate tool calls.
    const ndjsonLines = [
      JSON.stringify({ message: { content: 'I will read the file.' } }),
      JSON.stringify({ message: { tool_calls: [{ function: { name: 'read_file', arguments: { path: 'src/' } } }] } }),
      JSON.stringify({ message: { tool_calls: [{ function: { name: 'read_file', arguments: { path: 'src/index.ts' } } }] } }),
      JSON.stringify({ done: true }),
    ].join('\n') + '\n';

    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      res.end(ndjsonLines);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const provider = new OllamaProvider({ baseUrl: `http://127.0.0.1:${port}` });

    const events = [];
    for await (const e of provider.stream(makeRequest({ model: 'qwen3-coder' }), account)) {
      events.push(e);
    }
    server.close();

    const toolUseEvents = events.filter((e) => e.type === 'tool_use');
    expect(toolUseEvents).toHaveLength(2);
    // Unique ids — critical for matching tool results back to calls
    expect(toolUseEvents[0]!.toolCall!.id).not.toBe(toolUseEvents[1]!.toolCall!.id);
    expect(events[events.length - 1]!.type).toBe('message_stop');
    expect(events.some((e) => e.type === 'text_delta')).toBe(true);

    // Ollama-native request shape: assert message conversion used
    expect(toolUseEvents[1]!.toolCall!.name).toBe('read_file');
  });

  it('falls back to XML tool-call parsing when no native tool_calls', { timeout: 15000 }, async () => {
    const http = await import('node:http');
    const ndjsonLines = [
      JSON.stringify({ message: { content: '<function=read_file><parameter=path>a.ts</parameter></function>' } }),
      JSON.stringify({ done: true }),
    ].join('\n') + '\n';

    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      res.end(ndjsonLines);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const provider = new OllamaProvider({ baseUrl: `http://127.0.0.1:${port}` });

    const events = [];
    for await (const e of provider.stream(makeRequest({ model: 'qwen3-coder' }), account)) {
      events.push(e);
    }
    server.close();

    const toolUseEvents = events.filter((e) => e.type === 'tool_use');
    expect(toolUseEvents).toHaveLength(1);
    expect(toolUseEvents[0]!.toolCall!.name).toBe('read_file');
    expect(toolUseEvents[0]!.toolCall!.input).toEqual({ path: 'a.ts' });
  });

  it('falls back to JSON tool-call parsing when the model writes the call as content', { timeout: 15000 }, async () => {
    const http = await import('node:http');
    // Reproduces the real qwen2.5-coder:7b failure: advertises `tools` but
    // emits {"name":..., "arguments":...} as plain text content.
    const ndjsonLines = [
      JSON.stringify({
        message: {
          content: '{\n  "name": "write_file",\n  "arguments": {\n    "path": "hello.txt",\n    "content": "HI_THERE"\n  }\n}',
        },
      }),
      JSON.stringify({ done: true }),
    ].join('\n') + '\n';

    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      res.end(ndjsonLines);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const provider = new OllamaProvider({ baseUrl: `http://127.0.0.1:${port}` });

    const events = [];
    for await (const e of provider.stream(
      makeRequest({
        model: 'qwen2.5-coder:7b',
        tools: [
          {
            name: 'write_file',
            description: 'Create a file',
            input_schema: { type: 'object' as const, properties: {}, required: [] },
          },
        ],
      }),
      account,
    )) {
      events.push(e);
    }
    server.close();

    const toolUseEvents = events.filter((e) => e.type === 'tool_use');
    expect(toolUseEvents).toHaveLength(1);
    expect(toolUseEvents[0]!.toolCall!.name).toBe('write_file');
    expect(toolUseEvents[0]!.toolCall!.input).toEqual({ path: 'hello.txt', content: 'HI_THERE' });
    expect(events[events.length - 1]!.type).toBe('message_stop');
  });

  it('does NOT execute JSON found in content when its name is not an offered tool', { timeout: 15000 }, async () => {
    const http = await import('node:http');
    const ndjsonLines = [
      JSON.stringify({ message: { content: 'Config example: {"name":"keysai","arguments":{}}' } }),
      JSON.stringify({ done: true }),
    ].join('\n') + '\n';

    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      res.end(ndjsonLines);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const provider = new OllamaProvider({ baseUrl: `http://127.0.0.1:${port}` });

    const events = [];
    for await (const e of provider.stream(
      makeRequest({
        model: 'qwen2.5-coder:7b',
        tools: [
          {
            name: 'write_file',
            description: 'Create a file',
            input_schema: { type: 'object' as const, properties: {}, required: [] },
          },
        ],
      }),
      account,
    )) {
      events.push(e);
    }
    server.close();

    expect(events.filter((e) => e.type === 'tool_use')).toHaveLength(0);
    expect(events.some((e) => e.type === 'text_delta')).toBe(true);
  });

  it('keeps thinking field out of displayed content', { timeout: 15000 }, async () => {
    const http = await import('node:http');
    const ndjsonLines = [
      JSON.stringify({ message: { thinking: 'Let me plan this out...' } }),
      JSON.stringify({ message: { thinking: 'Now the answer.' } }),
      JSON.stringify({ message: { content: 'Done!' } }),
      JSON.stringify({ done: true }),
    ].join('\n') + '\n';

    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      res.end(ndjsonLines);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const provider = new OllamaProvider({ baseUrl: `http://127.0.0.1:${port}` });

    const events = [];
    for await (const e of provider.stream(makeRequest(), account)) {
      events.push(e);
    }
    server.close();

    const textDeltas = events.filter((e) => e.type === 'text_delta').map((e) => e.delta).join('');
    expect(textDeltas).toBe('Done!');
    expect(textDeltas).not.toContain('plan this out');
  });

  it('requests a usable context window instead of Ollama\'s 4096 default', { timeout: 15000 }, async () => {
    const http = await import('node:http');
    // A coding run (system prompt + tool schemas + conversation + generated file)
    // overflows 4096 tokens, and Ollama then silently drops the oldest messages.
    // discoverModels() records the model's window; stream() must ask for it.
    const tagsBody = JSON.stringify({
      models: [{ name: 'qwen2.5-coder:7b', size: 4_700_000_000, details: { context_length: 32768 }, capabilities: ['tools'] }],
    });
    let chatBody: Record<string, unknown> = {};

    const server = http.createServer((req, res) => {
      if (req.url?.includes('/api/tags')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(tagsBody);
        return;
      }
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        chatBody = JSON.parse(raw || '{}');
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        res.end(JSON.stringify({ message: { content: 'ok' } }) + '\n' + JSON.stringify({ done: true }) + '\n');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const provider = new OllamaProvider({ baseUrl: `http://127.0.0.1:${port}` });

    await provider.discoverModels();
    for await (const _ of provider.stream(makeRequest({ model: 'qwen2.5-coder:7b' }), account)) { /* drain */ }
    server.close();

    const options = chatBody.options as Record<string, number> | undefined;
    expect(options?.num_ctx).toBeGreaterThanOrEqual(8192);
    expect(options?.num_ctx).toBeLessThanOrEqual(32768);
  });

  it('surfaces in-stream error objects as error events', { timeout: 15000 }, async () => {
    const http = await import('node:http');
    const ndjsonLines = [JSON.stringify({ error: 'model "x" not found' })].join('\n') + '\n';

    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      res.end(ndjsonLines);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const provider = new OllamaProvider({ baseUrl: `http://127.0.0.1:${port}` });

    const events = [];
    for await (const e of provider.stream(makeRequest(), account)) {
      events.push(e);
    }
    server.close();

    expect(events.some((e) => e.type === 'error' && e.error?.includes('not found'))).toBe(true);
  });

  it('turns thinking OFF for thinking-capable models (it is pure latency in an agent loop)', { timeout: 15000 }, async () => {
    const http = await import('node:http');
    // A reasoning model emits a long scratchpad before every answer; in an
    // agent loop every turn ends in a tool call, so that scratchpad is wasted
    // time — on a CPU-only box it can consume the entire timeout budget.
    const tagsBody = JSON.stringify({
      models: [{
        name: 'qwen3.5:4b', size: 3_300_000_000,
        details: { context_length: 32768 }, capabilities: ['completion', 'tools', 'thinking'],
      }],
    });
    let chatBody: Record<string, unknown> = {};

    const server = http.createServer((req, res) => {
      if (req.url?.includes('/api/tags')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(tagsBody);
        return;
      }
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        chatBody = JSON.parse(raw || '{}');
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        res.end(JSON.stringify({ message: { content: 'ok' } }) + '\n' + JSON.stringify({ done: true }) + '\n');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const provider = new OllamaProvider({ baseUrl: `http://127.0.0.1:${port}` });

    delete process.env.CROWN_OLLAMA_THINK;
    await provider.discoverModels();
    for await (const _ of provider.stream(makeRequest({ model: 'qwen3.5:4b' }), account)) { /* drain */ }
    server.close();

    expect(chatBody.think).toBe(false);
  });

  it('never sends a think flag to a model without a thinking template', { timeout: 15000 }, async () => {
    const http = await import('node:http');
    // Ollama rejects `think: true` on these, so the flag must be absent.
    const tagsBody = JSON.stringify({
      models: [{
        name: 'qwen2.5-coder:7b', size: 4_700_000_000,
        details: { context_length: 32768 }, capabilities: ['completion', 'tools'],
      }],
    });
    let chatBody: Record<string, unknown> = {};

    const server = http.createServer((req, res) => {
      if (req.url?.includes('/api/tags')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(tagsBody);
        return;
      }
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        chatBody = JSON.parse(raw || '{}');
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        res.end(JSON.stringify({ message: { content: 'ok' } }) + '\n' + JSON.stringify({ done: true }) + '\n');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const provider = new OllamaProvider({ baseUrl: `http://127.0.0.1:${port}` });

    await provider.discoverModels();
    for await (const _ of provider.stream(makeRequest({ model: 'qwen2.5-coder:7b' }), account)) { /* drain */ }
    server.close();

    expect('think' in chatBody).toBe(false);
  });
});

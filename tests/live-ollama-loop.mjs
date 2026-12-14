import { OllamaProvider } from '../src/providers/ollama/index.ts';

const MODEL = 'qwen3-coder:30b';
const account = { id: 'default', label: 'default', apiKey: '', health: { state: 'healthy', lastChecked: Date.now() } };

const provider = new OllamaProvider();
console.log('installed:', await provider.isInstalled());

const request = {
  model: MODEL,
  system: 'You are a coding agent. Use tools to answer.',
  messages: [
    { role: 'user', content: 'Read package.json and tell me the project name. Use the read_file tool.' },
  ],
  tools: [{
    name: 'read_file',
    description: 'Read a file from disk',
    input_schema: { type: 'object', properties: { path: { type: 'string', description: 'file path' } }, required: ['path'] },
  }],
  stream: true,
};

// ── Turn 1: expect a tool call ──
const t0 = Date.now();
let content = '';
let toolCall = null;
for await (const ev of provider.stream(request, account)) {
  if (ev.type === 'text_delta') content += ev.delta;
  if (ev.type === 'tool_use') toolCall = ev.toolCall;
  if (ev.type === 'error') { console.error('ERROR:', ev.error); process.exit(1); }
}
console.log('turn1_ms:', Date.now() - t0);
console.log('content:', JSON.stringify(content.slice(0, 120)));
console.log('toolCall:', JSON.stringify(toolCall));

if (!toolCall) { console.error('FAIL: no tool call on turn 1'); process.exit(1); }
if (!toolCall.name || String(toolCall.input?.path ?? '').length === 0) {
  console.error('FAIL: incomplete tool call', toolCall); process.exit(1);
}

// ── Turn 2: send tool result back, expect final answer ──
const request2 = {
  ...request,
  messages: [
    ...request.messages,
    {
      role: 'assistant',
      content: [
        { type: 'text', text: content },
        { type: 'tool_use', id: toolCall.id, name: toolCall.name, input: toolCall.input },
      ],
    },
    {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: toolCall.id, content: '{"name":"crown-code","version":"0.1.0","description":"A premium terminal coding agent"}' },
      ],
    },
  ],
};

const t1 = Date.now();
content = '';
let turn2ToolCall = null;
for await (const ev of provider.stream(request2, account)) {
  if (ev.type === 'text_delta') content += ev.delta;
  if (ev.type === 'tool_use') turn2ToolCall = ev.toolCall;
  if (ev.type === 'error') { console.error('ERROR:', ev.error); process.exit(1); }
}
console.log('turn2_ms:', Date.now() - t1);
console.log('answer:', JSON.stringify(content.slice(0, 200)));
console.log('turn2_toolCall:', JSON.stringify(turn2ToolCall));

const passed = content.toLowerCase().includes('crown-code') && !turn2ToolCall;
console.log(passed ? 'LIVE LOOP: PASS' : 'LIVE LOOP: FAIL');
process.exit(passed ? 0 : 1);

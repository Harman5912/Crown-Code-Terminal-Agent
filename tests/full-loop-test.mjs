/**
 * Headless full-loop test: wires the REAL components together
 * (ToolRegistry + OllamaProvider + CrownRouter) and runs a
 * multi-iteration agent loop that must create a file,
 * run a terminal command, and read the result back.
 */
import { createDefaultRegistry as createToolRegistry } from '../src/tools/registry/index.ts';
import { ProviderRegistry } from '../src/providers/registry/ProviderRegistry.ts';
import { CrownRouter } from '../src/providers/router/index.ts';
import { OllamaProvider } from '../src/providers/ollama/index.ts';
import { writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const MODEL = 'qwen3-coder:30b';
const WORK_DIR = process.cwd();
const VERIFY_FILE = join(WORK_DIR, '.crown-e2e-verify.txt');
const VERIFY_TXT = 'crown-e2e-' + Date.now();

const account = { id: 'default', label: 'default', apiKey: '', health: { state: 'healthy', lastChecked: Date.now() } };

// ── Setup registries (real code paths) ──
const toolRegistry = await createToolRegistry();
const providerRegistry = new ProviderRegistry();
providerRegistry.registerProvider({
  id: 'ollama', name: 'Ollama', type: 'local', enabled: true,
  accounts: [{ id: 'local', label: 'local', apiKey: '', health: { state: 'healthy', lastChecked: Date.now() } }],
  health: { state: 'healthy', lastChecked: Date.now() }, models: [],
});
const ollama = new OllamaProvider();
providerRegistry.registerAdapter(ollama);
await providerRegistry.discoverAllModels();
if ((providerRegistry.getProvider('ollama')?.models?.length ?? 0) === 0) {
  console.error('FAIL: no ollama models discovered');
  process.exit(1);
}
const router = new CrownRouter(providerRegistry);
router.setExplicitModel('ollama', MODEL);

// Tool defs in the same shape Agent.ts builds them (with schema sanitization)
const toolDefs = toolRegistry.list().map((t) => {
  const properties = {};
  for (const [key, param] of Object.entries(t.parameters)) {
    const { required: _required, ...rest } = param;
    properties[key] = rest;
  }
  return {
    name: t.name,
    description: t.description,
    input_schema: {
      type: 'object',
      properties,
      required: Object.entries(t.parameters).filter(([, p]) => p.required).map(([k]) => k),
    },
  };
});

const systemPrompt = `You are a coding agent working in ${WORK_DIR}.
Use tools to complete tasks. Confirm results by reading files back.
Available tools: ${toolRegistry.listNames().join(', ')}.`;

const messages = [
  {
    role: 'user',
    content: `Do EXACTLY these steps:
1. Use the write_file tool to create a file at ".crown-e2e-verify.txt" with exactly this content: ${VERIFY_TXT}
2. Use the terminal tool to run: type .crown-e2e-verify.txt
3. Use the read_file tool to read .crown-e2e-verify.txt back and confirm the content.
Then reply with just: DONE`,
  },
];

const classification = {
  type: 'tool_heavy', confidence: 0.9,
  requiredCapabilities: { coding: true, toolCalling: true },
  estimatedComplexity: 'medium',
};

const startTime = Date.now();
let iterations = 0;
const execLog = [];

for (let iter = 0; iter < 10; iter++) {
  iterations++;
  const request = {
    messages, tools: toolDefs, maxTokens: 16384,
    system: systemPrompt, stream: true, model: MODEL,
  };

  const toolCalls = [];
  let content = '';
  for await (const { event } of router.executeWithFallback(request, classification, classification.requiredCapabilities)) {
    if (event.type === 'text_delta') content += event.delta ?? '';
    else if (event.type === 'tool_use') toolCalls.push(event.toolCall);
    else if (event.type === 'error') { console.error('STREAM ERROR:', event.error); process.exit(1); }
  }

  console.log(`── iter ${iter}: content=${JSON.stringify(content.slice(0, 80))} toolCalls=${toolCalls.length}`);
  if (toolCalls.length === 0) {
    console.log('final answer received; loop ends');
    break;
  }

  if (toolCalls.length > 1) toolCalls.splice(1); // feed one at a time for strict ordering

  messages.push({
    role: 'assistant',
    content: [
      { type: 'text', text: content },
      ...toolCalls.map((tc) => ({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.input })),
    ],
  });

  const results = [];
  for (const tc of toolCalls) {
    const res = await toolRegistry.execute(tc.name, tc.input, {
      workingDir: WORK_DIR, allowedTools: [], deniedTools: [],
    });
    execLog.push({ tool: tc.name, input: tc.input, ok: !res.isError, out: res.output.slice(0, 100) });
    console.log(`   exec ${tc.name}(${JSON.stringify(tc.input).slice(0, 60)}) → ${res.isError ? 'ERR' : 'OK'}: ${res.output.slice(0, 60).replace(/\n/g, ' ')}`);
    results.push({ toolCallId: tc.id, content: res.output, isError: res.isError });
  }

  messages.push({
    role: 'user',
    content: results.map((tr) => ({ type: 'tool_result', tool_use_id: tr.toolCallId, content: tr.content, is_error: tr.isError })),
  });
}

// ── Assertions ──
const fileExists = existsSync(VERIFY_FILE);
const fileContent = fileExists ? readFileSync(VERIFY_FILE, 'utf8').trim() : '';
const wroteFile = execLog.some((e) => e.tool === 'write_file' && e.ok);
const ranTerminal = execLog.some((e) => e.tool === 'terminal' && e.ok);

if (fileExists) rmSync(VERIFY_FILE);

console.log('════════════════════════════');
console.log('iterations:', iterations, '| elapsed:', ((Date.now() - startTime) / 1000).toFixed(1) + 's');
console.log('write_file executed:', wroteFile);
console.log('terminal executed:', ranTerminal);
console.log('file exists:', fileExists, '| content match:', fileContent === VERIFY_TXT);

const pass = wroteFile && fileContent === VERIFY_TXT;
console.log(pass ? 'FULL AGENT LOOP: PASS' : 'FULL AGENT LOOP: FAIL');
process.exit(pass ? 0 : 1);

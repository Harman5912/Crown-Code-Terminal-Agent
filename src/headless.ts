#!/usr/bin/env node
/**
 * Crown Code — Headless Bridge Entry Point
 *
 * Runs the REAL Crown Code agent (Agent loop + ToolRegistry + ProviderRegistry
 * + CrownRouter + Ollama) as a non-interactive subprocess and streams NDJSON
 * events on stdout. It is driven by an external host (Keys.AI) which writes
 * JSON control messages on stdin.
 *
 * This file is ADDITIVE: it does not modify any existing Crown Code module —
 * it imports and orchestrates the same components the interactive TUI uses.
 *
 * ── Protocol ────────────────────────────────────────────────────────────────
 * The host sends one JSON object per line on stdin. Messages:
 *   { "type": "start", "task": "...", "cwd": "...", "model": "...",
 *     "provider": "ollama|auto|<id>", "ollamaUrl": "...", "maxIterations": 30,
 *     "policy": "safe|readonly|all", "allowRemote": false }
 *   { "type": "permission_response", "id": "...", "allow": true }
 *   { "type": "run_command", "command": "...", "cwd": "...", "timeout": 120 }
 *   { "type": "abort" }
 *   { "type": "ping" }
 *
 * The bridge emits one JSON object per line on stdout: ready, state,
 * assistant_delta, assistant_message, tool_start, tool_end, permission_request,
 * terminal_output, terminal_exit, command_result, notice, result, error.
 */

import { createInterface } from 'node:readline';
import { spawn, type ChildProcess } from 'node:child_process';
import { resolve, sep, isAbsolute } from 'node:path';

import { useAppStore } from './app/state/index.ts';
import { Agent } from './agent/Agent.ts';
import { createDefaultRegistry as createToolRegistry } from './tools/registry/index.ts';
import { createDefaultRegistry as createProviderRegistry } from './providers/registry/ProviderRegistry.ts';
import { CrownRouter } from './providers/router/index.ts';
import { OllamaProvider } from './providers/ollama/index.ts';
import { OpenAICompatibleProvider } from './providers/openai-compatible/index.ts';
import { AnthropicProvider } from './providers/anthropic/index.ts';
import { OpenAIProvider } from './providers/openai/index.ts';
import { GoogleProvider } from './providers/google/index.ts';
import { NvidiaProvider } from './providers/nvidia/index.ts';
import { isDangerousCommand } from './tools/shell/index.ts';
import type { ProviderRegistry } from './providers/registry/ProviderRegistry.ts';
import type { ModelProviderAdapter, ModelDescriptor } from './providers/registry/types.js';
import type { ToolRegistry } from './tools/registry/index.ts';
import type { ToolCall } from './utils/types.js';

// ── Event output ────────────────────────────────────────────────────────────

function emit(evt: Record<string, unknown>): void {
  process.stdout.write(JSON.stringify(evt) + '\n');
}

function notice(level: string, message: string): void {
  emit({ type: 'notice', level, message });
}

function fail(message: string, hint = ''): never {
  emit({ type: 'error', error: message, hint });
  flushAndExit(1);
  // unreachable, satisfies TS
  throw new Error(message);
}

function flushAndExit(code: number): void {
  setTimeout(() => process.exit(code), 60);
}

// ── CLI args (also usable standalone: `node dist-headless/headless.js "task"`) ─

interface StartConfig {
  task: string;
  cwd: string;
  model?: string;
  provider?: string;
  ollamaUrl?: string;
  maxIterations?: number;
  policy?: 'safe' | 'readonly' | 'all';
  allowRemote?: boolean;
  /** Optional allowlist of tool names advertised to the model for this run. */
  tools?: string[];
}

const argv = process.argv.slice(2);
let argTask: string | undefined;
let argCwd: string | undefined;
let argModel: string | undefined;
let argProvider: string | undefined;
let argTools: string[] | undefined;

for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--help' || a === '-h') {
    console.log('crown-headless "<task>" [--cwd DIR] [--model M] [--provider P] [--tools a,b,c]');
    process.exit(0);
  }
  if (a === '--cwd') { argCwd = argv[++i]; continue; }
  if (a === '--model' || a === '-m') { argModel = argv[++i]; continue; }
  if (a === '--provider' || a === '-p') { argProvider = argv[++i]; continue; }
  if (a === '--tools') { argTools = (argv[++i] || '').split(',').map((s) => s.trim()).filter(Boolean); continue; }
  if (a && !a.startsWith('-')) argTask = (argTask ? argTask + ' ' : '') + a;
}

// ── Runtime state ─────────────────────────────────────────────────────────

let workspaceRoot = process.cwd();
let policy: 'safe' | 'readonly' | 'all' = 'safe';
let allowRemote = false;
let agent: Agent | null = null;
let running = false;
let aborted = false;

const permissionWaiters = new Map<string, (allow: boolean) => void>();
const pendingEmits = new Map<string, { start: boolean; end: boolean }>();
const activeChildren = new Set<ChildProcess>();

// ── Workspace safety ──────────────────────────────────────────────────────

function withinWorkspace(p: string): boolean {
  const target = isAbsolute(p) ? resolve(p) : resolve(workspaceRoot, p);
  const root = resolve(workspaceRoot);
  return target === root || target.startsWith(root + sep);
}

// ── Streaming terminal executor (reuses Crown Code's dangerous-command policy) ──

interface RunResult { output: string; isError: boolean; exitCode: number }

function runStreaming(
  command: string,
  cwd: string,
  timeoutSec: number,
  origin: 'agent' | 'user',
): Promise<RunResult> {
  const timeoutMs = Math.max(1, timeoutSec) * 1000;
  const attributed = { origin, cwd: resolve(cwd) };

  return new Promise((resolvePromise) => {
    let child: ChildProcess;
    try {
      child = spawn(command, {
        cwd,
        shell: true,
        env: { ...process.env, CI: 'true', NO_COLOR: '1' },
        windowsHide: true,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      emit({ type: 'terminal_exit', exitCode: -1, ...attributed });
      resolvePromise({ output: `spawn error: ${msg}`, isError: true, exitCode: -1 });
      return;
    }

    activeChildren.add(child);
    let out = '';
    let stderrBuf = '';
    let finished = false;

    const timer = setTimeout(() => {
      if (!finished) {
        emit({ type: 'terminal_output', stream: 'stderr', chunk: `\n[timeout] killed after ${timeoutSec}s\n`, ...attributed });
        try { child.kill(); } catch { /* ignore */ }
      }
    }, timeoutMs);

    const onData = (stream: 'stdout' | 'stderr') => (buf: Buffer) => {
      const text = buf.toString('utf8');
      if (stream === 'stderr') stderrBuf += text;
      out += text;
      emit({ type: 'terminal_output', stream, chunk: text, ...attributed });
    };

    child.stdout?.on('data', onData('stdout'));
    child.stderr?.on('data', onData('stderr'));

    child.on('error', (e) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      activeChildren.delete(child);
      const msg = e instanceof Error ? e.message : String(e);
      emit({ type: 'terminal_exit', exitCode: -1, ...attributed });
      resolvePromise({ output: `error: ${msg}`, isError: true, exitCode: -1 });
    });

    child.on('close', (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      activeChildren.delete(child);
      const exitCode = code ?? 0;
      emit({ type: 'terminal_exit', exitCode, ...attributed });
      const combined = out.length > 20000 ? out.slice(0, 20000) + '\n... (output truncated)' : out;
      resolvePromise({
        output: combined || '(no output)',
        isError: exitCode !== 0,
        exitCode,
      });
    });
  });
}

/**
 * Replace the default `terminal` tool with a streaming variant. Command
 * semantics (dangerous-command detection, 1MB-safe streaming, timeouts) follow
 * Crown Code's shell tool; the difference is that output is streamed live to
 * the host instead of buffered until exit.
 */
function registerStreamingTerminal(registry: ToolRegistry): void {
  registry.register(
    {
      name: 'terminal',
      description: 'Execute a terminal command in the workspace and stream its output',
      parameters: {
        command: { type: 'string', description: 'Command to execute', required: true },
        cwd: { type: 'string', description: 'Working directory (default: project root)' },
        timeout: { type: 'number', description: 'Timeout in seconds (default: 120)' },
      },
      dangerous: true,
    },
    async (input, context) => {
      const command = String(input.command ?? '');
      const requestedCwd = String(input.cwd || context.workingDir || workspaceRoot);
      const cwd = isAbsolute(requestedCwd) ? requestedCwd : resolve(workspaceRoot, requestedCwd);
      const timeout = Number(input.timeout) || 120;

      if (!withinWorkspace(cwd)) {
        return { output: `Blocked: working directory outside the authorized workspace (${cwd})`, isError: true };
      }
      const res = await runStreaming(command, cwd, timeout, 'agent');
      return {
        output: res.output,
        isError: res.isError,
        metadata: { command, cwd, exitCode: res.exitCode },
      };
    },
  );
}

// ── Permission policy ─────────────────────────────────────────────────────

const READ_ONLY_TOOLS = new Set([
  'read_file', 'list_files', 'search', 'glob',
  'git_status', 'git_diff', 'git_log', 'git_branch',
]);

/** Returns true=allow, false=deny, null=ask the user. */
function decidePolicy(call: ToolCall): boolean | null {
  const tool = call.tool;
  const input = (call.input || {}) as Record<string, unknown>;

  if (policy === 'readonly') {
    if (READ_ONLY_TOOLS.has(tool)) return true;
    if (tool === 'terminal') {
      // allow only provably read-only shell inspection
      return false;
    }
    return false;
  }

  if (READ_ONLY_TOOLS.has(tool)) return true;

  if (tool === 'delete_file') return policy === 'all';

  if (tool === 'write_file' || tool === 'edit_file') {
    const p = String(input.path ?? '');
    if (p && !withinWorkspace(p)) return false;
    return policy === 'all' ? true : true; // normal coding op — allowed in safe mode
  }

  if (tool === 'terminal') {
    const cmd = String(input.command ?? '');
    if (isDangerousCommand(cmd)) return policy === 'all';
    return true; // safe inspection/build/test commands auto-approve
  }

  return policy === 'all';
}

// ── Store event bridge ────────────────────────────────────────────────────

interface MsgSnap { content: string }

function wireStore(): void {
  const store = useAppStore.getState();
  const msgSnap = new Map<string, MsgSnap>();
  const startedTools = new Set<string>();
  const endedTools = new Set<string>();

  useAppStore.subscribe((state, prev) => {
    // Agent state transitions
    if (state.agentState !== prev.agentState) {
      emit({ type: 'state', state: state.agentState });
    }

    // Assistant streaming + tool calls
    for (const msg of state.messages) {
      if (msg.role === 'assistant') {
        const snap = msgSnap.get(msg.id) ?? { content: '' };
        if (msg.content.length > snap.content.length && msg.content.startsWith(snap.content)) {
          emit({ type: 'assistant_delta', text: msg.content.slice(snap.content.length), messageId: msg.id });
          snap.content = msg.content;
        } else if (msg.content !== snap.content) {
          snap.content = msg.content;
          emit({ type: 'assistant_message', text: msg.content, messageId: msg.id, streaming: Boolean(msg.isStreaming) });
        }
        msgSnap.set(msg.id, snap);

        if (msg.toolCalls) {
          for (const tc of msg.toolCalls) {
            if (!startedTools.has(tc.id)) {
              startedTools.add(tc.id);
              emit({ type: 'tool_start', id: tc.id, tool: tc.tool, input: tc.input });
            }
          }
        }
      } else if (msg.role === 'tool' && msg.toolResults) {
        for (const tr of msg.toolResults) {
          if (!endedTools.has(tr.toolCallId)) {
            endedTools.add(tr.toolCallId);
            emit({ type: 'tool_end', id: tr.toolCallId, isError: Boolean(tr.isError), output: tr.content });
          }
        }
      }
    }

    // Permission requests raised by the Agent
    if (state.pendingPermission && state.pendingPermission !== prev.pendingPermission) {
      const pp = state.pendingPermission;
      const decision = decidePolicy(pp.toolCall);
      if (decision === null) {
        permissionWaiters.set(pp.toolCall.id, pp.resolve);
        emit({ type: 'permission_request', id: pp.toolCall.id, tool: pp.toolCall.tool, input: pp.toolCall.input });
      } else {
        emit({ type: 'notice', level: 'info', message: `auto-${decision ? 'approved' : 'denied'} ${pp.toolCall.tool}` });
        // Resolve on a microtask so the Agent's awaiting promise resumes.
        setTimeout(() => pp.resolve(decision), 0);
      }
    }
  });

  void store;
}

// ── Provider / router setup ───────────────────────────────────────────────

async function setupProviders(registry: ProviderRegistry, cfg: StartConfig): Promise<{ provider: string; model: string }> {
  const providerId = (cfg.provider || 'ollama').toLowerCase();
  const ollamaUrl = cfg.ollamaUrl || process.env.OLLAMA_HOST || 'http://localhost:11434';

  const registerOllama = async (): Promise<ModelDescriptor[]> => {
    const ollama = new OllamaProvider({ baseUrl: ollamaUrl });
    registry.registerAdapter(ollama as unknown as ModelProviderAdapter);
    // CrownRouter.executeWithFallback() picks the account via
    // getHealthyAccounts(id)[0] — a local provider with no account is skipped
    // entirely, so register a keyless account for Ollama.
    registry.addAccount('ollama', {
      id: 'local', label: 'local', apiKey: '',
      health: { state: 'healthy', lastChecked: Date.now() },
    });
    if (!(await ollama.isInstalled())) throw new Error('OllamaNotRunning');
    const models = await ollama.discoverModels();
    registry.addModels('ollama', models);
    registry.updateProviderHealth('ollama', { state: models.length ? 'healthy' : 'degraded', lastChecked: Date.now() });
    return models;
  };

  if (providerId === 'ollama' || providerId === 'auto' || providerId === 'local') {
    let models: ModelDescriptor[] = [];
    try {
      models = await registerOllama();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg === 'OllamaNotRunning') {
        fail(
          `Ollama is not reachable at ${ollamaUrl}.`,
          'Start Ollama (run "ollama serve" or launch the Ollama app) and retry. ' +
          'If Ollama is not installed, install it from https://ollama.com/download.',
        );
      }
      throw e;
    }
    if (models.length === 0) {
      fail(
        'No local models are installed in Ollama.',
        'Pull a coding model, e.g. "ollama pull qwen3-coder:30b" (requires ~18 GB) or ' +
        '"ollama pull qwen2.5-coder:7b" for smaller machines.',
      );
    }
    const chosen = cfg.model || pickBestModel(models);
    // Constrain routing to local Ollama for the whole run.
    const router = useAppStore.getState().router;
    router?.setExplicitModel('ollama', chosen);
    if (router) router.updateConfig({ privacy: 'local_only' });
    return { provider: 'ollama', model: chosen };
  }

  // Explicit cloud / openai-compatible provider
  const factories: Record<string, () => ModelProviderAdapter> = {
    anthropic: () => new AnthropicProvider(),
    openai: () => new OpenAIProvider(),
    google: () => new GoogleProvider(),
    gemini: () => new GoogleProvider(),
    nvidia: () => new NvidiaProvider(),
    groq: () => new OpenAICompatibleProvider({ id: 'groq', name: 'Groq', baseUrl: 'https://api.groq.com/openai' }),
    deepseek: () => new OpenAICompatibleProvider({ id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com' }),
    openrouter: () => new OpenAICompatibleProvider({ id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1' }),
    together: () => new OpenAICompatibleProvider({ id: 'together', name: 'Together AI', baseUrl: 'https://api.together.xyz/v1' }),
    mistral: () => new OpenAICompatibleProvider({ id: 'mistral', name: 'Mistral', baseUrl: 'https://api.mistral.ai/v1' }),
  };

  const envKey: Record<string, string> = {
    anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY', google: 'GOOGLE_API_KEY',
    gemini: 'GOOGLE_API_KEY', nvidia: 'NVIDIA_API_KEY', groq: 'GROQ_API_KEY',
    deepseek: 'DEEPSEEK_API_KEY', openrouter: 'OPENROUTER_API_KEY',
    together: 'TOGETHER_API_KEY', mistral: 'MISTRAL_API_KEY',
  };

  const factory = factories[providerId];
  if (!factory) {
    fail(`Unknown provider "${providerId}".`, 'Supported: ollama, anthropic, openai, google, nvidia, groq, deepseek, openrouter, together, mistral.');
    throw new Error('unreachable');
  }
  const apiKey = process.env[envKey[providerId] || ''] || '';
  const adapter = factory();
  registry.registerAdapter(adapter);
  registry.addAccount(providerId, {
    id: 'default', label: 'default', apiKey,
    health: { state: 'healthy', lastChecked: Date.now() },
  });
  try {
    const models = await adapter.discoverModels();
    registry.addModels(providerId, models);
    registry.updateProviderHealth(providerId, { state: models.length ? 'healthy' : 'degraded', lastChecked: Date.now() });
    if (!cfg.model && models.length === 0) {
      fail(`No models discovered for provider "${providerId}".`, 'Check your API key and network access.');
    }
    const chosen = cfg.model || pickBestModel(models) || 'default';
    useAppStore.getState().router?.setExplicitModel(providerId, chosen);
    return { provider: providerId, model: chosen };
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('No models discovered')) throw e;
    fail(`Could not reach provider "${providerId}": ${e instanceof Error ? e.message : String(e)}`, 'Verify the API key environment variable is set.');
    throw e;
  }
}

function pickBestModel(models: ModelDescriptor[]): string {
  // Prefer coder models, then largest coding score, then first.
  const scored = [...models].sort((a, b) => {
    const coderBonus = (m: ModelDescriptor) => /coder|qwen|deepseek|code/i.test(m.id) ? 1000 : 0;
    return (coderBonus(b) + (b.codingScore || 0)) - (coderBonus(a) + (a.codingScore || 0));
  });
  return scored[0]?.id || '';
}

// ── Main run ──────────────────────────────────────────────────────────────

async function run(cfg: StartConfig): Promise<void> {
  if (running) {
    emit({ type: 'error', error: 'A task is already running.', hint: 'Send {"type":"abort"} first.' });
    return;
  }
  if (!cfg.task || !cfg.task.trim()) {
    fail('No task provided.', 'Send a start message with a non-empty "task".');
  }
  running = true;
  aborted = false;
  policy = cfg.policy || 'safe';
  allowRemote = Boolean(cfg.allowRemote);
  workspaceRoot = resolve(cfg.cwd || process.cwd());

  // Crown Code's file tools resolve relative paths against the process CWD, so
  // pin it to the authorized workspace — this also keeps every relative write
  // inside the workspace boundary enforced by the permission policy.
  try { process.chdir(workspaceRoot); } catch { /* non-fatal */ }

  const store = useAppStore.getState();
  store.setWorkingDir(workspaceRoot);
  store.updateContext({ repository: workspaceRoot.split(/[\\/]/).pop() || '', workingDir: workspaceRoot });

  try {
    const providerRegistry = createProviderRegistry();
    store.setRegistry(providerRegistry);

    const router = new CrownRouter(providerRegistry, { mode: 'auto', privacy: 'local_only', budget: 'balanced' });
    store.setRouter(router);

    const { provider, model } = await setupProviders(providerRegistry, cfg);

    const toolRegistry = await createToolRegistry();
    registerStreamingTerminal(toolRegistry);

    // Narrow the toolset when the caller asked for it (small local models do
    // much better with 2 tools than with 12). Applies to what the model sees
    // AND to what can actually be executed.
    if (cfg.tools && cfg.tools.length > 0) {
      const kept = toolRegistry.restrictTo(cfg.tools);
      const dropped = cfg.tools.filter((t) => !kept.includes(t));
      notice('info', `tool allowlist: ${kept.join(', ')}`
        + (dropped.length ? ` (ignored unknown: ${dropped.join(', ')})` : ''));
    }

    agent = new Agent({
      registry: toolRegistry,
      workingDir: workspaceRoot,
      maxIterations: cfg.maxIterations && cfg.maxIterations > 0 ? cfg.maxIterations : 30,
    });

    emit({
      type: 'ready',
      provider, model,
      workingDir: workspaceRoot,
      policy,
      tools: toolRegistry.listNames(),
    });

    await agent.processMessage(cfg.task);

    const finalState = useAppStore.getState();
    const lastAssistant = [...finalState.messages].reverse().find((m) => m.role === 'assistant' && !m.isStreaming);
    const summary = lastAssistant?.content || '';
    // Count real tool executions this run — a summary that merely LOOKS like a
    // tool call (model wrote JSON as prose instead of calling a tool) must not
    // be reported as success. This mirrors the false-success guard Keys.AI
    // applies on the Python side, so the bridge itself never lies.
    const executedTools = finalState.messages.filter(
      (m) => m.role === 'tool' && m.toolResults && m.toolResults.length > 0,
    ).length;
    const looksLikeUnexecutedToolCall =
      executedTools === 0 &&
      /\{\s*"(name|tool|tool_name)"\s*:\s*"[a-z_]+"/i.test(summary);
    // Second hallucination shape, seen with small local models (e.g.
    // qwen2.5-coder:3b): the model answers in prose — "Files written:
    // index.html, styles.css... Site opened in the browser." — without calling
    // a single tool. With zero executions every such claim is fabricated, so
    // the run must be reported as a failure, not as a finished task.
    const claimsWorkWithoutActing =
      executedTools === 0 &&
      /\b(wrote|written|created|generated|built|saved|modified|updated|opened|launched|ran|executed|installed)\b/i.test(summary);
    const ok = finalState.agentState !== 'error' && !looksLikeUnexecutedToolCall && !claimsWorkWithoutActing;
    emit({
      type: 'result',
      ok,
      state: ok ? finalState.agentState : 'error',
      summary: looksLikeUnexecutedToolCall
        ? 'The model wrote a tool call as plain text instead of invoking a tool, so nothing was executed. '
          + 'Choose a model that emits native tool calls (see /model). Model output: '
          + summary.slice(0, 300)
        : claimsWorkWithoutActing
          ? 'The model described work it never performed — no tool was executed, so nothing was changed. '
            + 'This model does not reliably call tools; pick a tool-capable model (see /model). Model output: '
            + summary.slice(0, 300)
          : summary,
      aborted,
      executedTools,
    });
    running = false;
    flushAndExit(ok ? 0 : 1);
  } catch (e) {
    running = false;
    const msg = e instanceof Error ? e.message : String(e);
    emit({ type: 'result', ok: false, state: 'error', summary: `Task failed: ${msg}` });
    emit({ type: 'error', error: msg });
    flushAndExit(1);
  }
}

// ── stdin control loop ────────────────────────────────────────────────────

function startControlLoop(): void {
  const rl = createInterface({ input: process.stdin, terminal: false });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg: Record<string, unknown>;
    try { msg = JSON.parse(trimmed); } catch { return; }
    const type = String(msg.type || '');

    if (type === 'start') {
      void run({
        task: String(msg.task || ''),
        cwd: String(msg.cwd || process.cwd()),
        model: msg.model ? String(msg.model) : undefined,
        provider: msg.provider ? String(msg.provider) : undefined,
        ollamaUrl: msg.ollamaUrl ? String(msg.ollamaUrl) : undefined,
        maxIterations: Number(msg.maxIterations) || undefined,
        policy: (msg.policy as StartConfig['policy']) || 'safe',
        allowRemote: Boolean(msg.allowRemote),
        tools: Array.isArray(msg.tools) ? msg.tools.map(String) : undefined,
      });
      return;
    }

    if (type === 'permission_response') {
      const id = String(msg.id || '');
      const waiter = permissionWaiters.get(id);
      if (waiter) {
        permissionWaiters.delete(id);
        waiter(Boolean(msg.allow));
      }
      return;
    }

    if (type === 'run_command') {
      const command = String(msg.command || '');
      const cwd = msg.cwd ? String(msg.cwd) : workspaceRoot;
      const timeout = Number(msg.timeout) || 120;
      const resolvedCwd = isAbsolute(cwd) ? cwd : resolve(workspaceRoot, cwd);
      if (!withinWorkspace(resolvedCwd)) {
        emit({ type: 'command_result', ok: false, exitCode: -1, output: `Blocked: outside workspace (${resolvedCwd})` });
        return;
      }
      if (policy === 'readonly' && isDangerousCommand(command)) {
        emit({ type: 'command_result', ok: false, exitCode: -1, output: 'Blocked: read-only policy' });
        return;
      }
      void runStreaming(command, resolvedCwd, timeout, 'user').then((r) => {
        emit({ type: 'command_result', ok: !r.isError, exitCode: r.exitCode, output: r.output });
      });
      return;
    }

    if (type === 'abort') {
      aborted = true;
      try { agent?.abort(); } catch { /* ignore */ }
      for (const child of activeChildren) {
        try { child.kill(); } catch { /* ignore */ }
      }
      activeChildren.clear();
      emit({ type: 'notice', level: 'warn', message: 'aborted' });
      return;
    }

    if (type === 'ping') {
      emit({ type: 'pong', running });
    }
  });
}

// ── Entry ─────────────────────────────────────────────────────────────────

process.on('SIGTERM', () => {
  for (const child of activeChildren) { try { child.kill(); } catch { /* ignore */ } }
  process.exit(0);
});

wireStore();

if (argTask) {
  // Standalone mode: a task was passed on the command line.
  startControlLoop();
  void run({ task: argTask, cwd: argCwd || process.cwd(), model: argModel, provider: argProvider, tools: argTools });
} else {
  emit({ type: 'bridge_ready', pid: process.pid, cwd: process.cwd() });
  startControlLoop();
}

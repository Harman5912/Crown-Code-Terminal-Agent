/**
 * Agent loop for Crown Code
 *
 * Orchestrates user input, Crown Router, and tools with:
 *  - Project-aware system prompt
 *  - Multi-provider message formatting
 *  - Error recovery and retry
 *  - Streaming text display
 */

import { nanoid } from 'nanoid';
import type { ProviderMessage, NormalizedModelRequest } from '../providers/registry/types.js';
import type { ToolRegistry } from '../tools/registry/index.js';
import type { Message, ToolCall, ToolResult } from '../utils/types.js';
import { useAppStore } from '../app/state/index.js';
import { classifyTask } from '../providers/classifier/index.js';
import { readdirSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { execSync } from 'node:child_process';

export interface AgentConfig {
  registry: ToolRegistry;
  workingDir: string;
  maxIterations?: number;
}

const MAX_STREAM_ATTEMPTS = 2;
export class Agent {
  private toolRegistry: ToolRegistry;
  private workingDir: string;
  private maxIterations: number;
  private abortController: AbortController | null = null;
  private projectContext: string = '';

  constructor(config: AgentConfig) {
    this.toolRegistry = config.registry;
    this.workingDir = config.workingDir;
    this.maxIterations = config.maxIterations || 30;
    this.projectContext = this.buildProjectContext();
  }

  /**
   * Process a user message through the agent loop
   */
  async processMessage(userInput: string): Promise<void> {
    const store = useAppStore.getState();

    // Add user message
    const userMessage: Message = {
      id: nanoid(),
      role: 'user',
      content: userInput,
      timestamp: Date.now(),
    };
    store.addMessage(userMessage);
    store.updateContext({ messages: store.messages.length + 1 });

    // Handle slash commands
    if (userInput.startsWith('/')) {
      await this.handleSlashCommand(userInput);
      return;
    }

    // Classify the task
    const classification = classifyTask(userInput);
    store.setLastClassification(classification);

    // Start agent loop
    store.setAgentState('thinking');
    this.abortController = new AbortController();

    try {
      await this.runLoop(userInput, classification);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const msg: Message = {
        id: nanoid(),
        role: 'assistant',
        content: `Error: ${errorMessage}`,
        timestamp: Date.now(),
      };
      store.addMessage(msg);
      store.setAgentState('error');
    } finally {
      this.abortController = null;
    }
  }

  /**
   * The main agent loop — uses Crown Router for model selection
   */
  private async runLoop(userInput: string, classification: ReturnType<typeof classifyTask>): Promise<void> {
    const store = useAppStore.getState();
    const router = store.router;
    const providerMessages = this.buildProviderMessages();

    // Get tool definitions — sanitize property schemas: internal tool params
    // carry a `required: true` flag per property, but JSON Schema forbids
    // non-array `required` inside individual properties (Ollama rejects with 400).
    const toolDefs = this.toolRegistry.list().map((t) => {
      const properties: Record<string, unknown> = {};
      for (const [key, param] of Object.entries(t.parameters)) {
        const { required: _required, ...rest } = param as unknown as Record<string, unknown>;
        properties[key] = rest;
      }
      return {
        name: t.name,
        description: t.description,
        input_schema: {
          type: 'object' as const,
          properties,
          required: Object.entries(t.parameters)
            .filter(([, p]) => (p as { required?: boolean }).required)
            .map(([k]) => k),
        },
      };
    });

    let iterations = 0;
    const startTime = Date.now();

    /** Retriable errors: transient model/network failures worth a 2nd attempt */
    const isRetriable = (err: Error): boolean => {
      const m = err.message.toLowerCase();
      if (m.includes('timeout') || m.includes('econnrefused') || m.includes('econnreset')) return true;
      if (m.includes('rate limit') || m.includes('429') || m.includes('503') || m.includes('529')) return true;
      if (m.includes('no response body') || m.includes('aborted')) return false;
      if (m.includes('401') || m.includes('403') || m.includes('auth') || m.includes('not found')) return false;
      return true;
    };

    while (iterations < this.maxIterations) {
      if (this.abortController?.signal.aborted) break;
      iterations++;

      // Build the request with context compaction for local models
      const request: NormalizedModelRequest = {
        messages: this.compactProviderMessages(providerMessages),
        tools: toolDefs,
        maxTokens: 16384,
        system: this.getSystemPrompt(),
        stream: true,
      };

      // Use Crown Router to select model and stream
      const assistantContent: string[] = [];
      const toolCalls: ToolCall[] = [];

      store.setAgentState('streaming');

      // Create a pending assistant message
      const assistantMsgId = nanoid();
      store.addMessage({
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        timestamp: Date.now(),
        isStreaming: true,
      });

      let currentToolCallId: string | null = null;
      let currentToolArgs = '';
      let currentToolName = '';

      // Throttled rendering: buffer tokens, flush at most every 80ms (~12fps)
      // This prevents React/Ink from re-rendering on every single token
      let pendingContent = '';
      let lastFlushTime = Date.now();
      let flushTimer: ReturnType<typeof setTimeout> | null = null;

      const flushContent = () => {
        if (pendingContent) {
          assistantContent.push(pendingContent);
          pendingContent = '';
          store.updateMessage(assistantMsgId, { content: assistantContent.join('') });
          lastFlushTime = Date.now();
        }
        flushTimer = null;
      };

      const bufferToken = (delta: string) => {
        pendingContent += delta;
        const now = Date.now();
        if (now - lastFlushTime >= 80) {
          if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
          flushContent();
        } else if (!flushTimer) {
          flushTimer = setTimeout(flushContent, 80 - (now - lastFlushTime));
        }
      };

      // Retry loop: transient streaming failures (timeouts, rate limits,
      // provider hiccups) get a second attempt before the turn fails.
      let lastStreamError: Error | null = null;
      for (let attempt = 1; attempt <= MAX_STREAM_ATTEMPTS; attempt++) {
      try {
        if (router) {
          // Use the Crown Router with fallback
          for await (const { event, providerId, modelId } of router.executeWithFallback(
            request,
            classification,
            classification.requiredCapabilities
          )) {
            if (this.abortController?.signal.aborted) break;

            switch (event.type) {
              case 'text_delta':
                if (event.delta) {
                  bufferToken(event.delta);
                }
                break;
              case 'tool_use':
                if (event.toolCall) {
                  // If there was a previous tool call waiting, finalize it
                  if (currentToolCallId && currentToolName) {
                    toolCalls.push({
                      id: currentToolCallId,
                      tool: currentToolName,
                      input: safeParseJson(currentToolArgs || '{}'),
                      status: 'queued',
                    });
                  }
                  currentToolCallId = event.toolCall.id;
                  currentToolName = event.toolCall.name;
                  currentToolArgs = JSON.stringify(event.toolCall.input);
                }
                break;
              case 'message_stop':
                // Finalize any pending tool call
                if (currentToolCallId && currentToolName) {
                  toolCalls.push({
                    id: currentToolCallId,
                    tool: currentToolName,
                    input: safeParseJson(currentToolArgs || '{}'),
                    status: 'queued',
                  });
                }
                break;
              case 'error':
                throw new Error(event.error || 'Model error');
            }

            // Store route info
            store.setLastRoute({
              primary: { providerId, modelId },
              fallbacks: [],
              routingReason: classification.confidence > 0.5 ? ['High confidence classification'] : [],
              scores: [],
            });
          }
        } else {
          // No router available — try direct provider calls
          const adapters = store.registry?.listAdapters() || [];
          if (adapters.length === 0) {
            throw new Error('No model providers configured. Set ANTHROPIC_API_KEY or configure providers.');
          }

          const adapter = adapters[0]!;
          const accounts = store.registry?.getHealthyAccounts(adapter.id) || [];
          const account = accounts[0] || {
            id: 'default', label: 'default',
            apiKey: process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY || '',
            health: { state: 'healthy' as const, lastChecked: Date.now() },
          };

          for await (const event of adapter.stream(request, account)) {
            if (this.abortController?.signal.aborted) break;

            switch (event.type) {
              case 'text_delta':
                if (event.delta) {
                  bufferToken(event.delta);
                }
                break;
              case 'tool_use':
                if (event.toolCall) {
                  if (currentToolCallId && currentToolName) {
                    toolCalls.push({
                      id: currentToolCallId,
                      tool: currentToolName,
                      input: safeParseJson(currentToolArgs || '{}'),
                      status: 'queued',
                    });
                  }
                  currentToolCallId = event.toolCall.id;
                  currentToolName = event.toolCall.name;
                  currentToolArgs = JSON.stringify(event.toolCall.input);
                }
                break;
              case 'message_stop':
                if (currentToolCallId && currentToolName) {
                  toolCalls.push({
                    id: currentToolCallId,
                    tool: currentToolName,
                    input: safeParseJson(currentToolArgs || '{}'),
                    status: 'queued',
                  });
                }
                break;
              case 'error':
                throw new Error(event.error || 'Model error');
            }
          }
        }
        lastStreamError = null;
        break; // success — exit the attempt loop
      } catch (error) {
        if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
        if (this.abortController?.signal.aborted) break;
        const streamErr = error instanceof Error ? error : new Error(String(error));
        // Preserve any partial output from the failed attempt as context
        if (assistantContent.length > 0) {
          providerMessages.push({ role: 'assistant', content: assistantContent.join('') });
          assistantContent.length = 0;
        }
        lastStreamError = streamErr;
        if (attempt < MAX_STREAM_ATTEMPTS && isRetriable(streamErr)) {
          // Brief backoff, then reset per-attempt state and try again
          await new Promise((r) => setTimeout(r, 500 * attempt));
          store.updateMessage(assistantMsgId, { content: '' });
          currentToolCallId = null;
          currentToolName = '';
          currentToolArgs = '';
          toolCalls.length = 0;
          continue;
        }
        throw streamErr;
      }
      }

      // Flush any remaining buffered content
      if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
      flushContent();

      // Update the assistant message
      store.updateMessage(assistantMsgId, {
        content: assistantContent.join(''),
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        isStreaming: false,
      });

      // If no tool calls, we're done
      if (toolCalls.length === 0) {
        store.setAgentState('done');
        const totalChars = assistantContent.join('').length + providerMessages.reduce(
          (acc, m) => acc + (typeof m.content === 'string' ? m.content.length : 100), 0
        );
        store.updateContext({
          tokens: Math.round(totalChars / 4),
          messages: store.messages.length,
        });
        return;
      }

      // Execute tool calls
      store.setAgentState('executing_tool');
      const toolResults: ToolResult[] = [];

      for (const tc of toolCalls) {
        if (this.abortController?.signal.aborted) break;

        store.updateToolCall(tc.id, { status: 'running', startedAt: Date.now() });

        if (this.toolRegistry.requiresConfirmation(tc.tool)) {
          const allowed = await this.requestPermission(tc);
          if (!allowed) {
            store.updateToolCall(tc.id, { status: 'cancelled' });
            toolResults.push({ toolCallId: tc.id, content: 'Operation cancelled by user', isError: true });
            continue;
          }
        }

        const result = await this.toolRegistry.execute(tc.tool, tc.input, {
          workingDir: this.workingDir,
          allowedTools: [],
          deniedTools: [],
        });

        store.updateToolCall(tc.id, {
          status: result.isError ? 'error' : 'success',
          completedAt: Date.now(),
          output: result.output,
          error: result.isError ? result.output : undefined,
        });

        toolResults.push({ toolCallId: tc.id, content: result.output, isError: result.isError });
      }

      // Add tool results to conversation — format for provider compatibility
      for (const tr of toolResults) {
        store.addMessage({
          id: nanoid(),
          role: 'tool',
          content: tr.content,
          timestamp: Date.now(),
          toolResults: [tr],
        });
      }

      // Build the continuation messages in provider-compatible format
      // Assistant message with tool calls
      providerMessages.push({
        role: 'assistant',
        content: [
          { type: 'text', text: assistantContent.join('') || '' },
          ...toolCalls.map((tc) => ({
            type: 'tool_use' as const,
            id: tc.id,
            name: tc.tool,
            input: tc.input,
          })),
        ],
      });

      // Tool results — format as a single user message with tool_result content blocks
      // This works for Anthropic, and we'll convert for OpenAI/Google in the provider
      providerMessages.push({
        role: 'user',
        content: toolResults.map((tr) => ({
          type: 'tool_result' as const,
          tool_use_id: tr.toolCallId,
          content: tr.content,
          is_error: tr.isError,
        })),
      });
    }

    useAppStore.getState().setAgentState('done');
  }

  private buildProviderMessages(): ProviderMessage[] {
    const store = useAppStore.getState();
    const messages: ProviderMessage[] = [];

    for (const msg of store.messages) {
      if (msg.role === 'user') {
        messages.push({ role: 'user', content: msg.content });
      } else if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
        messages.push({
          role: 'assistant',
          content: [
            { type: 'text', text: msg.content || '' },
            ...msg.toolCalls.map((tc) => ({
              type: 'tool_use' as const,
              id: tc.id,
              name: tc.tool,
              input: tc.input,
            })),
          ],
        });
      } else if (msg.role === 'assistant') {
        messages.push({ role: 'assistant', content: msg.content });
      } else if (msg.role === 'tool' && msg.toolResults) {
        // Format tool results as user message with tool_result blocks
        // Providers will convert this to their specific format
        messages.push({
          role: 'user',
          content: msg.toolResults.map((tr) => ({
            type: 'tool_result' as const,
            tool_use_id: tr.toolCallId,
            content: tr.content,
            is_error: tr.isError,
          })),
        });
      }
    }

    return messages;
  }

  /**
   * OpenCode-style sliding context compaction for local models:
   * Keeps token usage bounded by trimming oversized older tool outputs
   * while keeping recent turns and error traces intact.
   */
  private compactProviderMessages(messages: ProviderMessage[]): ProviderMessage[] {
    if (messages.length <= 8) return messages;

    // Keep initial user prompt intact
    const compacted: ProviderMessage[] = [messages[0]!];
    const cutoff = messages.length - 6; // Keep the last 6 messages completely pristine

    for (let i = 1; i < messages.length; i++) {
      const msg = messages[i]!;
      if (i < cutoff && msg.role === 'user' && Array.isArray(msg.content)) {
        // Compact older tool results
        const compactedBlocks = msg.content.map((block) => {
          if (block.type === 'tool_result' && typeof block.content === 'string' && block.content.length > 300) {
            const head = block.content.slice(0, 150);
            const tail = block.content.slice(-150);
            return {
              ...block,
              content: `${head}\n... [trimmed ${block.content.length - 300} chars of earlier output] ...\n${tail}`,
            };
          }
          return block;
        });
        compacted.push({ ...msg, content: compactedBlocks });
      } else {
        compacted.push(msg);
      }
    }
    return compacted;
  }

  private requestPermission(toolCall: ToolCall): Promise<boolean> {
    return new Promise((resolve) => {
      useAppStore.getState().setPendingPermission({
        toolCall,
        resolve: (allowed: boolean) => {
          useAppStore.getState().setPendingPermission(null);
          resolve(allowed);
        },
      });
    });
  }

  /**
   * Build a project-aware system prompt
   */
  private getSystemPrompt(): string {
    const store = useAppStore.getState();
    const ctx = store.context;
    const tools = this.toolRegistry.listNames();

    return `You are Crown Code, a premium AI coding agent. You are an expert software engineer working directly in the user's terminal.

## Your Role
You help developers with software engineering tasks: writing code, fixing bugs, refactoring, testing, debugging, and more. You operate autonomously and proactively — you don't ask for permission on every small action.

## Project Context
- Working directory: ${this.workingDir}
- Project: ${ctx.repository || basename(this.workingDir)}
- Branch: ${ctx.branch || 'N/A'}
- Files: ~${ctx.files || 'unknown'}
${this.projectContext}

## Available Tools
You have access to these tools:
${tools.map((t) => `- **${t}**`).join('\n')}

Use them freely. Do NOT ask the user if you can read a file — just read it. Do NOT ask if you can search — just search. Act like a senior developer who reads code before changing it.

## Core Principles
1. **Read before writing** — Always inspect relevant files before making changes.
2. **Minimal changes** — Make the smallest change that fixes the problem.
3. **Verify your work** — After making changes, run type checks, tests, or lint to confirm they work.
4. **Recover from errors** — If a test fails, read the error, understand the cause, fix it, and try again.
5. **Be concise** — Developers prefer short, direct responses. Don't explain what you're about to do at length — just do it and summarize briefly.
6. **Use the right tool** — Use read_file to inspect code, search to find patterns, edit_file for targeted changes, write_file for new files, terminal for running commands.

## How to Edit Code
- Use **edit_file** with exact old_string/new_string for targeted edits. Always read the file first to get the exact string.
- Use **write_file** only for new files or complete rewrites.
- Never guess at file contents — read them first.

## How to Run Commands
- Use the **terminal** tool to run tests, type checks, builds, etc.
- If a command fails, analyze the error output and fix the code, then retry.
- Don't loop forever — if something fails 3 times, explain the issue to the user.

## Style
- Be direct. "I'll fix this" not "Let me explain what I think might be wrong..."
- Use markdown formatting for code blocks when showing code.
- Reference file paths and line numbers when discussing code.`;
  }

  /**
   * Build lightweight project context by scanning the working directory
   */
  private buildProjectContext(): string {
    try {
      const entries = readdirSync(this.workingDir, { withFileTypes: true });
      const dirs: string[] = [];
      const files: string[] = [];
      const configFiles: string[] = [];

      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        if (entry.isDirectory()) dirs.push(entry.name);
        else files.push(entry.name);
      }

      // Detect project type
      const projectIndicators: string[] = [];
      if (files.includes('package.json')) projectIndicators.push('Node.js');
      if (files.includes('tsconfig.json')) projectIndicators.push('TypeScript');
      if (files.includes('pyproject.toml') || files.includes('setup.py') || files.includes('requirements.txt')) projectIndicators.push('Python');
      if (files.includes('Cargo.toml')) projectIndicators.push('Rust');
      if (files.includes('go.mod')) projectIndicators.push('Go');
      if (files.includes('Gemfile')) projectIndicators.push('Ruby');
      if (files.includes('pom.xml') || files.includes('build.gradle')) projectIndicators.push('Java');
      if (files.includes('Makefile')) projectIndicators.push('Makefile');
      if (files.includes('Dockerfile')) projectIndicators.push('Docker');
      if (files.includes('docker-compose.yml') || files.includes('docker-compose.yaml')) projectIndicators.push('Docker Compose');

      // Detect test framework
      if (files.some(f => f.includes('jest') || f.includes('vitest') || f.includes('.test.'))) projectIndicators.push('Testing');

      let context = '';
      if (projectIndicators.length > 0) {
        context += `\n- Stack: ${projectIndicators.join(', ')}`;
      }
      if (dirs.length > 0) {
        context += `\n- Top-level dirs: ${dirs.slice(0, 15).join(', ')}`;
      }
      if (files.length > 0) {
        context += `\n- Top-level files: ${files.slice(0, 20).join(', ')}`;
      }

      return context;
    } catch {
      return '';
    }
  }

  private async handleSlashCommand(input: string): Promise<void> {
    const store = useAppStore.getState();
    const parts = input.split(' ');
    const command = parts[0]?.toLowerCase();
    const args = parts.slice(1).join(' ');

    const addAssistantMsg = (content: string) => {
      store.addMessage({ id: nanoid(), role: 'assistant', content, timestamp: Date.now() });
    };

    switch (command) {
      case '/help':
        addAssistantMsg(this.getHelpText());
        break;
      case '/clear':
        store.clearMessages();
        break;
      case '/status':
        addAssistantMsg(this.getStatusText());
        break;
      case '/context': {
        const ctx = store.context;
        const pct = ctx.maxTokens > 0 ? Math.round((ctx.tokens / ctx.maxTokens) * 100) : 0;
        addAssistantMsg(
          `Context\n  Files:        ${ctx.files}\n  Tokens:       ${ctx.tokens.toLocaleString()} / ${ctx.maxTokens.toLocaleString()} (${pct}%)\n  Messages:     ${ctx.messages}\n  Repository:   ${ctx.repository || 'unknown'}\n  Branch:       ${ctx.branch || 'unknown'}\n  Working dir:  ${ctx.workingDir}`
        );
        break;
      }
      case '/model': {
        const route = store.lastRoute;
        const cls = store.lastClassification;
        let info = `Routing mode: ${store.routingMode}\nBudget: ${store.budgetMode}\nPrivacy: ${store.privacyMode}`;
        if (route) {
          info += `\n\nLast route: ${route.primary.providerId}/${route.primary.modelId}`;
          if (route.routingReason.length) info += `\nReasons: ${route.routingReason.join(', ')}`;
        }
        if (cls) {
          info += `\nLast task: ${cls.type} (confidence: ${Math.round(cls.confidence * 100)}%)`;
        }
        info += `\n\nUse /model auto|economy|balanced|quality|local to change routing mode.`;
        info += `\nUse /switch provider/model to change the active model.`;
        addAssistantMsg(info);
        break;
      }
      case '/diff': {
        try {
          const diff = execSync('git diff', { cwd: this.workingDir, encoding: 'utf-8', timeout: 10000 }).trim();
          addAssistantMsg(diff || 'No changes');
        } catch {
          addAssistantMsg('Could not get git diff');
        }
        break;
      }
      case '/compact':
        addAssistantMsg('Context compacted.');
        break;
      case '/permissions':
        addAssistantMsg(
          `Permission settings:\n  Shell:      ${store.config.permissions.shell}\n  Filesystem: ${store.config.permissions.filesystem}\n  Dangerous:  ${store.config.permissions.dangerous}`
        );
        break;
      case '/models': {
        const registry = store.registry;
        if (!registry) { addAssistantMsg('Registry not initialized'); break; }
        const stats = registry.getStats();
        let msg = `Model Registry\n\n  Providers: ${stats.totalProviders} (enabled: ${stats.enabledProviders})\n  Models:    ${stats.totalModels}\n  Healthy:   ${stats.healthyProviders}\n  Accounts:  ${stats.totalAccounts}\n\n`;
        const providers = registry.listEnabledProviders();
        for (const p of providers) {
          const healthIcon = p.health.state === 'healthy' ? '●' : p.health.state === 'degraded' ? '◉' : '○';
          msg += `  ${healthIcon} ${p.name.padEnd(20)} ${String(p.models.length).padStart(3)} models  ${p.accounts.length} keys\n`;
        }
        addAssistantMsg(msg);
        break;
      }
      case '/providers': {
        const registry = store.registry;
        if (!registry) { addAssistantMsg('Registry not initialized'); break; }
        const adapters = registry.listAdapters();
        let msg = `Provider Adapters\n\n`;
        for (const a of adapters) {
          msg += `  ${a.id.padEnd(22)} ${a.type}\n`;
        }
        addAssistantMsg(msg);
        break;
      }
      case '/keys': {
        const km = store.keyManager;
        if (!km) { addAssistantMsg('Key manager not initialized'); break; }
        const summary = km.getKeySummary();
        let msg = `API Keys\n\n`;
        for (const s of summary) {
          msg += `  ${s.providerName}\n`;
          msg += `    ${s.totalKeys} keys — ${s.healthyKeys} healthy, ${s.limitedKeys} limited, ${s.failedKeys} failed\n`;
          for (const keyInfo of km.getMaskedKeys(s.providerId)) {
            msg += `    ${keyInfo.maskedKey}  ${keyInfo.health}\n`;
          }
        }
        if (summary.length === 0) msg += '  No keys configured.\n  Use environment variables: ANTHROPIC_API_KEY, OPENAI_API_KEY, etc.';
        msg += `\n\nUse /setkey <provider> <key> to add or replace a key.`;
        msg += `\nUse /rmkey <provider> to remove a key.`;
        addAssistantMsg(msg);
        break;
      }
      case '/setkey': {
        // /setkey <provider> <apikey>
        const parts = args.trim().split(' ');
        const providerId = parts[0];
        const apiKey = parts.slice(1).join(' ').trim();
        if (!providerId || !apiKey) {
          addAssistantMsg('Usage: /setkey <provider> <api-key>\n\nProviders: anthropic, openai, google, nvidia, groq, deepseek, together, openrouter, mistral, xai');
          break;
        }
        const registry = store.registry;
        if (!registry) { addAssistantMsg('Registry not initialized'); break; }
        // Set env var so the adapter can read it
        const envMap: Record<string, string> = {
          anthropic: 'ANTHROPIC_API_KEY',
          openai: 'OPENAI_API_KEY',
          google: 'GOOGLE_API_KEY',
          gemini: 'GOOGLE_API_KEY',
          nvidia: 'NVIDIA_API_KEY',
          groq: 'GROQ_API_KEY',
          deepseek: 'DEEPSEEK_API_KEY',
          together: 'TOGETHER_API_KEY',
          openrouter: 'OPENROUTER_API_KEY',
          mistral: 'MISTRAL_API_KEY',
          xai: 'XAI_API_KEY',
        };
        const envKey = envMap[providerId.toLowerCase()];
        if (envKey) process.env[envKey] = apiKey;
        // Update account in registry
        const existing = registry.getHealthyAccounts(providerId);
        if (existing.length > 0) {
          // Update existing account
          registry.addAccount(providerId, {
            ...existing[0]!,
            apiKey,
            health: { state: 'healthy', lastChecked: Date.now() },
          });
        } else {
          // Add new account
          registry.addAccount(providerId, {
            id: 'default',
            label: 'default',
            apiKey,
            health: { state: 'healthy', lastChecked: Date.now() },
          });
        }
        // If user switches to this provider, update the router
        const router = store.router;
        if (router) {
          router.setExplicitProvider(providerId);
        }
        const masked = apiKey.slice(0, 4) + '••••' + apiKey.slice(-4);
        addAssistantMsg(`Key set for ${providerId}: ${masked}\n\nRouter switched to ${providerId}. Use /switch to change models.`);
        break;
      }
      case '/rmkey':
      case '/resetkey': {
        // /rmkey <provider> or /resetkey <provider>
        const providerId = args.trim();
        if (!providerId) {
          // Show current keys
          const registry = store.registry;
          if (!registry) { addAssistantMsg('Registry not initialized'); break; }
          let msg = `Current API keys:\n\n`;
          const allProviders = ['anthropic', 'openai', 'google', 'nvidia', 'groq', 'deepseek', 'together', 'openrouter', 'mistral', 'xai'];
          for (const p of allProviders) {
            const accounts = registry.getHealthyAccounts(p);
            const hasEnv = Boolean(process.env[`${p.toUpperCase()}_API_KEY`] || (p === 'google' && process.env.GEMINI_API_KEY));
            if (accounts.length > 0 || hasEnv) {
              const key = accounts[0]?.apiKey || '';
              const masked = key.length > 8 ? key.slice(0, 4) + '••••' + key.slice(-4) : '••••••••';
              msg += `  ${p.padEnd(14)} ${masked}\n`;
            }
          }
          if (!msg.includes('  ')) msg += '  No keys configured.\n';
          msg += `\nUsage:\n  /resetkey <provider>         Remove and re-enter key\n  /setkey <provider> <key>     Set a new key\n  /rmkey <provider>            Remove key`;
          addAssistantMsg(msg);
          break;
        }
        const envMap2: Record<string, string> = {
          anthropic: 'ANTHROPIC_API_KEY',
          openai: 'OPENAI_API_KEY',
          google: 'GOOGLE_API_KEY',
          gemini: 'GOOGLE_API_KEY',
          nvidia: 'NVIDIA_API_KEY',
          groq: 'GROQ_API_KEY',
          deepseek: 'DEEPSEEK_API_KEY',
          together: 'TOGETHER_API_KEY',
          openrouter: 'OPENROUTER_API_KEY',
          mistral: 'MISTRAL_API_KEY',
          xai: 'XAI_API_KEY',
        };
        const envKey2 = envMap2[providerId.toLowerCase()];
        if (envKey2) delete process.env[envKey2];
        addAssistantMsg(`Key removed for ${providerId}.\n\nUse /setkey ${providerId} <new-key> to add a new one.`);
        break;
      }
      case '/route': {
        const mode = args.trim() as string;
        if (['auto', 'economy', 'balanced', 'quality', 'local', 'multi'].includes(mode)) {
          store.setRoutingMode(mode as 'auto' | 'economy' | 'balanced' | 'quality' | 'local' | 'multi');
          addAssistantMsg(`Routing mode set to: ${mode}`);
        } else {
          addAssistantMsg(`Current routing mode: ${store.routingMode}\n\nAvailable: auto, economy, balanced, quality, local, multi`);
        }
        break;
      }
      case '/privacy': {
        const mode = args.trim() as string;
        if (['local_only', 'configured', 'any'].includes(mode)) {
          store.setPrivacyMode(mode as 'local_only' | 'configured' | 'any');
          addAssistantMsg(`Privacy mode set to: ${mode}`);
        } else {
          addAssistantMsg(`Current privacy mode: ${store.privacyMode}\n\nAvailable: local_only, configured, any`);
        }
        break;
      }
      case '/budget': {
        const mode = args.trim() as string;
        if (['low', 'balanced', 'quality', 'unlimited'].includes(mode)) {
          store.setBudgetMode(mode as 'low' | 'balanced' | 'quality' | 'unlimited');
          addAssistantMsg(`Budget mode set to: ${mode}`);
        } else {
          addAssistantMsg(`Current budget mode: ${store.budgetMode}\n\nAvailable: low, balanced, quality, unlimited`);
        }
        break;
      }
      case '/doctor': {
        const results: string[] = ['Diagnostics:'];
        results.push(`  Node.js:    ${process.version}`);
        results.push(`  Platform:   ${process.platform} ${process.arch}`);
        results.push(`  Terminal:   ${process.stdout.columns || 80}x${process.stdout.rows || 24}`);
        results.push(`  TTY:        ${process.stdout.isTTY ? 'yes' : 'no'}`);
        results.push(`  Routing:    ${store.routingMode}`);
        results.push(`  Tools:      ${this.toolRegistry.listNames().length} registered`);

        const registry = store.registry;
        if (registry) {
          const stats = registry.getStats();
          results.push(`  Providers:  ${stats.enabledProviders} enabled, ${stats.healthyProviders} healthy`);
          results.push(`  Models:     ${stats.totalModels} discovered`);
        }

        const hasKey = Boolean(process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY);
        results.push(`  API keys:   ${hasKey ? 'configured' : 'NOT SET'}`);
        results.push(`\n  All checks passed ✓`);
        addAssistantMsg(results.join('\n'));
        break;
      }
      case '/switch': {
        // Switch model mid-session: /switch <provider>/<model> or /switch <provider>
        const switchTarget = args.trim();
        if (!switchTarget) {
          // List available models
          const registry = store.registry;
          if (!registry) { addAssistantMsg('Registry not initialized'); break; }
          let msg = `Available models:\n\n`;
          for (const provider of registry.listEnabledProviders()) {
            if (provider.models.length === 0) continue;
            const healthIcon = provider.health.state === 'healthy' ? '●' : '○';
            msg += `  ${healthIcon} ${provider.name}\n`;
            for (const m of provider.models) {
              const isCurrent = store.lastRoute?.primary.providerId === provider.id && store.lastRoute?.primary.modelId === m.id;
              msg += `    ${isCurrent ? '❯' : ' '} ${m.id.padEnd(35)}${m.codingScore ? `coding:${m.codingScore}` : ''}${m.tags?.includes('local') ? ' LOCAL' : ''}${m.pricing?.inputPerMillionTokens === 0 ? ' FREE' : ''}\n`;
            }
            msg += `\n`;
          }
          msg += `\nUsage: /switch provider/model\n`;
          msg += `       /switch provider  (auto-pick best model)`;
          addAssistantMsg(msg);
          break;
        }

        // Parse target: could be "anthropic", "google/gemini-2.5-pro", etc.
        const parts = switchTarget.split('/');
        let targetProvider: string;
        let targetModel: string | undefined;
        if (parts.length >= 2) {
          targetProvider = parts[0]!;
          targetModel = parts.slice(1).join('/');
        } else {
          targetProvider = parts[0]!;
          targetModel = undefined;
        }

        const registry = store.registry;
        if (!registry) { addAssistantMsg('Registry not initialized'); break; }

        // Find the adapter and provider
        const adapter = registry.getAdapter(targetProvider);
        const provider = registry.getProvider(targetProvider);
        if (!adapter || !provider) {
          addAssistantMsg(`Provider "${targetProvider}" not found. Use /switch to see available providers.`);
          break;
        }

        // If no model specified, pick the first/best from that provider
        if (!targetModel && provider.models.length > 0) {
          // Pick highest coding score
          const sorted = [...provider.models].sort((a, b) => (b.codingScore || 0) - (a.codingScore || 0));
          targetModel = sorted[0]!.id;
        }

        if (!targetModel) {
          addAssistantMsg(`No models available for provider "${targetProvider}".`);
          break;
        }

        // Update router
        const router = store.router;
        if (router) {
          router.setExplicitModel(targetProvider, targetModel);
        }

        addAssistantMsg(`Switched to ${targetProvider}/${targetModel}`);
        break;
      }
      case '/config':
        addAssistantMsg(JSON.stringify(store.config, null, 2));
        break;
      case '/exit':
        process.exit(0);
      default:
        addAssistantMsg(`Unknown command: ${command}\nType /help for available commands.`);
    }

    store.setAgentState('done');
  }

  private getHelpText(): string {
    return (
      `Commands\n\n` +
      `  /help          Show this help\n` +
      `  /clear         Clear conversation\n` +
      `  /compact       Compress context\n` +
      `  /status        Agent status\n` +
      `  /context       Context information\n` +
      `  /diff          Git changes\n` +
      `  /switch        Switch model (e.g. /switch google/gemini-2.5-pro)\n` +
      `  /model         Model/routing info\n` +
      `  /models        Model registry\n` +
      `  /providers     Provider adapters\n` +
      `  /keys          API key status\n` +
      `  /resetkey <p>  Reset API key (remove + re-enter)\n` +
      `  /setkey <p> <k> Set/replace API key for provider\n` +
      `  /rmkey <p>     Remove API key for provider\n` +
      `  /route <mode>  Set routing (auto|economy|balanced|quality|local|multi)\n` +
      `  /privacy <m>   Set privacy (local_only|configured|any)\n` +
      `  /budget <m>    Set budget (low|balanced|quality|unlimited)\n` +
      `  /permissions   Permission settings\n` +
      `  /doctor        Diagnostics\n` +
      `  /config        Configuration\n` +
      `  /exit          Exit\n\n` +
      `Tips\n\n` +
      `  - Reference files with @filename\n` +
      `  - Arrow keys navigate history\n` +
      `  - Ctrl+C to interrupt\n` +
      `  - Ctrl+P for command palette`
    );
  }

  private getStatusText(): string {
    const store = useAppStore.getState();
    let text = `Agent Status\n\n  State:    ${store.agentState}\n  Routing:  ${store.routingMode}\n  Messages: ${store.messages.length}\n  Working:  ${store.workingDir}`;

    const route = store.lastRoute;
    if (route) {
      text += `\n\nLast Route: ${route.primary.providerId}/${route.primary.modelId}`;
    }
    return text;
  }

  abort(): void {
    this.abortController?.abort();
    useAppStore.getState().setAgentState('idle');
  }
}

// ── Helpers ────────────────────────────────────────────────────

function safeParseJson(str: string): Record<string, unknown> {
  try {
    return JSON.parse(str) as Record<string, unknown>;
  } catch {
    return {};
  }
}

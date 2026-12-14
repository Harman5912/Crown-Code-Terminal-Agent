/**
 * Crown Code — Main Application Component
 *
 * The root component that orchestrates the terminal UI layout,
 * agent loop, and user interaction.
 */

import { useCallback, useEffect, useState, useRef } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import { theme } from '../ui/theme/index.js';
const T = theme;
import { Header } from '../ui/components/Header.tsx';
import { StatusBar } from '../ui/components/StatusBar.tsx';
import { Conversation } from '../ui/components/MessageView.tsx';
import { EmptyState } from '../ui/components/EmptyState.tsx';
import { PromptInput } from '../ui/input/PromptInput.tsx';
import { PermissionDialog } from '../ui/components/PermissionDialog.tsx';
import { CommandPalette } from '../ui/panels/CommandPalette.tsx';
import { StartupFlow, type StartupResult } from '../ui/components/StartupFlow.tsx';
import { Agent } from '../agent/Agent.ts';
import { useAppStore } from './state/index.js';
import { createDefaultRegistry as createToolRegistry } from '../tools/registry/index.ts';
import { createDefaultRegistry as createProviderRegistry } from '../providers/registry/ProviderRegistry.ts';
import type { ProviderRegistry } from '../providers/registry/ProviderRegistry.ts';
import type { ModelProviderAdapter } from '../providers/registry/types.js';
import { CrownRouter } from '../providers/router/index.ts';
import { KeyManager } from '../providers/keys/KeyManager.ts';
import { AnthropicProvider } from '../providers/anthropic/index.ts';
import { OpenAIProvider } from '../providers/openai/index.ts';
import { GoogleProvider } from '../providers/google/index.ts';
import { NvidiaProvider } from '../providers/nvidia/index.ts';
import { OpenAICompatibleProvider } from '../providers/openai-compatible/index.ts';
import { OllamaProvider } from '../providers/ollama/index.ts';
import { loadConfig } from '../config/index.ts';
import { basename, resolve } from 'node:path';
import { existsSync } from 'node:fs';

export function App({ initialPrompt }: { initialPrompt?: string }) {
  const { exit } = useApp();
  const store = useAppStore();
  const [phase, setPhase] = useState<'startup' | 'init' | 'ready'>('startup');
  const agentRef = useRef<Agent | null>(null);
  const hasSubmittedInitial = useRef(false);

  // ── Handle startup flow completion ──
  const handleStartupComplete = useCallback(async (result: StartupResult) => {
    setPhase('init');

    const config = loadConfig();
    store.updateConfig(config);

    const workingDir = process.cwd();
    store.setWorkingDir(workingDir);

    // Detect git repository
    const gitDir = resolve(workingDir, '.git');
    if (existsSync(gitDir)) {
      try {
        const { execSync } = await import('node:child_process');
        const branch = execSync('git rev-parse --abbrev-ref HEAD', {
          cwd: workingDir, encoding: 'utf-8', timeout: 5000,
        }).trim();
        store.updateContext({ repository: basename(workingDir), branch, workingDir });
        store.setGitStatus({
          branch, isDirty: false, staged: [], modified: [], untracked: [], ahead: 0, behind: 0,
        });
      } catch {
        store.updateContext({ repository: basename(workingDir), branch: '', workingDir });
      }
    } else {
      store.updateContext({ repository: basename(workingDir), branch: '', workingDir });
    }

    // Count files
    try {
      const { execSync } = await import('node:child_process');
      const count = execSync(
        `find . -type f -not -path '*/node_modules/*' -not -path '*/.git/*' -not -path '*/dist/*' | wc -l`,
        { cwd: workingDir, encoding: 'utf-8', timeout: 10000 }
      ).trim();
      store.updateContext({ files: parseInt(count) || 0 });
    } catch { /* ignore */ }

    // ── Configure provider based on startup result ──
    const providerRegistry = createProviderRegistry();
    const userChosenProvider = result.provider; // Track the user's explicit choice

    if (result.mode === 'cloud' && result.apiKey && result.provider) {
      await configureCloudProvider(providerRegistry, result.provider, result.apiKey);
    } else if (result.mode === 'local' && result.provider === 'ollama') {
      await configureOllama(providerRegistry, result.baseUrl);
    } else if (result.mode === 'auto') {
      if (result.apiKey && result.provider) {
        await configureCloudProvider(providerRegistry, result.provider, result.apiKey);
      } else if (result.provider === 'ollama') {
        await configureOllama(providerRegistry, result.baseUrl);
      }
    }

    // Register env-var providers ONLY as fallbacks (don't override user choice)
    await registerEnvProviders(providerRegistry, userChosenProvider);

    // Set up state
    store.setRegistry(providerRegistry);
    const keyManager = new KeyManager(providerRegistry);
    store.setKeyManager(keyManager);

    // Initialize Crown Router
    const router = new CrownRouter(providerRegistry, {
      mode: store.routingMode,
      privacy: store.privacyMode,
      budget: store.budgetMode,
    });

    // Constrain router to user's chosen provider
    if (userChosenProvider && result.model) {
      // User picked a specific model
      router.setExplicitModel(userChosenProvider, result.model);
    } else if (userChosenProvider) {
      // User picked a provider but not a specific model — lock to that provider
      router.setExplicitProvider(userChosenProvider);
    }

    store.setRouter(router);

    // Initialize tool registry
    const toolRegistry = await createToolRegistry();

    // Create agent
    agentRef.current = new Agent({
      registry: toolRegistry,
      workingDir,
    });

    setPhase('ready');
  }, []);

  // ── Keyboard shortcuts ──
  useInput((inputChar, key) => {
    if (key.ctrl && inputChar === 'c') {
      if (agentRef.current && store.agentState !== 'idle' && store.agentState !== 'error') {
        agentRef.current.abort();
      } else {
        exit();
      }
    }
    if (key.ctrl && inputChar === 'l') store.clearMessages();
    if (key.ctrl && inputChar === 'p') store.toggleCommandPalette();
  });

  // ── Handle submissions (with interrupt support) ──
  const handleSubmit = useCallback(async (input: string) => {
    if (!agentRef.current) return;

    // If agent is currently working, abort it first
    const currentState = useAppStore.getState().agentState;
    const isWorking = currentState !== 'idle' && currentState !== 'error' && currentState !== 'done';

    if (isWorking) {
      agentRef.current.abort();
      // Small delay to let the abort propagate
      await new Promise((r) => setTimeout(r, 50));
    }

    // Slash commands that don't need agent processing
    if (input.startsWith('/')) {
      if (input === '/clear') {
        useAppStore.getState().clearMessages();
        return;
      }
    }

    await agentRef.current.processMessage(input);
  }, []);

  // Submit initial prompt if provided
  useEffect(() => {
    if (phase === 'ready' && initialPrompt && !hasSubmittedInitial.current) {
      hasSubmittedInitial.current = true;
      handleSubmit(initialPrompt);
    }
  }, [phase, initialPrompt, handleSubmit]);

  // ── Phase: Startup flow ──
  if (phase === 'startup') {
    return <StartupFlow onComplete={handleStartupComplete} />;
  }

  // ── Phase: Initializing ──
  if (phase === 'init') {
    return (
      <Box flexDirection="column" padding={1}>
        <Text color={T.accent.primary} bold>CROWN</Text>
        <Text color={T.text.primary} bold> CODE</Text>
        <Box paddingTop={1}>
          <Text color={T.text.muted}>Initializing workspace...</Text>
        </Box>
      </Box>
    );
  }

  // ── Phase: Ready ──
  const hasMessages = store.messages.length > 0;

  return (
    <Box flexDirection="column" height="100%">
      <Header />
      <Box paddingLeft={1} paddingRight={1}>
        <Text color={T.border.primary}>{'─'.repeat((process.stdout.columns || 80) - 2)}</Text>
      </Box>
      <Box flexDirection="column" flexGrow={1} overflow="hidden">
        {hasMessages ? <Conversation /> : <EmptyState />}
      </Box>
      <CommandPalette />
      <PermissionDialog />
      <Box paddingLeft={1} paddingRight={1}>
        <Text color={T.border.primary}>{'─'.repeat((process.stdout.columns || 80) - 2)}</Text>
      </Box>
      <PromptInput
        onSubmit={handleSubmit}
        disabled={store.agentState === 'streaming' || store.agentState === 'executing_tool'}
      />
      <Box paddingLeft={1} paddingRight={1}>
        <Text color={T.border.primary}>{'─'.repeat((process.stdout.columns || 80) - 2)}</Text>
      </Box>
      <StatusBar />
    </Box>
  );
}

// ── Provider Configuration Helpers ───────────────────────────

/**
 * Configure a cloud provider: register adapter, add account, AND discover models.
 * This is the critical missing step — without discoverModels(), the provider
 * has 0 models and the router skips it entirely.
 */
async function configureCloudProvider(
  registry: ProviderRegistry,
  providerId: string,
  apiKey: string,
): Promise<void> {
  const adapterFactory: Record<string, () => ModelProviderAdapter> = {
    anthropic: () => new AnthropicProvider(),
    openai: () => new OpenAIProvider(),
    google: () => new GoogleProvider({ apiKey }),
    nvidia: () => new NvidiaProvider(),
    groq: () => new OpenAICompatibleProvider({ id: 'groq', name: 'Groq', baseUrl: 'https://api.groq.com/openai' }),
    deepseek: () => new OpenAICompatibleProvider({ id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com' }),
    together: () => new OpenAICompatibleProvider({ id: 'together', name: 'Together AI', baseUrl: 'https://api.together.xyz/v1' }),
    openrouter: () => new OpenAICompatibleProvider({ id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1' }),
    mistral: () => new OpenAICompatibleProvider({ id: 'mistral', name: 'Mistral', baseUrl: 'https://api.mistral.ai/v1' }),
    xai: () => new OpenAICompatibleProvider({ id: 'xai', name: 'xAI', baseUrl: 'https://api.x.ai/v1' }),
    custom: () => new OpenAICompatibleProvider({ id: 'custom', name: 'Custom', baseUrl: 'http://localhost:11434/v1' }),
  };

  // For Anthropic/OpenAI, set env var so the adapter can read the key
  if (providerId === 'anthropic') process.env.ANTHROPIC_API_KEY = apiKey;
  if (providerId === 'openai') process.env.OPENAI_API_KEY = apiKey;

  const factory = adapterFactory[providerId];
  if (!factory) return;

  const adapter = factory();
  registry.registerAdapter(adapter);
  registry.addAccount(providerId, {
    id: 'default',
    label: 'default',
    apiKey,
    health: { state: 'healthy', lastChecked: Date.now() },
  });

  // CRITICAL: Discover models so the router knows what's available
  try {
    const models = await adapter.discoverModels();
    registry.addModels(providerId, models);
    registry.updateProviderHealth(providerId, { state: 'healthy', lastChecked: Date.now() });
  } catch {
    // Model discovery failed — provider will have 0 models
  }
}

/**
 * Configure Ollama: register adapter, discover local models
 */
async function configureOllama(
  registry: ProviderRegistry,
  baseUrl?: string,
): Promise<void> {
  const ollama = new OllamaProvider({ baseUrl });
  registry.registerAdapter(ollama as unknown as ModelProviderAdapter);
  try {
    const models = await ollama.discoverModels();
    registry.addModels('ollama', models);
    registry.updateProviderHealth('ollama', { state: 'healthy', lastChecked: Date.now() });
  } catch { /* Ollama not running */ }
}

/**
 * Register env-var providers as fallbacks.
 * Skips providers the user already chose (to avoid duplicate/conflicting accounts).
 */
async function registerEnvProviders(
  registry: ProviderRegistry,
  userChosenProvider?: string,
): Promise<void> {
  const envProviders: Array<{
    id: string;
    envKey: string;
    factory: () => ModelProviderAdapter;
  }> = [
    { id: 'anthropic', envKey: 'ANTHROPIC_API_KEY', factory: () => new AnthropicProvider() },
    { id: 'openai', envKey: 'OPENAI_API_KEY', factory: () => new OpenAIProvider() },
    { id: 'google', envKey: 'GOOGLE_API_KEY', factory: () => new GoogleProvider() },
    { id: 'nvidia', envKey: 'NVIDIA_API_KEY', factory: () => new NvidiaProvider() },
    { id: 'groq', envKey: 'GROQ_API_KEY', factory: () => new OpenAICompatibleProvider({ id: 'groq', name: 'Groq', baseUrl: 'https://api.groq.com/openai' }) },
    { id: 'deepseek', envKey: 'DEEPSEEK_API_KEY', factory: () => new OpenAICompatibleProvider({ id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com' }) },
    { id: 'together', envKey: 'TOGETHER_API_KEY', factory: () => new OpenAICompatibleProvider({ id: 'together', name: 'Together AI', baseUrl: 'https://api.together.xyz/v1' }) },
    { id: 'openrouter', envKey: 'OPENROUTER_API_KEY', factory: () => new OpenAICompatibleProvider({ id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1' }) },
    { id: 'mistral', envKey: 'MISTRAL_API_KEY', factory: () => new OpenAICompatibleProvider({ id: 'mistral', name: 'Mistral', baseUrl: 'https://api.mistral.ai/v1' }) },
    { id: 'xai', envKey: 'XAI_API_KEY', factory: () => new OpenAICompatibleProvider({ id: 'xai', name: 'xAI', baseUrl: 'https://api.x.ai/v1' }) },
    { id: 'sambanova', envKey: 'SAMBANOVA_API_KEY', factory: () => new OpenAICompatibleProvider({ id: 'sambanova', name: 'SambaNova', baseUrl: 'https://api.sambanova.ai/v1' }) },
    { id: 'cerebras', envKey: 'CEREBRAS_API_KEY', factory: () => new OpenAICompatibleProvider({ id: 'cerebras', name: 'Cerebras', baseUrl: 'https://api.cerebras.ai/v1' }) },
    { id: 'deepinfra', envKey: 'DEEPINFRA_API_KEY', factory: () => new OpenAICompatibleProvider({ id: 'deepinfra', name: 'DeepInfra', baseUrl: 'https://api.deepinfra.com/v1/openai' }) },
  ];

  for (const p of envProviders) {
    // Skip if user already chose this provider (already configured above)
    if (p.id === userChosenProvider) continue;
    // Skip if already registered
    if (registry.getAdapter(p.id)) continue;
    // Skip if env var not set
    if (!process.env[p.envKey]) continue;

    const adapter = p.factory();
    registry.registerAdapter(adapter);
    registry.addAccount(p.id, {
      id: 'default',
      label: 'default',
      apiKey: process.env[p.envKey]!,
      health: { state: 'healthy', lastChecked: Date.now() },
    });

    // Discover models for this provider too
    try {
      const models = await adapter.discoverModels();
      registry.addModels(p.id, models);
    } catch { /* skip */ }
  }

  // Register Ollama if available (not already registered)
  if (!registry.getAdapter('ollama')) {
    try {
      const ollama = new OllamaProvider();
      if (await ollama.isInstalled()) {
        registry.registerAdapter(ollama as unknown as ModelProviderAdapter);
        const models = await ollama.discoverModels();
        registry.addModels('ollama', models);
        registry.updateProviderHealth('ollama', { state: 'healthy', lastChecked: Date.now() });
      }
    } catch { /* Ollama not available */ }
  }
}

/**
 * StartupFlow — Interactive model selection on launch
 *
 * Guides the user through choosing how to connect:
 *   1. Cloud → Choose provider → Enter API key → Choose model
 *   2. Local → Auto-detect Ollama → Choose model
 *   3. Auto-detect → Scan system → Pick best available
 */

import { useState, useEffect, useCallback } from 'react';
import { Box, Text, useInput } from 'ink';
import { theme } from '../theme/index.js';

const T = theme;

// ── Types ────────────────────────────────────────────────────

export interface StartupResult {
  mode: 'cloud' | 'local' | 'auto';
  provider?: string;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
}

interface OllamaModel {
  name: string;
  size?: number;
  family?: string;
  parameterSize?: string;
}

interface CloudModel {
  id: string;
  displayName: string;
  codingScore?: number;
  tags?: string[];
  contextWindow?: number;
}

// ── Known models per provider (shown before discovery) ──────

const KNOWN_CLOUD_MODELS: Record<string, CloudModel[]> = {
  anthropic: [
    { id: 'claude-sonnet-4-20250514', displayName: 'Claude Sonnet 4', codingScore: 92 },
    { id: 'claude-3-5-sonnet-20241022', displayName: 'Claude 3.5 Sonnet', codingScore: 90 },
    { id: 'claude-3-5-haiku-20241022', displayName: 'Claude 3.5 Haiku', codingScore: 75, tags: ['fast', 'cheap'] },
  ],
  openai: [
    { id: 'gpt-4o', displayName: 'GPT-4o', codingScore: 88 },
    { id: 'gpt-4o-mini', displayName: 'GPT-4o Mini', codingScore: 72, tags: ['fast', 'cheap'] },
    { id: 'o1', displayName: 'o1', codingScore: 94, tags: ['reasoning'] },
    { id: 'o3-mini', displayName: 'o3-mini', codingScore: 88, tags: ['reasoning', 'cheap'] },
  ],
  google: [
    { id: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', codingScore: 85, tags: ['fast', 'cheap'] },
    { id: 'gemini-2.5-pro', displayName: 'Gemini 2.5 Pro', codingScore: 90 },
    { id: 'gemini-2.0-flash', displayName: 'Gemini 2.0 Flash', codingScore: 82, tags: ['fast', 'cheap'] },
  ],
  nvidia: [
    { id: 'nvidia/llama-3.1-nemotron-70b-instruct', displayName: 'Nemotron 70B', codingScore: 82 },
    { id: 'nvidia/llama-3.3-70b-instruct', displayName: 'Llama 3.3 70B', codingScore: 80 },
    { id: 'nvidia/llama-3.1-8b-instruct', displayName: 'Llama 3.1 8B', codingScore: 65, tags: ['fast', 'cheap'] },
    { id: 'nvidia/deepseek-r1', displayName: 'DeepSeek R1', codingScore: 88, tags: ['reasoning'] },
  ],
  groq: [
    { id: 'llama-3.3-70b-versatile', displayName: 'Llama 3.3 70B', codingScore: 78, tags: ['fast'] },
    { id: 'llama-3.1-8b-instant', displayName: 'Llama 3.1 8B', codingScore: 60, tags: ['fast', 'cheap'] },
    { id: 'mixtral-8x7b-32768', displayName: 'Mixtral 8x7B', codingScore: 72, tags: ['fast'] },
  ],
  deepseek: [
    { id: 'deepseek-chat', displayName: 'DeepSeek Chat', codingScore: 80 },
    { id: 'deepseek-coder', displayName: 'DeepSeek Coder', codingScore: 85 },
  ],
  mistral: [
    { id: 'mistral-large-latest', displayName: 'Mistral Large', codingScore: 82 },
    { id: 'mistral-small-latest', displayName: 'Mistral Small', codingScore: 70, tags: ['fast', 'cheap'] },
  ],
};

// ── Steps ────────────────────────────────────────────────────

type Step =
  | 'welcome'
  | 'choose_mode'
  | 'choose_provider'
  | 'enter_api_key'
  | 'choose_cloud_model'
  | 'scanning_local'
  | 'choose_local_model'
  | 'auto_result'
  | 'ready';

// ── Component ────────────────────────────────────────────────

interface StartupFlowProps {
  onComplete: (result: StartupResult) => void;
}

export function StartupFlow({ onComplete }: StartupFlowProps) {
  const [step, setStep] = useState<Step>('welcome');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [selectedProvider, setSelectedProvider] = useState('');
  const [cloudModels, setCloudModels] = useState<CloudModel[]>([]);
  const [ollamaModels, setOllamaModels] = useState<OllamaModel[]>([]);
  const [statusMsg, setStatusMsg] = useState('');
  const [statusIcon, setStatusIcon] = useState('●');

  // ── Welcome auto-advance ──
  useEffect(() => {
    if (step === 'welcome') {
      const timer = setTimeout(() => setStep('choose_mode'), 1500);
      return () => clearTimeout(timer);
    }
  }, [step]);

  // ── Show cloud models after API key entry ──
  const showCloudModels = useCallback((providerId: string) => {
    const models = KNOWN_CLOUD_MODELS[providerId] || [];
    if (models.length === 0) {
      // No known models — skip model selection, use provider default
      return false;
    }
    setCloudModels(models);
    setSelectedIndex(0);
    setStep('choose_cloud_model');
    return true;
  }, []);

  // ── Scan and auto-launch Ollama ──
  const scanAndLaunchOllama = useCallback(async () => {
    setStep('scanning_local');
    setStatusMsg('Checking for Ollama...');
    setStatusIcon('●');

    let ollamaRunning = false;
    try {
      const response = await fetch('http://localhost:11434/api/version', {
        signal: AbortSignal.timeout(3000),
      });
      ollamaRunning = response.ok;
    } catch { /* not running */ }

    if (!ollamaRunning) {
      setStatusMsg('Ollama not running. Attempting to start...');
      setStatusIcon('○');

      try {
        const { exec } = await import('node:child_process');
        await new Promise<void>((resolve, reject) => {
          const child = exec('ollama serve', { timeout: 5000 }, (error) => {
            if (error && !error.killed) reject(error);
          });
          setTimeout(() => { child.kill(); resolve(); }, 3000);
        });

        try {
          const response = await fetch('http://localhost:11434/api/version', {
            signal: AbortSignal.timeout(3000),
          });
          ollamaRunning = response.ok;
        } catch { /* still not running */ }
      } catch { /* ollama serve failed */ }

      if (!ollamaRunning) {
        setStatusMsg('Could not start Ollama. Install: https://ollama.com');
        setStatusIcon('✕');
        setTimeout(() => setStep('choose_mode'), 2500);
        return;
      }
    }

    setStatusMsg('Ollama running! Scanning models...');
    setStatusIcon('✓');

    try {
      const response = await fetch('http://localhost:11434/api/tags', {
        signal: AbortSignal.timeout(5000),
      });

      if (!response.ok) {
        setStatusMsg('Could not list models');
        setStatusIcon('✕');
        setTimeout(() => setStep('choose_mode'), 2000);
        return;
      }

      const data = await response.json() as {
        models?: Array<{
          name: string;
          size?: number;
          details?: { family?: string; parameter_size?: string };
        }>;
      };

      const models: OllamaModel[] = (data.models || []).map((m) => ({
        name: m.name,
        size: m.size,
        family: m.details?.family,
        parameterSize: m.details?.parameter_size,
      }));

      setOllamaModels(models);

      if (models.length === 0) {
        setStatusMsg('No models installed. Pull one with: ollama pull <model>');
        setStatusIcon('○');
        setTimeout(() => setStep('choose_mode'), 2500);
        return;
      }

      setStatusMsg(`Found ${models.length} model${models.length > 1 ? 's' : ''} — ready to use!`);
      setStatusIcon('✓');
      setTimeout(() => setStep('choose_local_model'), 600);
    } catch {
      setStatusMsg('Could not list models');
      setStatusIcon('✕');
      setTimeout(() => setStep('choose_mode'), 2000);
    }
  }, []);

  // ── Auto-detect ──
  const runAutoDetect = useCallback(async () => {
    setStep('scanning_local');
    setStatusMsg('Auto-detecting best available model...');

    const envKey = findAvailableEnvKey();
    if (envKey) {
      const provider = envKeyToProvider(envKey);
      setStatusMsg(`Found ${provider} API key`);
      setStatusIcon('✓');

      // Show model selection for auto-detected provider
      const models = KNOWN_CLOUD_MODELS[provider] || [];
      if (models.length > 0) {
        setSelectedProvider(provider);
        setCloudModels(models);
        setSelectedIndex(0);
        setTimeout(() => setStep('choose_cloud_model'), 500);
      } else {
        setTimeout(() => {
          onComplete({ mode: 'auto', provider, apiKey: process.env[envKey] });
        }, 800);
      }
      return;
    }

    await scanAndLaunchOllama();
  }, [onComplete, scanAndLaunchOllama]);

  // ── Keyboard handling ──
  useInput((inputChar, key) => {
    if (step === 'welcome') return;

    if (step === 'choose_mode') {
      const options = ['Cloud (API key)', 'Local (Ollama)', 'Auto-detect'];
      if (key.upArrow) {
        setSelectedIndex((i) => Math.max(0, i - 1));
      } else if (key.downArrow) {
        setSelectedIndex((i) => Math.min(options.length - 1, i + 1));
      } else if (key.return) {
        setSelectedIndex(0);
        if (selectedIndex === 0) setStep('choose_provider');
        else if (selectedIndex === 1) scanAndLaunchOllama();
        else if (selectedIndex === 2) runAutoDetect();
      }
      return;
    }

    if (step === 'choose_provider') {
      if (key.upArrow) {
        setSelectedIndex((i) => Math.max(0, i - 1));
      } else if (key.downArrow) {
        setSelectedIndex((i) => Math.min(CLOUD_PROVIDERS.length - 1, i + 1));
      } else if (key.return) {
        setSelectedProvider(CLOUD_PROVIDERS[selectedIndex]!.id);
        setStep('enter_api_key');
        setApiKeyInput('');
      } else if (key.escape) {
        setStep('choose_mode');
        setSelectedIndex(0);
      }
      return;
    }

    if (step === 'enter_api_key') {
      if (key.return && apiKeyInput.trim()) {
        // After API key, show model selection
        const hasModels = showCloudModels(selectedProvider);
        if (!hasModels) {
          onComplete({ mode: 'cloud', provider: selectedProvider, apiKey: apiKeyInput.trim() });
        }
      } else if (key.escape) {
        setStep('choose_provider');
        setSelectedIndex(0);
      } else if (key.backspace) {
        setApiKeyInput((s) => s.slice(0, -1));
      } else if (inputChar && !key.ctrl && !key.meta) {
        setApiKeyInput((s) => s + inputChar);
      }
      return;
    }

    if (step === 'choose_cloud_model') {
      if (key.upArrow) {
        setSelectedIndex((i) => Math.max(0, i - 1));
      } else if (key.downArrow) {
        setSelectedIndex((i) => Math.min(cloudModels.length - 1, i + 1));
      } else if (key.return) {
        const model = cloudModels[selectedIndex];
        if (model) {
          onComplete({
            mode: 'cloud',
            provider: selectedProvider,
            model: model.id,
            apiKey: apiKeyInput.trim(),
          });
        }
      } else if (key.escape) {
        setStep('enter_api_key');
      }
      return;
    }

    if (step === 'choose_local_model') {
      if (key.upArrow) {
        setSelectedIndex((i) => Math.max(0, i - 1));
      } else if (key.downArrow) {
        setSelectedIndex((i) => Math.min(ollamaModels.length - 1, i + 1));
      } else if (key.return) {
        const model = ollamaModels[selectedIndex];
        if (model) {
          onComplete({
            mode: 'local',
            provider: 'ollama',
            model: model.name,
            baseUrl: 'http://localhost:11434',
          });
        }
      } else if (key.escape) {
        setStep('choose_mode');
        setSelectedIndex(0);
      }
      return;
    }
  });

  // ── Render ──

  if (step === 'welcome') {
    return <WelcomeScreen />;
  }

  if (step === 'scanning_local') {
    return (
      <Box flexDirection="column" paddingX={1} paddingTop={1}>
        <Text color={T.accent.primary} bold>CROWN</Text>
        <Text color={T.text.primary} bold> CODE</Text>
        <Box paddingTop={1} gap={1}>
          <Text color={statusIcon === '✓' ? T.status.success : statusIcon === '✕' ? T.status.error : T.text.muted}>
            {statusIcon}
          </Text>
          <Text color={T.text.muted}>{statusMsg}</Text>
        </Box>
      </Box>
    );
  }

  if (step === 'choose_mode') {
    const options = [
      { label: 'Cloud (API key)', desc: 'Anthropic, OpenAI, Google, NVIDIA, etc.' },
      { label: 'Local (Ollama)', desc: 'Auto-detect and launch local models' },
      { label: 'Auto-detect', desc: 'Scan system and pick the best available' },
    ];

    return (
      <Box flexDirection="column" paddingX={1} paddingTop={1}>
        <Text color={T.accent.primary} bold>CROWN</Text>
        <Text color={T.text.primary} bold> CODE</Text>
        <Box paddingTop={1}>
          <Text color={T.text.muted}>How would you like to connect?</Text>
        </Box>
        <Box paddingTop={1} flexDirection="column">
          {options.map((opt, i) => (
            <Box key={opt.label} gap={1}>
              <Text color={i === selectedIndex ? T.accent.primary : T.text.muted}>
                {i === selectedIndex ? '❯' : ' '}
              </Text>
              <Text color={i === selectedIndex ? T.text.primary : T.text.secondary} bold={i === selectedIndex}>
                {opt.label.padEnd(22)}
              </Text>
              <Text color={T.text.muted}>{opt.desc}</Text>
            </Box>
          ))}
        </Box>
        <Box paddingTop={1}>
          <Text color={T.text.muted}>↑↓ navigate  Enter select</Text>
        </Box>
      </Box>
    );
  }

  if (step === 'choose_provider') {
    return (
      <Box flexDirection="column" paddingX={1} paddingTop={1}>
        <Text color={T.accent.primary} bold>CROWN</Text>
        <Text color={T.text.primary} bold> CODE</Text>
        <Box paddingTop={1}>
          <Text color={T.text.muted}>Select a cloud provider:</Text>
        </Box>
        <Box paddingTop={1} flexDirection="column">
          {CLOUD_PROVIDERS.map((p, i) => (
            <Box key={p.id} gap={1}>
              <Text color={i === selectedIndex ? T.accent.primary : T.text.muted}>
                {i === selectedIndex ? '❯' : ' '}
              </Text>
              <Text color={i === selectedIndex ? T.text.primary : T.text.secondary} bold={i === selectedIndex}>
                {p.name.padEnd(18)}
              </Text>
              <Text color={T.text.muted}>{p.desc}</Text>
            </Box>
          ))}
        </Box>
        <Box paddingTop={1}>
          <Text color={T.text.muted}>↑↓ navigate  Enter select  Esc back</Text>
        </Box>
      </Box>
    );
  }

  if (step === 'enter_api_key') {
    const provider = CLOUD_PROVIDERS.find((p) => p.id === selectedProvider);
    const masked = apiKeyInput ? '•'.repeat(Math.min(apiKeyInput.length, 20)) : '';

    return (
      <Box flexDirection="column" paddingX={1} paddingTop={1}>
        <Text color={T.accent.primary} bold>CROWN</Text>
        <Text color={T.text.primary} bold> CODE</Text>
        <Box paddingTop={1}>
          <Text color={T.text.muted}>Enter your {provider?.name || ''} API key:</Text>
        </Box>
        <Box paddingTop={1} gap={1}>
          <Text color={T.accent.primary}>›</Text>
          <Text color={T.text.primary}>{masked}</Text>
          <Text color={T.accent.primary}>█</Text>
        </Box>
        <Box paddingTop={1}>
          <Text color={T.text.muted}>Enter to confirm  Esc back</Text>
        </Box>
        <Box>
          <Text color={T.text.muted}>Key is never stored or logged</Text>
        </Box>
      </Box>
    );
  }

  if (step === 'choose_cloud_model') {
    const provider = CLOUD_PROVIDERS.find((p) => p.id === selectedProvider);

    return (
      <Box flexDirection="column" paddingX={1} paddingTop={1}>
        <Text color={T.accent.primary} bold>CROWN</Text>
        <Text color={T.text.primary} bold> CODE</Text>
        <Box paddingTop={1}>
          <Text color={T.text.muted}>Select a {provider?.name || ''} model:</Text>
        </Box>
        <Box paddingTop={1} flexDirection="column">
          {cloudModels.map((m, i) => (
            <Box key={m.id} gap={1}>
              <Text color={i === selectedIndex ? T.accent.primary : T.text.muted}>
                {i === selectedIndex ? '❯' : ' '}
              </Text>
              <Text color={i === selectedIndex ? T.text.primary : T.text.secondary} bold={i === selectedIndex}>
                {m.displayName.padEnd(22)}
              </Text>
              {m.codingScore && (
                <Text color={T.text.muted}>coding:{m.codingScore}</Text>
              )}
              {m.tags?.includes('fast') && (
                <Text color={T.status.success}> fast</Text>
              )}
              {m.tags?.includes('cheap') && (
                <Text color={T.status.info}> cheap</Text>
              )}
              {m.tags?.includes('reasoning') && (
                <Text color={T.status.warning}> reasoning</Text>
              )}
            </Box>
          ))}
        </Box>
        <Box paddingTop={1}>
          <Text color={T.text.muted}>↑↓ navigate  Enter select  Esc back</Text>
        </Box>
      </Box>
    );
  }

  if (step === 'choose_local_model') {
    return (
      <Box flexDirection="column" paddingX={1} paddingTop={1}>
        <Text color={T.accent.primary} bold>CROWN</Text>
        <Text color={T.text.primary} bold> CODE</Text>
        <Box paddingTop={1}>
          <Text color={T.text.muted}>Select a local model ({ollamaModels.length} found):</Text>
        </Box>
        <Box paddingTop={1} flexDirection="column">
          {ollamaModels.slice(0, 15).map((model, i) => (
            <Box key={model.name} gap={1}>
              <Text color={i === selectedIndex ? T.accent.primary : T.text.muted}>
                {i === selectedIndex ? '❯' : ' '}
              </Text>
              <Text color={i === selectedIndex ? T.text.primary : T.text.secondary} bold={i === selectedIndex}>
                {model.name.padEnd(30)}
              </Text>
              <Text color={T.text.muted}>
                {model.parameterSize || formatSize(model.size)}
              </Text>
            </Box>
          ))}
          {ollamaModels.length > 15 && (
            <Text color={T.text.muted}>  ... and {ollamaModels.length - 15} more</Text>
          )}
        </Box>
        <Box paddingTop={1}>
          <Text color={T.text.muted}>↑↓ navigate  Enter select  Esc back</Text>
        </Box>
      </Box>
    );
  }

  return null;
}

// ── Welcome Screen ───────────────────────────────────────────

function WelcomeScreen() {
  const B = '\u2588';
  const S = (n: number) => ' '.repeat(n);

  const C = [B.repeat(5)+S(1), B+S(5), B+S(5), B+S(5), B+S(5), B.repeat(5)+S(1)];
  const R = [B.repeat(5)+S(1), B+S(3)+B.repeat(2), B.repeat(5)+S(1), B+S(2)+B.repeat(2)+S(1), B+S(3)+B.repeat(2), B+S(3)+B.repeat(2)];
  const O = [S(1)+B.repeat(4)+S(1), B+S(3)+B.repeat(2), B+S(3)+B.repeat(2), B+S(3)+B.repeat(2), B+S(3)+B.repeat(2), S(1)+B.repeat(4)+S(1)];
  const W = [B+S(5)+B, B.repeat(2)+S(3)+B.repeat(2), S(1)+B.repeat(2)+S(1)+B.repeat(2)+S(1), S(1)+B.repeat(5)+S(1), B.repeat(2)+S(3)+B.repeat(2), B+S(5)+B];
  const N = [B+S(3)+B.repeat(2), B+S(3)+B.repeat(2), B.repeat(2)+S(2)+B.repeat(2), S(1)+B.repeat(2)+S(1)+B.repeat(2), B+S(1)+B.repeat(4), B+S(3)+B.repeat(2)];
  const D = [B.repeat(5)+S(1), B+S(3)+B.repeat(2), B+S(3)+B.repeat(2), B+S(3)+B.repeat(2), B+S(3)+B.repeat(2), B.repeat(5)+S(1)];
  const E = [B.repeat(5), B+S(4), B.repeat(5), B+S(4), B+S(4), B.repeat(5)];

  function combine(letters: string[][]): string[] {
    return Array.from({length: 6}, (_, i) => letters.map(l => l[i]).join(' '));
  }

  const CROWN = combine([C, R, O, W, N]);
  const CODE = combine([C, O, D, E]);
  const codePad = Math.floor((CROWN[0].length - CODE[0].length) / 2);

  return (
    <Box flexDirection="column" alignItems="center" paddingTop={1}>
      <Text color={T.text.muted}>{'═'.repeat(CROWN[0].length + 4)}</Text>
      {CROWN.map((line, i) => (
        <Text key={`cr-${i}`} color={T.accent.primary}>{line}</Text>
      ))}
      <Text>{' '.repeat(CROWN[0].length)}</Text>
      {CODE.map((line, i) => (
        <Text key={`co-${i}`} color={T.text.primary}>{' '.repeat(codePad)}{line}</Text>
      ))}
      <Text color={T.text.muted}>{'═'.repeat(CROWN[0].length + 4)}</Text>
      <Box paddingTop={1}>
        <Text color={T.text.muted}>AI Coding Agent</Text>
      </Box>
    </Box>
  );
}

// ── Data ─────────────────────────────────────────────────────

const CLOUD_PROVIDERS = [
  { id: 'anthropic', name: 'Anthropic', desc: 'Claude models' },
  { id: 'openai', name: 'OpenAI', desc: 'GPT-4o, o1, etc.' },
  { id: 'google', name: 'Google', desc: 'Gemini models' },
  { id: 'nvidia', name: 'NVIDIA NIM', desc: 'Nemotron, Llama, etc.' },
  { id: 'groq', name: 'Groq', desc: 'Fast inference' },
  { id: 'deepseek', name: 'DeepSeek', desc: 'DeepSeek models' },
  { id: 'together', name: 'Together AI', desc: 'Open models' },
  { id: 'openrouter', name: 'OpenRouter', desc: 'Multi-provider' },
  { id: 'mistral', name: 'Mistral', desc: 'Mistral models' },
  { id: 'xai', name: 'xAI', desc: 'Grok models' },
  { id: 'custom', name: 'Custom endpoint', desc: 'OpenAI-compatible' },
];

// ── Helpers ──────────────────────────────────────────────────

const ENV_KEY_MAP: Record<string, string> = {
  ANTHROPIC_API_KEY: 'anthropic',
  OPENAI_API_KEY: 'openai',
  GOOGLE_API_KEY: 'google',
  GEMINI_API_KEY: 'google',
  NVIDIA_API_KEY: 'nvidia',
  GROQ_API_KEY: 'groq',
  DEEPSEEK_API_KEY: 'deepseek',
  TOGETHER_API_KEY: 'together',
  OPENROUTER_API_KEY: 'openrouter',
  MISTRAL_API_KEY: 'mistral',
  XAI_API_KEY: 'xai',
  SAMBANOVA_API_KEY: 'sambanova',
  CEREBRAS_API_KEY: 'cerebras',
  DEEPINFRA_API_KEY: 'deepinfra',
};

function findAvailableEnvKey(): string | undefined {
  for (const key of Object.keys(ENV_KEY_MAP)) {
    if (process.env[key]) return key;
  }
  return undefined;
}

function envKeyToProvider(envKey: string): string {
  return ENV_KEY_MAP[envKey] || 'unknown';
}

function formatSize(bytes?: number): string {
  if (!bytes) return '';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)}GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(0)}MB`;
}

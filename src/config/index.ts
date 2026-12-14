/**
 * Configuration system for Crown Code
 * Supports cosmiconfig, environment variables, and CLI flags
 */

import type { AppConfig } from '../utils/types.js';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const DEFAULT_CONFIG: AppConfig = {
  model: {
    provider: 'anthropic',
    name: 'default',
    maxTokens: 8192,
  },
  permissions: {
    shell: 'ask',
    filesystem: 'ask',
    dangerous: 'ask',
  },
  ui: {
    animations: true,
    compactMode: false,
    verbose: false,
  },
};

const CONFIG_DIR = join(homedir(), '.crown-code');
const CONFIG_FILE = join(CONFIG_DIR, 'config.json');

/**
 * Load configuration from file, env vars, and defaults
 */
export function loadConfig(): AppConfig {
  let fileConfig: Partial<AppConfig> = {};

  // Load from config file
  if (existsSync(CONFIG_FILE)) {
    try {
      const raw = readFileSync(CONFIG_FILE, 'utf-8');
      fileConfig = JSON.parse(raw);
    } catch {
      // Ignore invalid config file
    }
  }

  // Merge with environment variable overrides
  const envConfig: Partial<AppConfig> = {};

  if (process.env.CROWN_MODEL) {
    envConfig.model = {
      ...DEFAULT_CONFIG.model,
      ...fileConfig.model,
      name: process.env.CROWN_MODEL,
    };
  }

  if (process.env.CROWN_PROVIDER) {
    envConfig.model = {
      ...(envConfig.model || fileConfig.model || DEFAULT_CONFIG.model),
      provider: process.env.CROWN_PROVIDER as AppConfig['model']['provider'],
    };
  }

  // Deep merge: defaults < file < env
  return {
    model: {
      ...DEFAULT_CONFIG.model,
      ...fileConfig.model,
      ...envConfig.model,
    },
    permissions: {
      ...DEFAULT_CONFIG.permissions,
      ...fileConfig.permissions,
      ...envConfig.permissions,
    },
    ui: {
      ...DEFAULT_CONFIG.ui,
      ...fileConfig.ui,
      ...envConfig.ui,
    },
  };
}

/**
 * Save configuration to file
 */
export function saveConfig(config: AppConfig): void {
  if (!existsSync(CONFIG_DIR)) {
    mkdirSync(CONFIG_DIR, { recursive: true });
  }
  writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
}

/**
 * Get the default config
 */
export function getDefaultConfig(): AppConfig {
  return { ...DEFAULT_CONFIG };
}

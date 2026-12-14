#!/usr/bin/env node

/**
 * Crown Code — CLI Entry Point
 *
 * A premium terminal coding agent with Claude Code-level UX.
 */

import React from 'react';
import { render } from 'ink';
import { App } from './app/App.tsx';

// Parse simple CLI arguments
const args = process.argv.slice(2);

// Parse flags
const flags: Record<string, string | boolean> = {};
const positional: string[] = [];

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (!arg) continue;

  if (arg === '--help' || arg === '-h') {
    printHelp();
    process.exit(0);
  }

  if (arg === '--version' || arg === '-v') {
    console.log('crown v0.1.0');
    process.exit(0);
  }

  if (arg === '--model' || arg === '-m') {
    flags.model = args[++i] || '';
    continue;
  }

  if (arg === '--provider' || arg === '-p') {
    flags.provider = args[++i] || '';
    continue;
  }

  if (arg === '--readonly') {
    flags.readonly = true;
    continue;
  }

  if (arg.startsWith('-')) {
    flags[arg.slice(1)] = true;
    continue;
  }

  positional.push(arg);
}

// Set environment variables from flags
if (flags.model && typeof flags.model === 'string') {
  process.env.CROWN_MODEL = flags.model;
}
if (flags.provider && typeof flags.provider === 'string') {
  process.env.CROWN_PROVIDER = flags.provider;
}

// Get initial prompt from positional args
const initialPrompt = positional.length > 0 ? positional.join(' ') : undefined;

// Check if we're in a TTY
if (!process.stdout.isTTY && !initialPrompt) {
  console.error('Crown Code requires an interactive terminal.');
  console.error('Run with a prompt: crown "your task here"');
  process.exit(1);
}

// Render the app
const { waitUntilExit } = render(
  React.createElement(App, { initialPrompt }),
  {
    exitOnCtrlC: true,
    patchConsole: false,
  },
);

waitUntilExit().then(() => {
  process.exit(0);
}).catch((error: unknown) => {
  console.error('Fatal error:', error);
  process.exit(1);
});

function printHelp() {
  const red = (s: string) => `\x1b[38;2;225;29;72m${s}\x1b[0m`;
  const white = (s: string) => `\x1b[38;2;245;245;245m${s}\x1b[0m`;
  const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
  const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;

  console.log(`
  ${bold(red('Crown'))}${bold(white(' Code'))} — AI coding agent for your terminal

${dim('Usage:')}
  crown [prompt]                         Start with a prompt
  crown                                  Start interactive mode

${dim('Options:')}
  -h, --help                             Show this help message
  -v, --version                          Show version
  -m, --model <model>                    Specify model name
  -p, --provider <provider>             Specify provider
  --readonly                             Enable read-only mode

${dim('Environment Variables:')}
  ANTHROPIC_API_KEY                      Anthropic API key
  OPENAI_API_KEY                         OpenAI API key
  GROQ_API_KEY                           Groq API key
  DEEPSEEK_API_KEY                       DeepSeek API key
  TOGETHER_API_KEY                       Together AI key
  OPENROUTER_API_KEY                     OpenRouter key
  OLLAMA_HOST                            Ollama server URL
  CROWN_MODEL                            Override default model
  CROWN_PROVIDER                         Override default provider

${dim('Examples:')}
  crown                                  Start interactive mode
  crown "fix the failing tests"          Start with a task
  crown --model gpt-4o                   Use specific model

${dim('Slash Commands:')}
  /help          Show help                /status      Agent status
  /clear         Clear conversation        /context     Context info
  /models        Model registry            /providers   Provider list
  /keys          API key status            /route       Routing mode
  /diff          Git changes               /doctor      Diagnostics

${dim('Keyboard Shortcuts:')}
  Enter                                  Send message
  Escape                                 Clear input / close menu
  Ctrl+C                                 Interrupt / exit
  Ctrl+L                                 Clear conversation
  Ctrl+P                                 Open command palette
  Up/Down                                Navigate history
`);
}

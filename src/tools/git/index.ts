/**
 * Git tools for Crown Code
 */

import { execSync } from 'node:child_process';
import type { ToolDefinition, ToolHandler } from '../../utils/types.js';
import type { ToolRegistry } from '../registry/index.js';

function git(args: string, cwd: string): string {
  try {
    return execSync(`git ${args}`, {
      cwd,
      encoding: 'utf-8',
      timeout: 15000,
      maxBuffer: 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return '';
  }
}

// ── Git Status ────────────────────────────────────────────────

const gitStatusDefinition: ToolDefinition = {
  name: 'git_status',
  description: 'Show git repository status',
  parameters: {
    path: { type: 'string', description: 'Repository path (default: current directory)' },
  },
};

const gitStatusHandler: ToolHandler = async (input, context) => {
  const cwd = String(input.path || context.workingDir);

  const branch = git('rev-parse --abbrev-ref HEAD', cwd);
  if (!branch) {
    return { output: 'Not a git repository', isError: true };
  }

  const status = git('status --porcelain', cwd);
  const aheadBehind = git('rev-list --left-right --count HEAD...@{upstream}', cwd);
  const [ahead, behind] = aheadBehind ? aheadBehind.split('\t').map(Number) : [0, 0];

  const lines = status.split('\n').filter(Boolean);
  const staged: string[] = [];
  const modified: string[] = [];
  const untracked: string[] = [];

  for (const line of lines) {
    const indexStatus = line[0] || ' ';
    const workStatus = line[1] || ' ';
    const path = line.slice(3);

    if (indexStatus !== ' ' && indexStatus !== '?') {
      staged.push(`${indexStatus} ${path}`);
    }
    if (workStatus !== ' ' && workStatus !== '?') {
      modified.push(`${workStatus} ${path}`);
    }
    if (indexStatus === '?' && workStatus === '?') {
      untracked.push(`? ${path}`);
    }
  }

  let output = `Branch: ${branch}`;
  if (ahead > 0) output += ` | Ahead: ${ahead}`;
  if (behind > 0) output += ` | Behind: ${behind}`;
  output += '\n';

  if (staged.length) {
    output += `\nStaged:\n${staged.map((f) => `  ${f}`).join('\n')}`;
  }
  if (modified.length) {
    output += `\nModified:\n${modified.map((f) => `  ${f}`).join('\n')}`;
  }
  if (untracked.length) {
    output += `\nUntracked:\n${untracked.map((f) => `  ${f}`).join('\n')}`;
  }

  if (!staged.length && !modified.length && !untracked.length) {
    output += '\nWorking tree clean';
  }

  return {
    output,
    metadata: { branch, ahead, behind, staged: staged.length, modified: modified.length, untracked: untracked.length },
  };
};

// ── Git Diff ──────────────────────────────────────────────────

const gitDiffDefinition: ToolDefinition = {
  name: 'git_diff',
  description: 'Show git diff for files',
  parameters: {
    path: { type: 'string', description: 'File path to diff' },
    staged: { type: 'boolean', description: 'Show staged changes' },
  },
};

const gitDiffHandler: ToolHandler = async (input, context) => {
  const cwd = String(input.path || context.workingDir);
  const isStaged = Boolean(input.staged);
  const filePath = input.path ? String(input.path) : '';

  let args = 'diff';
  if (isStaged) args += ' --staged';
  if (filePath) args += ` -- "${filePath}"`;

  const output = git(args, cwd);

  if (!output) {
    return { output: 'No changes' };
  }

  // Truncate very long diffs
  if (output.length > 15000) {
    return {
      output: output.slice(0, 15000) + '\n\n... (diff truncated, showing first 15000 chars)',
    };
  }

  return { output };
};

// ── Git Log ───────────────────────────────────────────────────

const gitLogDefinition: ToolDefinition = {
  name: 'git_log',
  description: 'Show recent git log',
  parameters: {
    count: { type: 'number', description: 'Number of commits to show (default: 10)' },
    path: { type: 'string', description: 'Repository path' },
  },
};

const gitLogHandler: ToolHandler = async (input, context) => {
  const cwd = String(input.path || context.workingDir);
  const count = Number(input.count) || 10;

  const output = git(`log --oneline -${count}`, cwd);

  if (!output) {
    return { output: 'No commits found' };
  }

  return { output };
};

// ── Git Branch ────────────────────────────────────────────────

const gitBranchDefinition: ToolDefinition = {
  name: 'git_branch',
  description: 'List git branches',
  parameters: {
    path: { type: 'string', description: 'Repository path' },
  },
};

const gitBranchHandler: ToolHandler = async (input, context) => {
  const cwd = String(input.path || context.workingDir);
  const output = git('branch -a', cwd);

  if (!output) {
    return { output: 'No branches found' };
  }

  return { output };
};

// ── Register all git tools ────────────────────────────────────

export function registerGitTools(registry: ToolRegistry): void {
  registry.register(gitStatusDefinition, gitStatusHandler);
  registry.register(gitDiffDefinition, gitDiffHandler);
  registry.register(gitLogDefinition, gitLogHandler);
  registry.register(gitBranchDefinition, gitBranchHandler);
}

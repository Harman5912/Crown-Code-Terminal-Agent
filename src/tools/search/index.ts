/**
 * Code search tools for Crown Code
 * Uses ripgrep for fast text search with cross-platform fallback
 */

import { execSync } from 'node:child_process';
import type { ToolDefinition, ToolHandler } from '../../utils/types.js';
import type { ToolRegistry } from '../registry/index.js';

// ── Code Search ───────────────────────────────────────────────

const searchDefinition: ToolDefinition = {
  name: 'search',
  description: 'Search for text patterns in the codebase using ripgrep or grep',
  parameters: {
    pattern: { type: 'string', description: 'Search pattern (regex or literal text)', required: true },
    path: { type: 'string', description: 'Directory or file to search in' },
    type: { type: 'string', description: 'File type filter (e.g., "ts", "py", "js")' },
    context: { type: 'number', description: 'Context lines around matches' },
  },
};

const searchHandler: ToolHandler = async (input, context) => {
  const pattern = String(input.pattern);
  const searchPath = String(input.path || '.');
  const fileType = input.type ? String(input.type) : '';
  const contextLines = Number(input.context) || 0;

  // Try ripgrep first, fall back to grep on Windows
  try {
    let args = `-n --max-count=50 --color=never`;
    if (contextLines > 0) args += ` -C ${contextLines}`;
    if (fileType) args += ` -t ${fileType}`;
    args += ` -- "${pattern}" "${searchPath}"`;

    const output = execSync(`rg ${args}`, {
      cwd: context.workingDir,
      encoding: 'utf-8',
      timeout: 15000,
      maxBuffer: 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();

    if (!output) {
      return { output: `No matches found for "${pattern}"` };
    }

    if (output.length > 15000) {
      return {
        output: output.slice(0, 15000) + '\n\n... (truncated, showing first 15000 chars)',
        metadata: { truncated: true },
      };
    }

    return { output };
  } catch (error: unknown) {
    const execError = error as { status?: number };
    if (execError.status === 1) {
      return { output: `No matches found for "${pattern}"` };
    }

    // ripgrep not found — fall back to findstr on Windows or grep on Unix
    try {
      const isWin = process.platform === 'win32';
      let cmd: string;

      if (isWin) {
        cmd = `findstr /S /N /I "${pattern}" "${searchPath}\\*${fileType ? '.' + fileType : ''}"`;
      } else {
        cmd = `grep -rn --include="${fileType ? '*.' + fileType : '*'}" "${pattern}" "${searchPath}" 2>/dev/null | head -50`;
      }

      const output = execSync(cmd, {
        cwd: context.workingDir,
        encoding: 'utf-8',
        timeout: 15000,
        maxBuffer: 1024 * 1024,
        stdio: ['pipe', 'pipe', 'pipe'],
      }).trim();

      if (!output) {
        return { output: `No matches found for "${pattern}"` };
      }

      if (output.length > 15000) {
        return { output: output.slice(0, 15000) + '\n\n... (truncated)' };
      }

      return { output };
    } catch {
      return { output: `No matches found for "${pattern}"` };
    }
  }
};

// ── Glob Search ───────────────────────────────────────────────

const globDefinition: ToolDefinition = {
  name: 'glob',
  description: 'Find files matching a pattern (e.g., "**/*.ts", "src/**/*.py")',
  parameters: {
    pattern: { type: 'string', description: 'Glob pattern to match', required: true },
    path: { type: 'string', description: 'Directory to search in' },
  },
};

const globHandler: ToolHandler = async (input, context) => {
  const pattern = String(input.pattern);
  const searchPath = String(input.path || '.');

  try {
    const isWin = process.platform === 'win32';
    let cmd: string;

    if (isWin) {
      // PowerShell-style on Windows
      cmd = `powershell -Command "Get-ChildItem -Path '${searchPath}' -Filter '${pattern}' -Recurse -File | Select-Object -ExpandProperty FullName | Select-Object -First 100"`;
    } else {
      cmd = `find "${searchPath}" -type f -name "${pattern}" 2>/dev/null | head -100`;
    }

    const output = execSync(cmd, {
      cwd: context.workingDir,
      encoding: 'utf-8',
      timeout: 10000,
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();

    if (!output) {
      return { output: `No files matching "${pattern}"` };
    }

    return { output };
  } catch {
    return { output: `No files matching "${pattern}"` };
  }
};

// ── Register ──────────────────────────────────────────────────

export function registerSearchTools(registry: ToolRegistry): void {
  registry.register(searchDefinition, searchHandler);
  registry.register(globDefinition, globHandler);
}

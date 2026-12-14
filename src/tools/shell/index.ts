/**
 * Shell execution tool for Crown Code
 */

import { exec } from 'node:child_process';
import type { ToolDefinition, ToolHandler } from '../../utils/types.js';
import type { ToolRegistry } from '../registry/index.js';

// ── Terminal Command ──────────────────────────────────────────

const terminalDefinition: ToolDefinition = {
  name: 'terminal',
  description: 'Execute a terminal command',
  parameters: {
    command: { type: 'string', description: 'Command to execute', required: true },
    cwd: { type: 'string', description: 'Working directory (default: project root)' },
    timeout: { type: 'number', description: 'Timeout in seconds (default: 60)' },
  },
  dangerous: true,
};

// Dangerous commands that need explicit confirmation
export const DANGEROUS_PATTERNS = [
  /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*|-[a-zA-Z]*f[a-zA-Z]*)/i,
  /\brm\s+-rf\b/i,
  /\bsudo\b/i,
  /\bgit\s+push\b/i,
  /\bgit\s+reset\s+--hard\b/i,
  /\bgit\s+clean\b/i,
  /\bdrop\s+database\b/i,
  /\bdrop\s+table\b/i,
  /:\(\)\s*\{[\s\S]*\}[\s\S]*;[\s\S]*:/,
  /\bformat\s+[a-z]:/i,
];

export function isDangerousCommand(command: string): boolean {
  return DANGEROUS_PATTERNS.some((p) => p.test(command));
}

const terminalHandler: ToolHandler = async (input, context) => {
  const command = String(input.command);
  const cwd = String(input.cwd || context.workingDir);
  const timeout = (Number(input.timeout) || 60) * 1000;

  // Redact sensitive env vars from output
  const sensitivePatterns = [
    /API_KEY\s*=\s*["']?[^\s"']+["']?/gi,
    /SECRET\s*=\s*["']?[^\s"']+["']?/gi,
    /TOKEN\s*=\s*["']?[^\s"']+["']?/gi,
    /PASSWORD\s*=\s*["']?[^\s"']+["']?/gi,
  ];

  return new Promise((resolve) => {
    const child = exec(command, {
      cwd,
      timeout,
      encoding: 'utf-8',
      maxBuffer: 1024 * 1024, // 1MB
      env: {
        ...process.env,
        CI: 'true',
        NO_COLOR: '1',
      },
    }, (error, stdout, stderr) => {
      let result = '';
      const exitCode = (error as NodeJS.ErrnoException & { status?: number })?.status ?? (error ? 1 : 0);

      if (stdout) result += stdout.trim();
      if (stderr) result += (result ? '\n' : '') + stderr.trim();

      if (result.length > 10000) {
        result = result.slice(0, 10000) + '\n\n... (output truncated)';
      }

      // Redact sensitive data
      for (const pattern of sensitivePatterns) {
        result = result.replace(pattern, (match) => {
          const eqIdx = match.indexOf('=');
          if (eqIdx === -1) return '***';
          return match.slice(0, eqIdx + 1) + '***';
        });
      }

      if (error && !stdout && !stderr) {
        resolve({
          output: error.message || 'Command failed',
          isError: true,
          metadata: { command, cwd, exitCode },
        });
      } else {
        resolve({
          output: result || '(no output)',
          isError: Boolean(error && exitCode !== 0),
          metadata: { command, cwd, exitCode },
        });
      }
    });

    // Ensure the child process is not left hanging
    child.on('error', () => {});
  });
};

// ── Register ──────────────────────────────────────────────────

export function registerShellTools(registry: ToolRegistry): void {
  registry.register(terminalDefinition, terminalHandler);
}

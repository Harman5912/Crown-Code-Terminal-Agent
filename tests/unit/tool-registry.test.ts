import { describe, it, expect } from 'vitest';
import { ToolRegistry } from '../../src/tools/registry/index.js';
import type { ToolContext, ToolDefinition, ToolHandler } from '../../src/utils/types.js';

function definition(name: string): ToolDefinition {
  return { name, description: `${name} tool`, parameters: {} };
}

const okHandler: ToolHandler = async () => ({ output: 'ran', isError: false });

const context: ToolContext = { workingDir: process.cwd(), allowedTools: [], deniedTools: [] };

function registryWith(...names: string[]): ToolRegistry {
  const reg = new ToolRegistry();
  for (const name of names) reg.register(definition(name), okHandler);
  return reg;
}

describe('ToolRegistry allowlist', () => {
  it('shows every registered tool by default', () => {
    const reg = registryWith('write_file', 'read_file', 'terminal');
    expect(reg.listNames().sort()).toEqual(['read_file', 'terminal', 'write_file']);
    expect(reg.list()).toHaveLength(3);
  });

  it('hides everything outside the allowlist from the model', () => {
    // A local model handed a dozen tool schemas spends its context on the
    // schemas and wanders between tools; a stage that only writes one file
    // should only ever see write_file.
    const reg = registryWith('write_file', 'read_file', 'terminal', 'git_commit');
    const kept = reg.restrictTo(['write_file']);

    expect(kept).toEqual(['write_file']);
    expect(reg.listNames()).toEqual(['write_file']);
    expect(reg.list().map((t) => t.name)).toEqual(['write_file']);
    expect(reg.isAllowed('terminal')).toBe(false);
  });

  it('refuses to execute a tool outside the allowlist', async () => {
    const reg = registryWith('write_file', 'terminal');
    reg.restrictTo(['write_file']);

    const result = await reg.execute('terminal', { command: 'start "" "index.html"' }, context);
    expect(result.isError).toBe(true);
    expect(result.output).toContain('not available in this session');
  });

  it('still executes allowed tools', async () => {
    const reg = registryWith('write_file', 'terminal');
    reg.restrictTo(['write_file']);

    const result = await reg.execute('write_file', { path: 'a.txt', content: 'hi' }, context);
    expect(result.isError).toBe(false);
    expect(result.output).toBe('ran');
  });

  it('lifts the restriction when given an empty list', () => {
    const reg = registryWith('write_file', 'terminal');
    reg.restrictTo(['write_file']);
    reg.restrictTo([]);

    expect(reg.listNames().sort()).toEqual(['terminal', 'write_file']);
    expect(reg.isAllowed('terminal')).toBe(true);
  });

  it('ignores blank names so a stray comma cannot lock the model out', () => {
    const reg = registryWith('write_file', 'terminal');
    expect(reg.restrictTo(['', '  ', 'terminal'])).toEqual(['terminal']);
  });
});

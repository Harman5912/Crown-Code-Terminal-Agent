/**
 * Tool registry for Crown Code
 * Manages tool definitions, handlers, and execution
 */

import type { ToolDefinition, ToolHandler, ToolContext, ToolExecutionResult } from '../../utils/types.js';

export class ToolRegistry {
  private tools = new Map<string, { definition: ToolDefinition; handler: ToolHandler }>();

  /**
   * Optional allowlist. When set, only these tools are advertised to the model
   * and only these can be executed. A caller that knows a step needs nothing
   * but `write_file` can narrow the toolset to exactly that — which matters for
   * local models, where a dozen tool schemas eat the context window and the
   * model wanders between tools instead of doing the task.
   */
  private allowlist: Set<string> | null = null;

  register(definition: ToolDefinition, handler: ToolHandler): void {
    this.tools.set(definition.name, { definition, handler });
  }

  /** Restrict the registry to `names` (pass an empty list to lift the restriction). */
  restrictTo(names: string[]): string[] {
    const wanted = names.map((n) => n.trim()).filter(Boolean);
    this.allowlist = wanted.length > 0 ? new Set(wanted) : null;
    return this.listNames();
  }

  /** The names the model is allowed to see and call (all of them by default). */
  isAllowed(name: string): boolean {
    return this.allowlist === null || this.allowlist.has(name);
  }

  get(name: string): { definition: ToolDefinition; handler: ToolHandler } | undefined {
    return this.tools.get(name);
  }

  getDefinition(name: string): ToolDefinition | undefined {
    return this.tools.get(name)?.definition;
  }

  getHandler(name: string): ToolHandler | undefined {
    return this.tools.get(name)?.handler;
  }

  list(): ToolDefinition[] {
    return Array.from(this.tools.entries())
      .filter(([name]) => this.isAllowed(name))
      .map(([, t]) => t.definition);
  }

  listNames(): string[] {
    return Array.from(this.tools.keys()).filter((name) => this.isAllowed(name));
  }

  async execute(
    name: string,
    input: Record<string, unknown>,
    context: ToolContext
  ): Promise<ToolExecutionResult> {
    const tool = this.tools.get(name);
    if (tool && !this.isAllowed(name)) {
      return {
        output: `Tool "${name}" is not available in this session `
          + `(allowed: ${this.listNames().join(', ') || 'none'})`,
        isError: true,
      };
    }
    if (!tool) {
      return {
        output: `Unknown tool: ${name}`,
        isError: true,
      };
    }

    // Check permissions
    if (context.deniedTools.includes(name)) {
      return {
        output: `Tool "${name}" is denied by configuration`,
        isError: true,
      };
    }

    try {
      return await tool.handler(input, context);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        output: `Tool error: ${message}`,
        isError: true,
      };
    }
  }

  /**
   * Check if a tool requires confirmation
   */
  requiresConfirmation(name: string): boolean {
    const def = this.tools.get(name)?.definition;
    return def?.dangerous === true || def?.requiresConfirmation === true;
  }
}

/**
 * Create the default tool registry with all built-in tools
 */
export async function createDefaultRegistry(): Promise<ToolRegistry> {
  const registry = new ToolRegistry();

  // Import and register all tools
  const { registerFilesystemTools } = await import('../filesystem/index.js');
  const { registerShellTools } = await import('../shell/index.js');
  const { registerGitTools } = await import('../git/index.js');
  const { registerSearchTools } = await import('../search/index.js');

  registerFilesystemTools(registry);
  registerShellTools(registry);
  registerGitTools(registry);
  registerSearchTools(registry);

  return registry;
}

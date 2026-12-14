/**
 * Core type definitions for Crown Code
 */

// ── Messages ──────────────────────────────────────────────────

export type MessageRole = 'user' | 'assistant' | 'system' | 'tool';

export interface ToolCall {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  status: 'queued' | 'running' | 'success' | 'error' | 'cancelled';
  startedAt?: number;
  completedAt?: number;
  output?: string;
  error?: string;
}

export interface Message {
  id: string;
  role: MessageRole;
  content: string;
  timestamp: number;
  toolCalls?: ToolCall[];
  toolResults?: ToolResult[];
  isStreaming?: boolean;
}

export interface ToolResult {
  toolCallId: string;
  content: string;
  isError?: boolean;
}

// ── Tools ─────────────────────────────────────────────────────

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, ToolParameter>;
  dangerous?: boolean;
  requiresConfirmation?: boolean;
}

export interface ToolParameter {
  type: 'string' | 'number' | 'boolean' | 'array' | 'object';
  description: string;
  required?: boolean;
  default?: unknown;
  enum?: string[];
}

export type ToolHandler = (
  input: Record<string, unknown>,
  context: ToolContext
) => Promise<ToolExecutionResult>;

export interface ToolContext {
  workingDir: string;
  gitRoot?: string;
  allowedTools: string[];
  deniedTools: string[];
}

export interface ToolExecutionResult {
  output: string;
  isError?: boolean;
  metadata?: Record<string, unknown>;
}

// ── Agent ─────────────────────────────────────────────────────

export type AgentState =
  | 'idle'
  | 'thinking'
  | 'executing_tool'
  | 'waiting_for_permission'
  | 'streaming'
  | 'error'
  | 'done';

export interface PlanStep {
  id: string;
  description: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed' | 'skipped';
  details?: string;
}

export interface Plan {
  id: string;
  title: string;
  steps: PlanStep[];
  createdAt: number;
  updatedAt: number;
}

// ── Config ────────────────────────────────────────────────────

export interface AppConfig {
  model: {
    provider: 'anthropic' | 'openai' | 'local';
    name: string;
    maxTokens: number;
  };
  permissions: {
    shell: 'ask' | 'allow' | 'deny';
    filesystem: 'ask' | 'allow' | 'deny';
    dangerous: 'ask' | 'allow' | 'deny';
  };
  ui: {
    animations: boolean;
    compactMode: boolean;
    verbose: boolean;
  };
}

// ── Git ───────────────────────────────────────────────────────

export interface GitStatus {
  branch: string;
  isDirty: boolean;
  staged: GitFileChange[];
  modified: GitFileChange[];
  untracked: GitFileChange[];
  ahead: number;
  behind: number;
}

export interface GitFileChange {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked';
}

// ── Context ───────────────────────────────────────────────────

export interface ContextInfo {
  files: number;
  tokens: number;
  maxTokens: number;
  messages: number;
  repository: string;
  branch: string;
  workingDir: string;
}

// ── Slash Commands ────────────────────────────────────────────

export interface SlashCommand {
  name: string;
  description: string;
  handler: (args: string) => void;
  aliases?: string[];
}

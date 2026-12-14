/**
 * Model provider abstraction
 * Supports Anthropic, OpenAI, and local providers
 */

export interface ModelEvent {
  type: 'text_delta' | 'tool_use' | 'tool_result' | 'message_stop' | 'error';
  delta?: string;
  toolCall?: {
    id: string;
    name: string;
    input: Record<string, unknown>;
  };
  content?: string;
  error?: string;
}

export interface Message {
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string | ToolUseContent[];
  tool_use_id?: string;
}

export interface ToolUseContent {
  type: 'text' | 'tool_use' | 'tool_result';
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: string;
  is_error?: boolean;
}

export interface ModelProvider {
  name: string;
  displayName: string;

  /**
   * Check if the provider is configured and available
   */
  isAvailable(): Promise<boolean>;

  /**
   * Stream a completion
   */
  stream(
    messages: Message[],
    tools: ToolDefinition[],
    options?: StreamOptions
  ): AsyncIterable<ModelEvent>;
}

export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export interface StreamOptions {
  maxTokens?: number;
  temperature?: number;
  system?: string;
}

export interface ProviderConfig {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

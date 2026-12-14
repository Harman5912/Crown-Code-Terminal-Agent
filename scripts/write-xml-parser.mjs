import { writeFileSync } from 'fs';

const content = `// XML Tool Call Parser for Ollama models (qwen3-coder, etc.)

export function parseXmlToolCalls(content: string): Array<{ name: string; input: Record<string, unknown> }> {
  const results: Array<{ name: string; input: Record<string, unknown> }> = [];

  // Pattern 1: <function=NAME>...<parameter=KEY>VALUE
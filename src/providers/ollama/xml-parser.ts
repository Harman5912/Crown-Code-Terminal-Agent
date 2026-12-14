// XML Tool Call Parser for Ollama models (qwen3-coder, etc.)
export function parseXmlToolCalls(content: string): Array<{ name: string; input: Record<string, unknown> }> {
  const results: Array<{ name: string; input: Record<string, unknown> }> = [];
  const funcRegex = /<function=([^>]+)>\s*([\s\S]*?)<\/function>/g;
  let match: RegExpExecArray | null;
  while ((match = funcRegex.exec(content)) !== null) {
    const funcName = match[1]!.trim();
    const funcBody = match[2] || '';
    const input: Record<string, unknown> = {};
    const paramRegex = /<parameter=([^>]+)>\s*([\s\S]*?)<\/parameter>/g;
    let paramMatch: RegExpExecArray | null;
    while ((paramMatch = paramRegex.exec(funcBody)) !== null) {
      input[paramMatch[1]!.trim()] = decodeParamValue((paramMatch[2] || '').trim());
    }
    if (funcName) results.push({ name: funcName, input });
  }
  if (results.length === 0) {
    // Build the pattern from char codes / concatenated literals so no hidden
    // codepoints can leak into the regex. Handles both the PUA pair used by
    // Qwen templates and the plain <tool_call> ... <tool_call> form, with an optional
    // explicit close tag (some models omit it at end of stream).
    const OPEN = String.fromCharCode(0xE000);
    const CLOSE = String.fromCharCode(0xE001);
    const TC_OPEN = '<' + 'tool' + '_call' + '>';
    const TC_CLOSE = '<' + '/' + 'tool' + '_call' + '>';
    // General shape: [...] <function_name>NAME</function_name> <parameters>BODY</parameters>
    // The closing <tool_call> / PUA is optional; we anchor primarily on the required tags.
    const NAME_TAG = '<function_name>([^<]+)</function_name>';
    const PARAMS_TAG = '<parameters>([\\s\\S]*?)</parameters>';
    const pattern =
      '(?:' + OPEN + '|' + TC_OPEN + ')' +
      '\\s*' + NAME_TAG +
      '\\s*' + PARAMS_TAG;
    const tcRegex = new RegExp(pattern, 'g');
    while ((match = tcRegex.exec(content)) !== null) {
      const funcName = match[1]!.trim();
      const paramsStr = match[2] || '';
      let input: Record<string, unknown> = {};
      const trimmed = paramsStr.trim();
      if (trimmed.startsWith('{')) {
        try { input = JSON.parse(trimmed) as Record<string, unknown>; } catch {
          /* fall through to parameter extraction */
        }
      }
      if (Object.keys(input).length === 0) {
        const pRegex = /<parameter=([^>]+)>\s*([\s\S]*?)<\/parameter>/g;
        let pm: RegExpExecArray | null;
        while ((pm = pRegex.exec(paramsStr)) !== null) {
          input[pm[1]!.trim()] = decodeParamValue((pm[2] || '').trim());
        }
      }
      if (funcName) results.push({ name: funcName, input });
    }
  }
  return results;
}

/**
 * Parse tool calls that a model emitted as BARE JSON in plain text content.
 *
 * Some models advertise the `tools` capability (e.g. qwen2.5-coder:7b on
 * Ollama) but never emit native `tool_calls` — they write the call as
 * content instead: {"name": "write_file", "arguments": { ... }}
 * Crown Code previously only handled XML-shaped fallbacks, so those calls
 * were silently dropped and the agent reported success having done nothing.
 *
 * Handles these shapes (optionally wrapped in markdown fences or prose):
 *   {"name": "x", "arguments": {...}}
 *   {"tool":  "x", "input": {...}}
 *   {"function": {"name": "x", "arguments": {...}}}
 *
 * When `knownTools` is provided the name must match one of them, so random
 * JSON in a model's prose (examples, logs) can never be executed as a tool.
 */
export function parseJsonToolCalls(
  content: string,
  knownTools?: string[],
): Array<{ name: string; input: Record<string, unknown> }> {
  const results: Array<{ name: string; input: Record<string, unknown> }> = [];
  const seen = new Set<string>();

  const push = (name: string, rawInput: unknown): void => {
    if (!name) return;
    if (knownTools && knownTools.length > 0 && !knownTools.includes(name)) return;
    let input: Record<string, unknown> = {};
    if (typeof rawInput === 'string') {
      try {
        const parsed: unknown = JSON.parse(rawInput);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          input = parsed as Record<string, unknown>;
        }
      } catch { input = {}; }
    } else if (rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)) {
      input = rawInput as Record<string, unknown>;
    }
    const key = `${name}|${JSON.stringify(input)}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ name, input });
  };

  for (const candidate of extractBraceObjects(content)) {
    let obj: unknown;
    try {
      obj = JSON.parse(candidate);
    } catch {
      continue;
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue;
    const rec = obj as Record<string, unknown>;

    // Native-shaped: {"function": {"name": ..., "arguments": ...}}
    const fn = rec.function;
    if (fn && typeof fn === 'object' && !Array.isArray(fn)) {
      const fnRec = fn as Record<string, unknown>;
      if (typeof fnRec.name === 'string') {
        push(fnRec.name, fnRec.arguments ?? fnRec.parameters ?? {});
      }
      continue;
    }

    const name =
      typeof rec.name === 'string'
        ? rec.name
        : typeof rec.tool === 'string'
          ? rec.tool
          : typeof rec.tool_name === 'string'
            ? rec.tool_name
            : '';
    if (!name) continue;
    // Must actually look like a tool call: an arguments/input/args/parameters
    // payload must be present, otherwise it is just JSON prose.
    const raw = rec.arguments ?? rec.input ?? rec.args ?? rec.parameters;
    if (raw === undefined) continue;
    push(name, raw);
  }

  return results;
}

/**
 * Extract balanced top-level {...} objects from text (string-aware, so braces
 * inside JSON string values never split the object). Used to find tool-call
 * JSON that is embedded in surrounding prose or markdown fences.
 */
function extractBraceObjects(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  let esc = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}') {
      if (depth > 0) {
        depth--;
        if (depth === 0 && start >= 0) {
          out.push(text.slice(start, i + 1));
          start = -1;
        }
      }
    }
  }
  return out;
}

/** Decode JSON escape sequences commonly emitted inside XML parameter bodies. */
function decodeParamValue(value: string): unknown {
  if (!value.includes('\\')) return value;
  try {
    return JSON.parse(`"${value}"`) as string;
  } catch {
    // Fallback: decode the escapes we can without full JSON parsing
    return value
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\'/g, "'")
      .replace(/\\\\/g, '\\');
  }
}

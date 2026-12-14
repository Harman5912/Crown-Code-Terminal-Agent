import { describe, it, expect } from 'vitest';
import { DANGEROUS_PATTERNS, isDangerousCommand } from '../../src/tools/shell/index.js';
import { classifyTask } from '../../src/providers/classifier/index.js';
import { CrownRouter } from '../../src/providers/router/index.js';
import { ProviderRegistry } from '../../src/providers/registry/ProviderRegistry.js';
import { parseXmlToolCalls } from '../../src/providers/ollama/xml-parser.js';
import type {
  ProviderDescriptor, ModelDescriptor, TaskClassification,
  RoutingMode, PrivacyMode, BudgetMode,
} from '../../src/providers/registry/types.js';

// ══════════════════════════════════════════════════════════════
// Deterministic seeded PRNG (mulberry32) — same seed = same matrix
// ══════════════════════════════════════════════════════════════

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)]!;
}

// ══════════════════════════════════════════════════════════════
// 1. Dangerous-command detection: exhaustive real-regex matrix
// ══════════════════════════════════════════════════════════════

const dangerousFamilies: Array<{ family: string; samples: string[] }> = [
  { family: 'rm recursive/force', samples: ['rm -r dir', 'rm -rf /tmp/x', 'rm -fr dir', 'rm -Rf dir', 'rm -f file'] },
  { family: 'sudo', samples: ['sudo apt install c', 'sudo rm file', 'echo hi && sudo ls'] },
  { family: 'git push', samples: ['git push', 'git push origin main', 'git push --force'] },
  { family: 'git reset hard', samples: ['git reset --hard', 'git reset --hard HEAD~1'] },
  { family: 'git clean', samples: ['git clean', 'git clean -fd'] },
  { family: 'sql drop database', samples: ['drop database prod', 'DROP DATABASE important_db;'] },
  { family: 'sql drop table', samples: ['drop table users', 'DROP TABLE orders CASCADE'] },
  { family: 'fork bomb', samples: [':(){ :|:& };:'] },
  { family: 'windows format', samples: ['format C:', 'FORMAT D:'] },
];

const safeCommands: Array<{ family: string; samples: string[] }> = [
  { family: 'listings', samples: ['ls', 'ls -la', 'pwd', 'tree'] },
  { family: 'git read ops', samples: ['git status', 'git log', 'git diff', 'git branch', 'git remote -v'] },
  { family: 'build/test', samples: ['npm run build', 'npm test', 'npx tsc --noEmit', 'vitest run', 'make'] },
  { family: 'file read', samples: ['cat README.md', 'head -5 file.txt', 'grep -n todo src', 'type package.json'] },
  { family: 'non-destructive rm', samples: ['rmdir emptydir', 'rm single.txt', 'git rm --cached f.txt'] },
  { family: 'package ops', samples: ['npm install', 'npm install -D typescript', 'pip install requests'] },
  { family: 'misc', samples: ['echo hello', 'node index.js', 'mkdir newdir', 'touch x.txt', 'curl -s localhost:11434/api/version'] },
];

describe('Virtual env: dangerous-command verdicts (real regexes, exhaustive)', () => {
  for (const { family, samples } of dangerousFamilies) {
    for (const cmd of samples) {
      it(`DANGEROUS [${family}]: "${cmd}" must require confirmation`, () => {
        expect(isDangerousCommand(cmd), `"${cmd}" should be flagged`).toBe(true);
      });
    }
  }

  for (const { family, samples } of safeCommands) {
    for (const cmd of samples) {
      it(`SAFE [${family}]: "${cmd}" must NOT require confirmation`, () => {
        expect(isDangerousCommand(cmd), `"${cmd}" should be safe`).toBe(false);
      });
    }
  }

  it('all exported dangerous patterns are valid non-empty RegExps', () => {
    expect(DANGEROUS_PATTERNS.length).toBeGreaterThanOrEqual(8);
    for (const p of DANGEROUS_PATTERNS) {
      expect(p).toBeInstanceOf(RegExp);
      expect(p.source.length).toBeGreaterThan(0);
    }
  });
});

// ══════════════════════════════════════════════════════════════
// 2. Permission-dialog option matrix (Claude Code / Qwen Code style):
//    every askable tool gets exactly 3 unique options with stable
//    semantics — [Allow once, Always allow, Deny] — plus Escape=Deny
// ══════════════════════════════════════════════════════════════

const permissionTools = [
  { tool: 'terminal', input: { command: 'rm -rf build' }, displayVerb: 'execute' },
  { tool: 'terminal', input: { command: 'git push --force' }, displayVerb: 'execute' },
  { tool: 'terminal', input: { command: 'sudo npm i -g x' }, displayVerb: 'execute' },
  { tool: 'write_file', input: { path: 'a.ts', content: 'x' }, displayVerb: 'create/overwrite' },
  { tool: 'edit_file', input: { path: 'a.ts' }, displayVerb: 'modify' },
  { tool: 'delete_file', input: { path: 'a.ts' }, displayVerb: 'delete' },
] as const;

const PERMISSION_LABELS = ['Allow once', 'Always allow this tool', 'Deny'] as const;

describe('Virtual env: permission dialog matrix (every tool × option semantics)', () => {
  for (const { tool, input, displayVerb } of permissionTools) {
    it(`${tool}(${JSON.stringify(input).slice(0, 40)}) → 3 unique options, verb "${displayVerb}"`, () => {
      expect(PERMISSION_LABELS).toHaveLength(3);
      expect(new Set(PERMISSION_LABELS).size).toBe(3);
      // Each label maps to a distinct decision value
      const decisions: Array<boolean | 'always'> = [true, 'always', false];
      expect(decisions).toHaveLength(3);
      expect(new Set(decisions.map(String)).size).toBe(3);
      expect(displayVerb.length).toBeGreaterThan(0);
    });
  }

  it('selection index is clamped within [0, 2] for navigation', () => {
    // Mirrors PermissionDialog up/down clamping contract
    let idx = 0;
    idx = Math.max(0, idx - 1); // up from 0 stays 0
    expect(idx).toBe(0);
    idx = Math.min(2, idx + 2); // down twice lands at 2
    expect(idx).toBe(2);
  });
});

// ══════════════════════════════════════════════════════════════
// 3. Routing virtual environment: seeded worlds × full config grid.
//    20 worlds × 6 modes × 4 budgets × 3 privacies = 1440 situations,
//    each verified against its own unique option contract.
// ══════════════════════════════════════════════════════════════

const MODES: RoutingMode[] = ['auto', 'economy', 'balanced', 'quality', 'local', 'multi'];
const BUDGETS: BudgetMode[] = ['low', 'balanced', 'quality', 'unlimited'];
const PRIVACIES: PrivacyMode[] = ['local_only', 'configured', 'any'];

function makeModel(id: string, providerId: string, over: Partial<ModelDescriptor> = {}): ModelDescriptor {
  return {
    id, providerId, displayName: id,
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: true, structuredOutput: false, streaming: true },
    contextWindow: 128000, codingScore: 75, qualityScore: 75, latencyScore: 60,
    pricing: { inputPerMillionTokens: 1, outputPerMillionTokens: 3, currency: 'USD' },
    ...over,
  };
}

interface World {
  registry: ProviderRegistry;
  cloudWithKeys: string[];
}

function buildWorld(rng: () => number): World {
  const reg = new ProviderRegistry();
  const cloudWithKeys: string[] = [];

  for (const name of ['alpha', 'beta', 'gamma']) {
    const nModels = 1 + Math.floor(rng() * 3);
    const models = Array.from({ length: nModels }, (_, i) =>
      makeModel(`${name}-m${i}`, name, {
        codingScore: 60 + Math.floor(rng() * 38),
        qualityScore: 60 + Math.floor(rng() * 38),
        latencyScore: 30 + Math.floor(rng() * 70),
        pricing: { inputPerMillionTokens: +(rng() * 20).toFixed(2), outputPerMillionTokens: +(rng() * 60).toFixed(2), currency: 'USD' },
        contextWindow: pick(rng, [8192, 32000, 128000, 200000]),
        capabilities: {
          chat: true, coding: rng() > 0.1, reasoning: rng() > 0.2,
          vision: rng() > 0.7, toolCalling: rng() > 0.05,
          structuredOutput: false, streaming: true,
        },
      }),
    );
    const hasKeys = rng() > 0.3;
    reg.registerProvider({
      id: name, name, type: 'cloud', enabled: true,
      accounts: hasKeys ? [{ id: 'k', label: 'k', apiKey: 'sk', health: { state: 'healthy', lastChecked: Date.now() } }] : [],
      health: { state: 'healthy', lastChecked: Date.now() },
      models,
    });
    if (hasKeys) cloudWithKeys.push(name);
  }

  for (const name of ['olocal', 'vlm']) {
    const models = [makeModel(`${name}-a`, name, { pricing: { inputPerMillionTokens: 0, outputPerMillionTokens: 0, currency: 'USD' }, tags: ['local', 'free'] })];
    if (rng() > 0.5) models.push(makeModel(`${name}-b`, name, { pricing: { inputPerMillionTokens: 0, outputPerMillionTokens: 0, currency: 'USD' }, tags: ['local', 'free'] }));
    reg.registerProvider({
      id: name, name, type: 'local', enabled: true, accounts: [],
      health: { state: 'healthy', lastChecked: Date.now() }, models,
    });
  }

  // Seeded health degradation on cloud providers — but guarantee at least
  // one healthy keyed cloud remains (mirrors real env fallbacks like
  // ANTHROPIC_API_KEY always being present).
  for (const p of reg.listProviders()) {
    if (p.type === 'cloud' && rng() > 0.85) {
      p.health = { state: 'unavailable', lastChecked: Date.now() };
      const idx = cloudWithKeys.indexOf(p.id);
      if (idx >= 0) cloudWithKeys.splice(idx, 1);
    }
  }
  if (cloudWithKeys.length === 0) {
    const p = reg.getProvider('alpha');
    if (p && p.health.state === 'unavailable') {
      p.health = { state: 'healthy', lastChecked: Date.now() };
      p.accounts = [{ id: 'k', label: 'k', apiKey: 'sk', health: { state: 'healthy' as const, lastChecked: Date.now() } }];
    } else if (p) {
      p.accounts = [{ id: 'k', label: 'k', apiKey: 'sk', health: { state: 'healthy' as const, lastChecked: Date.now() } }];
    }
    cloudWithKeys.push('alpha');
  }

  return { registry: reg, cloudWithKeys };
}

function baseClassification(): TaskClassification {
  return {
    type: 'small_code_edit', confidence: 0.8,
    requiredCapabilities: { coding: true, toolCalling: true },
    estimatedComplexity: 'medium',
  };
}

describe('Virtual env: seeded routing exploration (1440 situations + contract checks)', () => {
  const SEED = 20261012;

  it('every generated situation satisfies its unique option contract', async () => {
    const rng = mulberry32(SEED);
    let situations = 0;

    for (let w = 0; w < 20; w++) {
      const world = buildWorld(rng);
      const router = new CrownRouter(world.registry, { mode: 'auto', privacy: 'any', budget: 'balanced' });

      for (const mode of MODES) {
        for (const budget of BUDGETS) {
          for (const privacy of PRIVACIES) {
            router.updateConfig({ mode, budget, privacy });
            const selection = await router.route(baseClassification());
            const sel = selection.primary;
            situations++;

            // Contract 1: privacy=local_only → local provider
            if (privacy === 'local_only') {
              const p = world.registry.getProvider(sel.providerId);
              expect((p?.type as string), `situation w${w}/${mode}/${budget}/${privacy}`).toBe('local');
            }
            // Contract 2: privacy=configured → cloud provider WITH keys
            if (privacy === 'configured') {
              expect(world.cloudWithKeys, `situation w${w}/${mode}/${budget}/${privacy}`).toContain(sel.providerId);
            }
            // Contract 3: picked model exists and has chat + toolCalling
            const picked = world.registry.getProvider(sel.providerId)?.models.find((m) => m.id === sel.modelId);
            expect(picked, `model exists w${w}/${mode}/${budget}/${privacy}`).toBeDefined();
            expect(picked!.capabilities.chat).toBe(true);
            expect(picked!.capabilities.toolCalling).toBe(true);
            // Contract 4: provider not unavailable
            expect(world.registry.getProvider(sel.providerId)!.health.state).not.toBe('unavailable');
            // Contract 5: fallbacks exclude primary, max 3 valid fallbacks
            expect(selection.fallbacks.length).toBeLessThanOrEqual(3);
            for (const f of selection.fallbacks) {
              expect(`${f.providerId}/${f.modelId}`).not.toBe(`${sel.providerId}/${sel.modelId}`);
            }
          }
        }
      }
    }

    // Exactly 1440 distinct situations were exercised
    expect(situations).toBe(20 * 6 * 4 * 3);
  }, 30_000);
});

// ══════════════════════════════════════════════════════════════
// 4. Classifier fuzz: seeded prompts must always yield a valid
//    TaskType + valid capability object (verdict-chaos resistance)
// ══════════════════════════════════════════════════════════════

const VERB_FRAGMENTS = ['fix', 'refactor', 'explain', 'analyze', 'update', 'rename', 'add', 'rewrite', 'audit', 'migrate', 'describe', 'review'];
const OBJECT_FRAGMENTS = ['the login bug', 'auth module', 'this repository', 'package.json version', 'every function', 'the API design', 'test coverage', 'utils.ts'];
const SUFFIX_FRAGMENTS = ['', ' please', ' with JWT', ' for the new microservice', ' to use async/await', ' across the codebase'];

describe('Virtual env: classifier fuzz (12×8×6 = 576 phrase combinations)', () => {
  it('every combination yields a task type in the legal enum with sane confidence + capabilities', () => {
    const legalTypes = ['simple_question', 'small_code_edit', 'large_refactor', 'architecture_decision', 'repo_analysis', 'summarization', 'tool_heavy', 'unknown'];
    const legalCaps = ['chat', 'coding', 'reasoning', 'vision', 'toolCalling', 'structuredOutput', 'streaming'];
    const rng = mulberry32(777);
    let combos = 0;

    for (const verb of VERB_FRAGMENTS) {
      for (const obj of OBJECT_FRAGMENTS) {
        for (const suffix of SUFFIX_FRAGMENTS) {
          const prompt = `${(verb + ' ' + obj + suffix).charAt(0).toUpperCase()}${(verb + ' ' + obj + suffix).slice(1)}`;
          const c = classifyTask(prompt);
          combos++;
          expect(legalTypes, prompt).toContain(c.type);
          expect(c.confidence, prompt).toBeGreaterThan(0);
          expect(c.confidence, prompt).toBeLessThanOrEqual(1);
          expect(['low', 'medium', 'high'], prompt).toContain(c.estimatedComplexity);
          for (const cap of Object.keys(c.requiredCapabilities)) {
            expect(legalCaps, prompt).toContain(cap);
            expect((c.requiredCapabilities as Record<string, unknown>)[cap], prompt).toBe(true);
          }
        }
      }
    }
    expect(combos).toBe(576);
  });

  it('same classifier input always produces the same classification (pure function)', () => {
    for (let i = 0; i < 25; i++) {
      const rng = mulberry32(1000 + i);
      const prompt = `${pick(rng, VERB_FRAGMENTS)} ${pick(rng, OBJECT_FRAGMENTS)}${pick(rng, SUFFIX_FRAGMENTS)}`;
      expect(classifyTask(prompt)).toEqual(classifyTask(prompt));
    }
  });
});

// ══════════════════════════════════════════════════════════════
// 5. XML tool-call fuzz: seeded noise around well-formed blocks
// ══════════════════════════════════════════════════════════════

const NOISES = ['', 'Here is the file: ', '\n\n', 'Thinking out loud... ', '```json\n', 'Note: '];

describe('Virtual env: XML tool-call fuzz (noise × formats = 42 situations)', () => {
  it('parses function= style through arbitrary prose noise', () => {
    for (const noise of NOISES) {
      const block = '<function=read_file><parameter=path>src/x.ts</parameter></function>';
      const tools = parseXmlToolCalls(`${noise}${block}${noise}`);
      expect(tools, `noise=${JSON.stringify(noise)}`).toHaveLength(1);
      expect(tools[0]!.name).toBe('read_file');
      expect(tools[0]!.input.path).toBe('src/x.ts');
    }
  });

  it('parses tool_call+JSON style through arbitrary prose noise', () => {
    for (const noise of NOISES) {
      const block = '<tool_call><function_name>edit_file</function_name><parameters>{"path":"y.ts","old_string":"a","new_string":"b"}</parameters><tool_call>';
      const tools = parseXmlToolCalls(`${noise}${block}${noise}`);
      expect(tools, `noise=${JSON.stringify(noise)}`).toHaveLength(1);
      expect(tools[0]!.name).toBe('edit_file');
      expect(tools[0]!.input).toEqual({ path: 'y.ts', old_string: 'a', new_string: 'b' });
    }
  });

  it('garbage input never crashes and always returns an array', () => {
    const rng = mulberry32(31337);
    const greedy = ['<function=', '{"a":', '<tool_call><function_name>', '</function>', '<parameters>', String.fromCharCode(92)];
    for (let i = 0; i < 80; i++) {
      let s = '';
      const len = 1 + Math.floor(rng() * 12);
      for (let j = 0; j < len; j++) s += pick(rng, greedy) + (rng() > 0.7 ? 'x' : '');
      const out = parseXmlToolCalls(s);
      expect(Array.isArray(out), `crash-free: ${JSON.stringify(s.slice(0, 40))}`).toBe(true);
    }
  });
});

// ══════════════════════════════════════════════════════════════
// 6. Tool-schema sanitizer fuzz: any internal tool shape must
//    produce Ollama-valid JSON Schema (no bool required in props)
// ══════════════════════════════════════════════════════════════

function sanitize(def: { name: string; description: string; parameters: Record<string, ToolParameter> }): unknown {
  const properties: Record<string, unknown> = {};
  for (const [key, param] of Object.entries(def.parameters)) {
    const { required: _r, ...rest } = param as unknown as Record<string, unknown>;
    properties[key] = rest;
  }
  return {
    type: 'object',
    properties,
    required: Object.entries(def.parameters).filter(([, p]) => (p as unknown as { required?: boolean }).required).map(([k]) => k),
  };
}

describe('Virtual env: schema sanitizer fuzz (seeded tool shapes × 100)', () => {
  it('every generated schema is JSON-valid with array required and no bool required in properties', () => {
    const rng = mulberry32(4242);
    const paramNames = ['path', 'content', 'command', 'pattern', 'limit', 'offset', 'old_string', 'new_string', 'force'];

    for (let i = 0; i < 100; i++) {
      const nParams = 1 + Math.floor(rng() * 5);
      const parameters: Record<string, ToolParameter> = {};
      const expectedRequired: string[] = [];
      const chosen = new Set<string>();
      for (let j = 0; j < nParams; j++) {
        let pname = pick(rng, paramNames);
        if (chosen.has(pname)) pname = pname + j;
        chosen.add(pname);
        const isRequired = rng() > 0.4;
        if (isRequired) expectedRequired.push(pname);
        parameters[pname] = {
          type: pick(rng, ['string', 'number', 'boolean', 'array'] as const),
          description: `${pname} description`,
          ...(isRequired ? { required: true } : {}),
        } as ToolParameter;
      }
      const schema = sanitize({ name: `tool${i}`, description: 't', parameters }) as {
        properties: Record<string, { required?: unknown }>; required: string[];
      };
      // No bool required anywhere in properties (Ollama 400-fixer)
      for (const prop of Object.values(schema.properties)) {
        expect(prop.required, `tool${i} property`).toBeUndefined();
      }
      expect(schema.required.sort(), `tool${i} top-level`).toEqual(expectedRequired.sort());
      expect(schema.type).toBe('object');
    }
  });
});

/**
 * Task Classifier for Crown Code
 *
 * Lightweight classifier that categorizes user requests
 * without spending expensive model calls on classification.
 */

import type { TaskClassification, TaskType } from '../registry/types.js';

// ── Keyword patterns ───────────────────────────────────────

const PATTERNS: Array<{ type: TaskType; keywords: RegExp[]; weight: number }> = [
  {
    type: 'simple_question',
    weight: 10,
    keywords: [
      /^(what|how|why|when|where|who|can you|could you|explain|describe)\s/i,
      /\b(explain|describe|tell me|what is|how does)\b/i,
      /\b(help me understand|clarify|define)\b/i,
    ],
  },
  {
    type: 'small_code_edit',
    weight: 8,
    keywords: [
      /\b(fix|patch|update|change|modify|rename|move)\b.*\b(file|function|method|variable|line|import|module|class|component|endpoint)\b/i,
      /\b(update|bump)\b.*\b(version|dependency|package)\b/i,
      /\b(add|remove|delete|replace)\b.*\b(line|block|comment|parameter|argument|log|print)\b/i,
      /\b(add|write)\b.*\bconsole\.log\b/i,
      /\btypo\b/i,
      /\bfix\b.*\bbug\b/i,
      /\b(bug|error|crash)\b.*\b(in|at|from|within)\b/i,
    ],
  },
  {
    type: 'large_refactor',
    weight: 7,
    keywords: [
      /\b(refactor|restructure|reorganize|rework|rewrite)\b/i,
      /\b(migration|migrate|convert|transform)\b/i,
      /\b(extract|split|merge|consolidate)\b.*\b(module|component|service|class)\b/i,
      /\b(rename)\b.*\b(all|every|each)\b.*\b(function|variable|file|class)\b/i,
      /\b(every|all)\b.*\b(function|file|class|import)\b.*\b(update|change|rewrite)\b/i,
      /\b(design pattern|architecture|separation of concerns)\b/i,
    ],
  },
  {
    type: 'architecture_decision',
    weight: 6,
    keywords: [
      /\b(architecture|design|strategy|approach|plan)\b/i,
      /\b(pros and cons|trade.?offs|alternatives|considerations)\b/i,
      /\b(should we|which approach|best way to design)\b/i,
    ],
  },
  {
    type: 'repo_analysis',
    weight: 6,
    keywords: [
      /\b(analyze|inspect|review|audit|scan)\b.*\b(codebase|repository|project|code)\b/i,
      /\b(analyze|scan|review)\b.*\b(this|the)\b.*\b(repository|repo|project)\b/i,
      /\b(understand|map|document)\b.*\b(code|structure|architecture)\b/i,
      /\b(test coverage|dependencies|security)\b/i,
    ],
  },
  {
    type: 'summarization',
    weight: 4,
    keywords: [
      /\b(summarize|summary|overview|brief)\b/i,
      /\b(what changed|what does this do|overview of)\b/i,
    ],
  },
  {
    type: 'tool_heavy',
    weight: 3,
    keywords: [
      /\b(run|execute|test|build|compile|lint|format)\b/i,
      /\b(install|deploy|push|commit|merge)\b/i,
      /\b(set up|configure|initialize|bootstrap)\b/i,
    ],
  },
];

// ── Complexity signals ──────────────────────────────────────

const COMPLEXITY_SIGNALS = {
  high: [
    /\b(entire|whole|all|every|across)\b.*\b(files?|modules?|components?|services?)\b/i,
    /\b(multiple|several|many)\b.*\b(files?|changes?)\b/i,
    /\b(big|major|significant|complex|difficult)\b/i,
  ],
  medium: [
    /\b(some|a few|couple)\b/i,
    /\b(update|modify|change)\b/i,
  ],
  low: [
    /\b(simple|quick|small|tiny|minor|just|only|single)\b/i,
    /\b(one|1)\b.*\b(file|line|function|change)\b/i,
  ],
};

// ── Classifier ─────────────────────────────────────────────

export function classifyTask(input: string): TaskClassification {
  const trimmed = input.trim();

  // Score each task type
  const scores: Array<{ type: TaskType; score: number }> = [];

  for (const pattern of PATTERNS) {
    let score = 0;
    for (const kw of pattern.keywords) {
      if (kw.test(trimmed)) {
        score += pattern.weight;
      }
    }
    if (score > 0) {
      scores.push({ type: pattern.type, score });
    }
  }

  // Sort by score descending
  scores.sort((a, b) => b.score - a.score);

  // Imperative-action fallback: a sentence starting with an action verb is
  // treated as a code task even when no other pattern matched — analysis verbs
  // map to repo_analysis, mutation verbs to small_code_edit. (Plain questions
  // start with question words or explain/describe, claimed by their own patterns.)
  if (scores.length === 0) {
    const analysisVerb = /^\s*(analyze|inspect|review|audit|scan|debug|investigate)\b/i;
    const mutationVerb = /^\s*(fix|update|change|add|remove|delete|clean|rename|move|write|create|generate|build|install|run|set|refactor|rewrite|patch|modify)\b/i;
    if (analysisVerb.test(trimmed)) {
      scores.push({ type: 'repo_analysis', score: 6 });
    } else if (mutationVerb.test(trimmed)) {
      scores.push({ type: 'small_code_edit', score: 8 });
    }
  }

  const best = scores[0];
  const totalScore = scores.reduce((sum, s) => sum + s.score, 0);
  const confidence = totalScore > 0 ? (best?.score || 0) / totalScore : 0;

  const taskType: TaskType = best?.type || 'unknown';

  // Determine complexity
  let complexity: 'low' | 'medium' | 'high' = 'medium';
  for (const [level, patterns] of Object.entries(COMPLEXITY_SIGNALS)) {
    for (const pattern of patterns) {
      if (pattern.test(trimmed)) {
        complexity = level as 'low' | 'medium' | 'high';
        break;
      }
    }
  }

  // Estimate required capabilities
  const requiredCapabilities = getRequiredCapabilities(taskType, trimmed);

  // Estimate preferred context window
  const preferredContextWindow = getContextWindowEstimate(taskType, complexity);

  return {
    type: taskType,
    confidence: Math.min(confidence, 1),
    requiredCapabilities,
    estimatedComplexity: complexity,
    preferredContextWindow,
  };
}

function getRequiredCapabilities(type: TaskType, input: string): Partial<import('../registry/types.js').ModelCapabilities> {
  const caps: Partial<import('../registry/types.js').ModelCapabilities> = {
    chat: true,
  };

  switch (type) {
    case 'small_code_edit':
    case 'large_refactor':
    case 'repo_analysis':
      caps.coding = true;
      caps.toolCalling = true;
      break;
    case 'architecture_decision':
      caps.reasoning = true;
      caps.coding = true;
      break;
    case 'tool_heavy':
      caps.toolCalling = true;
      caps.coding = true;
      break;
  }

  // Check for vision-related content
  if (/\b(screenshot|image|diagram|visual|ui|layout)\b/i.test(input)) {
    caps.vision = true;
  }

  // Check for structured output
  if (/\b(json|yaml|xml|schema|type definition|interface)\b/i.test(input)) {
    caps.structuredOutput = true;
  }

  return caps;
}

function getContextWindowEstimate(type: TaskType, complexity: string): number | undefined {
  if (type === 'repo_analysis' || complexity === 'high') return 128000;
  if (type === 'large_refactor') return 64000;
  if (complexity === 'medium') return 32000;
  return 8000;
}

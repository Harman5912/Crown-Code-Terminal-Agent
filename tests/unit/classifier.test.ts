import { describe, it, expect } from 'vitest';
import { classifyTask } from '../../src/providers/classifier/index.js';

describe('Task Classifier', () => {
  it('should classify simple questions', () => {
    const result = classifyTask('What does this function do?');
    expect(result.type).toBe('simple_question');
    expect(result.confidence).toBeGreaterThan(0.3);
  });

  it('should classify small code edits', () => {
    const result = classifyTask('Fix the bug in login.ts');
    expect(result.type).toBe('small_code_edit');
    expect(result.requiredCapabilities.coding).toBe(true);
  });

  it('should classify large refactors', () => {
    const result = classifyTask('Refactor the authentication module to use JWT');
    expect(result.type).toBe('large_refactor');
    expect(result.estimatedComplexity).toMatch(/medium|high/);
  });

  it('should classify architecture decisions', () => {
    const result = classifyTask('What architecture should we use for the new microservice?');
    expect(result.type).toBe('architecture_decision');
    expect(result.requiredCapabilities.reasoning).toBe(true);
  });

  it('should classify repo analysis', () => {
    const result = classifyTask('Analyze the codebase for security vulnerabilities');
    expect(result.type).toBe('repo_analysis');
    expect(result.preferredContextWindow).toBeGreaterThanOrEqual(64000);
  });

  it('should classify tool-heavy tasks', () => {
    const result = classifyTask('Run the test suite and fix any failures');
    expect(result.type).toBe('tool_heavy');
    expect(result.requiredCapabilities.toolCalling).toBe(true);
  });

  it('should classify summarization', () => {
    const result = classifyTask('Summarize what changed in the last commit');
    expect(result.type).toBe('summarization');
  });

  it('should detect high complexity', () => {
    const result = classifyTask('Refactor the entire codebase across all modules and services');
    expect(result.estimatedComplexity).toBe('high');
  });

  it('should detect low complexity', () => {
    const result = classifyTask('Quick fix: change the variable name');
    expect(result.estimatedComplexity).toBe('low');
  });

  it('should return unknown for unrecognizable input', () => {
    const result = classifyTask('asdfghjkl');
    expect(result.type).toBe('unknown');
  });
});

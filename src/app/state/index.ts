/**
 * Application state management using Zustand
 */

import { create } from 'zustand';
import type {
  Message,
  AgentState,
  Plan,
  ContextInfo,
  GitStatus,
  ToolCall,
  AppConfig,
} from '../../utils/types.js';
import type { ProviderRegistry } from '../../providers/registry/ProviderRegistry.js';
import type { CrownRouter } from '../../providers/router/index.js';
import type { KeyManager } from '../../providers/keys/KeyManager.js';
import type { RoutingMode, PrivacyMode, BudgetMode, TaskClassification, RouteSelection } from '../../providers/registry/types.js';

export interface AppState {
  // Agent
  agentState: AgentState;
  setAgentState: (state: AgentState) => void;

  // Messages
  messages: Message[];
  addMessage: (message: Message) => void;
  updateMessage: (id: string, updates: Partial<Message>) => void;
  clearMessages: () => void;

  // Current tool calls
  activeToolCalls: ToolCall[];
  addToolCall: (call: ToolCall) => void;
  updateToolCall: (id: string, updates: Partial<ToolCall>) => void;

  // Plan
  plan: Plan | null;
  setPlan: (plan: Plan | null) => void;
  updatePlanStep: (stepId: string, updates: Partial<Plan['steps'][0]>) => void;

  // Context
  context: ContextInfo;
  updateContext: (updates: Partial<ContextInfo>) => void;

  // Git
  gitStatus: GitStatus | null;
  setGitStatus: (status: GitStatus | null) => void;

  // Config
  config: AppConfig;
  updateConfig: (updates: Partial<AppConfig>) => void;

  // UI
  showCommandPalette: boolean;
  toggleCommandPalette: () => void;
  compactMode: boolean;
  toggleCompactMode: () => void;
  verbose: boolean;
  toggleVerbose: () => void;

  // Working directory
  workingDir: string;
  setWorkingDir: (dir: string) => void;

  // Permission prompt
  pendingPermission: {
    toolCall: ToolCall;
    resolve: (allow: boolean) => void;
  } | null;
  setPendingPermission: (
    permission: {
      toolCall: ToolCall;
      resolve: (allow: boolean) => void;
    } | null
  ) => void;

  // History
  history: string[];
  addToHistory: (input: string) => void;

  // Model Orchestration
  registry: ProviderRegistry | null;
  setRegistry: (registry: ProviderRegistry) => void;
  router: CrownRouter | null;
  setRouter: (router: CrownRouter) => void;
  keyManager: KeyManager | null;
  setKeyManager: (km: KeyManager) => void;

  // Routing state
  routingMode: RoutingMode;
  setRoutingMode: (mode: RoutingMode) => void;
  privacyMode: PrivacyMode;
  setPrivacyMode: (mode: PrivacyMode) => void;
  budgetMode: BudgetMode;
  setBudgetMode: (mode: BudgetMode) => void;

  // Last routing info
  lastClassification: TaskClassification | null;
  setLastClassification: (c: TaskClassification | null) => void;
  lastRoute: RouteSelection | null;
  setLastRoute: (r: RouteSelection | null) => void;
}

export const useAppStore = create<AppState>((set) => ({
  // Agent
  agentState: 'idle',
  setAgentState: (agentState) => set({ agentState }),

  // Messages
  messages: [],
  addMessage: (message) =>
    set((state) => ({ messages: [...state.messages, message] })),
  updateMessage: (id, updates) =>
    set((state) => ({
      messages: state.messages.map((m) =>
        m.id === id ? { ...m, ...updates } : m
      ),
    })),
  clearMessages: () => set({ messages: [] }),

  // Tool calls
  activeToolCalls: [],
  addToolCall: (call) =>
    set((state) => ({ activeToolCalls: [...state.activeToolCalls, call] })),
  updateToolCall: (id, updates) =>
    set((state) => ({
      activeToolCalls: state.activeToolCalls.map((tc) =>
        tc.id === id ? { ...tc, ...updates } : tc
      ),
    })),

  // Plan
  plan: null,
  setPlan: (plan) => set({ plan }),
  updatePlanStep: (stepId, updates) =>
    set((state) => {
      if (!state.plan) return {};
      return {
        plan: {
          ...state.plan,
          steps: state.plan.steps.map((s) =>
            s.id === stepId ? { ...s, ...updates } : s
          ),
        },
      };
    }),

  // Context
  context: {
    files: 0,
    tokens: 0,
    maxTokens: 128000,
    messages: 0,
    repository: '',
    branch: '',
    workingDir: process.cwd(),
  },
  updateContext: (updates) =>
    set((state) => ({ context: { ...state.context, ...updates } })),

  // Git
  gitStatus: null,
  setGitStatus: (gitStatus) => set({ gitStatus }),

  // Config
  config: {
    model: { provider: 'anthropic', name: 'default', maxTokens: 8192 },
    permissions: { shell: 'ask', filesystem: 'ask', dangerous: 'ask' },
    ui: { animations: true, compactMode: false, verbose: false },
  },
  updateConfig: (updates) =>
    set((state) => ({
      config: {
        ...state.config,
        ...updates,
        model: { ...state.config.model, ...(updates.model || {}) },
        permissions: {
          ...state.config.permissions,
          ...(updates.permissions || {}),
        },
        ui: { ...state.config.ui, ...(updates.ui || {}) },
      },
    })),

  // UI
  showCommandPalette: false,
  toggleCommandPalette: () =>
    set((state) => ({ showCommandPalette: !state.showCommandPalette })),
  compactMode: false,
  toggleCompactMode: () =>
    set((state) => ({ compactMode: !state.compactMode })),
  verbose: false,
  toggleVerbose: () => set((state) => ({ verbose: !state.verbose })),

  // Working directory
  workingDir: process.cwd(),
  setWorkingDir: (workingDir) => set({ workingDir }),

  // Permissions
  pendingPermission: null,
  setPendingPermission: (pendingPermission) => set({ pendingPermission }),

  // History
  history: [],
  addToHistory: (input) =>
    set((state) => ({ history: [...state.history, input].slice(-100) })),

  // Model Orchestration
  registry: null,
  setRegistry: (registry) => set({ registry }),
  router: null,
  setRouter: (router) => set({ router }),
  keyManager: null,
  setKeyManager: (keyManager) => set({ keyManager }),

  // Routing state
  routingMode: 'auto',
  setRoutingMode: (routingMode) => set({ routingMode }),
  privacyMode: 'any',
  setPrivacyMode: (privacyMode) => set({ privacyMode }),
  budgetMode: 'balanced',
  setBudgetMode: (budgetMode) => set({ budgetMode }),

  // Last routing info
  lastClassification: null,
  setLastClassification: (lastClassification) => set({ lastClassification }),
  lastRoute: null,
  setLastRoute: (lastRoute) => set({ lastRoute }),
}));

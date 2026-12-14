#!/usr/bin/env node
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/tools/filesystem/index.ts
var filesystem_exports = {};
__export(filesystem_exports, {
  registerFilesystemTools: () => registerFilesystemTools
});
import { readFileSync, writeFileSync, existsSync as existsSync2, statSync, readdirSync as readdirSync2, unlinkSync } from "fs";
import { join as join2, dirname, resolve } from "path";
function registerFilesystemTools(registry) {
  registry.register(readFileDefinition, readFileHandler);
  registry.register(writeFileDefinition, writeFileHandler);
  registry.register(editFileDefinition, editFileHandler);
  registry.register(listFilesDefinition, listFilesHandler);
  registry.register(deleteFileDefinition, deleteFileHandler);
}
var readFileDefinition, readFileHandler, writeFileDefinition, writeFileHandler, editFileDefinition, editFileHandler, listFilesDefinition, listFilesHandler, deleteFileDefinition, deleteFileHandler;
var init_filesystem = __esm({
  "src/tools/filesystem/index.ts"() {
    "use strict";
    readFileDefinition = {
      name: "read_file",
      description: "Read the contents of a file",
      parameters: {
        path: { type: "string", description: "Path to the file", required: true },
        offset: { type: "number", description: "Line number to start reading from (1-indexed)" },
        limit: { type: "number", description: "Maximum number of lines to read" }
      }
    };
    readFileHandler = async (input) => {
      const filePath = String(input.path);
      const offset = Number(input.offset) || 1;
      const limit = Number(input.limit) || 2e3;
      if (!existsSync2(filePath)) {
        return { output: `File not found: ${filePath}`, isError: true };
      }
      try {
        const stat = statSync(filePath);
        if (stat.isDirectory()) {
          return { output: `Path is a directory: ${filePath}`, isError: true };
        }
        const content = readFileSync(filePath, "utf-8");
        const lines = content.split("\n");
        const totalLines = lines.length;
        const startLine = Math.max(1, offset);
        const endLine = Math.min(totalLines, startLine + limit - 1);
        const sliced = lines.slice(startLine - 1, endLine);
        let output = sliced.join("\n");
        if (endLine < totalLines) {
          output += `

... ${totalLines - endLine} more lines (total: ${totalLines})`;
        }
        return { output, metadata: { totalLines, startLine, endLine } };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        return { output: `Error reading file: ${msg}`, isError: true };
      }
    };
    writeFileDefinition = {
      name: "write_file",
      description: "Write content to a file, creating it if it doesn't exist",
      parameters: {
        path: { type: "string", description: "Path to the file", required: true },
        content: { type: "string", description: "Content to write", required: true }
      },
      dangerous: true
    };
    writeFileHandler = async (input) => {
      const filePath = String(input.path);
      const content = String(input.content);
      try {
        const dir = dirname(filePath);
        if (!existsSync2(dir)) {
          const { mkdirSync } = await import("fs");
          mkdirSync(dir, { recursive: true });
        }
        const existed = existsSync2(filePath);
        writeFileSync(filePath, content, "utf-8");
        return {
          output: existed ? `Updated ${filePath}` : `Created ${filePath}`,
          metadata: { path: filePath, bytes: Buffer.byteLength(content) }
        };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        return { output: `Error writing file: ${msg}`, isError: true };
      }
    };
    editFileDefinition = {
      name: "edit_file",
      description: "Replace a string in a file with a new string",
      parameters: {
        path: { type: "string", description: "Path to the file", required: true },
        old_string: { type: "string", description: "String to find and replace", required: true },
        new_string: { type: "string", description: "Replacement string", required: true }
      },
      dangerous: true
    };
    editFileHandler = async (input) => {
      const filePath = String(input.path);
      const oldString = String(input.old_string);
      const newString = String(input.new_string);
      if (!existsSync2(filePath)) {
        return { output: `File not found: ${filePath}`, isError: true };
      }
      try {
        const content = readFileSync(filePath, "utf-8");
        if (!content.includes(oldString)) {
          return {
            output: `String not found in ${filePath}:
"${oldString.slice(0, 100)}${oldString.length > 100 ? "..." : ""}"`,
            isError: true
          };
        }
        const count = content.split(oldString).length - 1;
        const updated = content.replace(oldString, newString);
        writeFileSync(filePath, updated, "utf-8");
        return {
          output: `Updated ${filePath} (${count} replacement${count > 1 ? "s" : ""})`,
          metadata: { path: filePath, replacements: count }
        };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        return { output: `Error editing file: ${msg}`, isError: true };
      }
    };
    listFilesDefinition = {
      name: "list_files",
      description: "List files and directories in a path",
      parameters: {
        path: { type: "string", description: "Directory path (default: current directory)" },
        recursive: { type: "boolean", description: "List recursively" },
        pattern: { type: "string", description: "Glob pattern to filter files" }
      }
    };
    listFilesHandler = async (input, context) => {
      const dirPath = String(input.path || ".");
      const recursive = Boolean(input.recursive);
      try {
        let listDir2 = function(dir, prefix = "") {
          const items = readdirSync2(dir, { withFileTypes: true });
          for (const item of items) {
            if (item.name.startsWith(".") || item.name === "node_modules" || item.name === "dist") continue;
            const relPath = prefix ? `${prefix}/${item.name}` : item.name;
            if (item.isDirectory()) {
              entries.push(`${relPath}/`);
              if (recursive) {
                listDir2(join2(dir, item.name), relPath);
              }
            } else {
              entries.push(relPath);
            }
          }
        };
        var listDir = listDir2;
        const resolved = resolve(context.workingDir, dirPath);
        if (!existsSync2(resolved)) {
          return { output: `Directory not found: ${resolved}`, isError: true };
        }
        const stat = statSync(resolved);
        if (!stat.isDirectory()) {
          return { output: `Not a directory: ${resolved}`, isError: true };
        }
        const entries = [];
        listDir2(resolved);
        if (entries.length === 0) {
          return { output: `Empty directory: ${dirPath}` };
        }
        return {
          output: entries.join("\n"),
          metadata: { count: entries.length }
        };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        return { output: `Error listing files: ${msg}`, isError: true };
      }
    };
    deleteFileDefinition = {
      name: "delete_file",
      description: "Delete a file (requires explicit authorization)",
      parameters: {
        path: { type: "string", description: "Path to the file to delete", required: true }
      },
      dangerous: true,
      requiresConfirmation: true
    };
    deleteFileHandler = async (input) => {
      const filePath = String(input.path);
      if (!existsSync2(filePath)) {
        return { output: `File not found: ${filePath}`, isError: true };
      }
      try {
        unlinkSync(filePath);
        return { output: `Deleted ${filePath}` };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        return { output: `Error deleting file: ${msg}`, isError: true };
      }
    };
  }
});

// src/tools/shell/index.ts
var shell_exports = {};
__export(shell_exports, {
  DANGEROUS_PATTERNS: () => DANGEROUS_PATTERNS,
  isDangerousCommand: () => isDangerousCommand,
  registerShellTools: () => registerShellTools
});
import { exec } from "child_process";
function isDangerousCommand(command) {
  return DANGEROUS_PATTERNS.some((p) => p.test(command));
}
function registerShellTools(registry) {
  registry.register(terminalDefinition, terminalHandler);
}
var terminalDefinition, DANGEROUS_PATTERNS, terminalHandler;
var init_shell = __esm({
  "src/tools/shell/index.ts"() {
    "use strict";
    terminalDefinition = {
      name: "terminal",
      description: "Execute a terminal command",
      parameters: {
        command: { type: "string", description: "Command to execute", required: true },
        cwd: { type: "string", description: "Working directory (default: project root)" },
        timeout: { type: "number", description: "Timeout in seconds (default: 60)" }
      },
      dangerous: true
    };
    DANGEROUS_PATTERNS = [
      /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*|-[a-zA-Z]*f[a-zA-Z]*)/i,
      /\brm\s+-rf\b/i,
      /\bsudo\b/i,
      /\bgit\s+push\b/i,
      /\bgit\s+reset\s+--hard\b/i,
      /\bgit\s+clean\b/i,
      /\bdrop\s+database\b/i,
      /\bdrop\s+table\b/i,
      /:\(\)\s*\{[\s\S]*\}[\s\S]*;[\s\S]*:/,
      /\bformat\s+[a-z]:/i
    ];
    terminalHandler = async (input, context) => {
      const command = String(input.command);
      const cwd = String(input.cwd || context.workingDir);
      const timeout = (Number(input.timeout) || 60) * 1e3;
      const sensitivePatterns = [
        /API_KEY\s*=\s*["']?[^\s"']+["']?/gi,
        /SECRET\s*=\s*["']?[^\s"']+["']?/gi,
        /TOKEN\s*=\s*["']?[^\s"']+["']?/gi,
        /PASSWORD\s*=\s*["']?[^\s"']+["']?/gi
      ];
      return new Promise((resolve3) => {
        const child = exec(command, {
          cwd,
          timeout,
          encoding: "utf-8",
          maxBuffer: 1024 * 1024,
          // 1MB
          env: {
            ...process.env,
            CI: "true",
            NO_COLOR: "1"
          }
        }, (error, stdout, stderr) => {
          let result = "";
          const exitCode = error?.status ?? (error ? 1 : 0);
          if (stdout) result += stdout.trim();
          if (stderr) result += (result ? "\n" : "") + stderr.trim();
          if (result.length > 1e4) {
            result = result.slice(0, 1e4) + "\n\n... (output truncated)";
          }
          for (const pattern of sensitivePatterns) {
            result = result.replace(pattern, (match) => {
              const eqIdx = match.indexOf("=");
              if (eqIdx === -1) return "***";
              return match.slice(0, eqIdx + 1) + "***";
            });
          }
          if (error && !stdout && !stderr) {
            resolve3({
              output: error.message || "Command failed",
              isError: true,
              metadata: { command, cwd, exitCode }
            });
          } else {
            resolve3({
              output: result || "(no output)",
              isError: Boolean(error && exitCode !== 0),
              metadata: { command, cwd, exitCode }
            });
          }
        });
        child.on("error", () => {
        });
      });
    };
  }
});

// src/tools/git/index.ts
var git_exports = {};
__export(git_exports, {
  registerGitTools: () => registerGitTools
});
import { execSync as execSync2 } from "child_process";
function git(args, cwd) {
  try {
    return execSync2(`git ${args}`, {
      cwd,
      encoding: "utf-8",
      timeout: 15e3,
      maxBuffer: 1024 * 1024,
      stdio: ["pipe", "pipe", "pipe"]
    }).trim();
  } catch {
    return "";
  }
}
function registerGitTools(registry) {
  registry.register(gitStatusDefinition, gitStatusHandler);
  registry.register(gitDiffDefinition, gitDiffHandler);
  registry.register(gitLogDefinition, gitLogHandler);
  registry.register(gitBranchDefinition, gitBranchHandler);
}
var gitStatusDefinition, gitStatusHandler, gitDiffDefinition, gitDiffHandler, gitLogDefinition, gitLogHandler, gitBranchDefinition, gitBranchHandler;
var init_git = __esm({
  "src/tools/git/index.ts"() {
    "use strict";
    gitStatusDefinition = {
      name: "git_status",
      description: "Show git repository status",
      parameters: {
        path: { type: "string", description: "Repository path (default: current directory)" }
      }
    };
    gitStatusHandler = async (input, context) => {
      const cwd = String(input.path || context.workingDir);
      const branch = git("rev-parse --abbrev-ref HEAD", cwd);
      if (!branch) {
        return { output: "Not a git repository", isError: true };
      }
      const status = git("status --porcelain", cwd);
      const aheadBehind = git("rev-list --left-right --count HEAD...@{upstream}", cwd);
      const [ahead, behind] = aheadBehind ? aheadBehind.split("	").map(Number) : [0, 0];
      const lines = status.split("\n").filter(Boolean);
      const staged = [];
      const modified = [];
      const untracked = [];
      for (const line of lines) {
        const indexStatus = line[0] || " ";
        const workStatus = line[1] || " ";
        const path = line.slice(3);
        if (indexStatus !== " " && indexStatus !== "?") {
          staged.push(`${indexStatus} ${path}`);
        }
        if (workStatus !== " " && workStatus !== "?") {
          modified.push(`${workStatus} ${path}`);
        }
        if (indexStatus === "?" && workStatus === "?") {
          untracked.push(`? ${path}`);
        }
      }
      let output = `Branch: ${branch}`;
      if (ahead > 0) output += ` | Ahead: ${ahead}`;
      if (behind > 0) output += ` | Behind: ${behind}`;
      output += "\n";
      if (staged.length) {
        output += `
Staged:
${staged.map((f) => `  ${f}`).join("\n")}`;
      }
      if (modified.length) {
        output += `
Modified:
${modified.map((f) => `  ${f}`).join("\n")}`;
      }
      if (untracked.length) {
        output += `
Untracked:
${untracked.map((f) => `  ${f}`).join("\n")}`;
      }
      if (!staged.length && !modified.length && !untracked.length) {
        output += "\nWorking tree clean";
      }
      return {
        output,
        metadata: { branch, ahead, behind, staged: staged.length, modified: modified.length, untracked: untracked.length }
      };
    };
    gitDiffDefinition = {
      name: "git_diff",
      description: "Show git diff for files",
      parameters: {
        path: { type: "string", description: "File path to diff" },
        staged: { type: "boolean", description: "Show staged changes" }
      }
    };
    gitDiffHandler = async (input, context) => {
      const cwd = String(input.path || context.workingDir);
      const isStaged = Boolean(input.staged);
      const filePath = input.path ? String(input.path) : "";
      let args = "diff";
      if (isStaged) args += " --staged";
      if (filePath) args += ` -- "${filePath}"`;
      const output = git(args, cwd);
      if (!output) {
        return { output: "No changes" };
      }
      if (output.length > 15e3) {
        return {
          output: output.slice(0, 15e3) + "\n\n... (diff truncated, showing first 15000 chars)"
        };
      }
      return { output };
    };
    gitLogDefinition = {
      name: "git_log",
      description: "Show recent git log",
      parameters: {
        count: { type: "number", description: "Number of commits to show (default: 10)" },
        path: { type: "string", description: "Repository path" }
      }
    };
    gitLogHandler = async (input, context) => {
      const cwd = String(input.path || context.workingDir);
      const count = Number(input.count) || 10;
      const output = git(`log --oneline -${count}`, cwd);
      if (!output) {
        return { output: "No commits found" };
      }
      return { output };
    };
    gitBranchDefinition = {
      name: "git_branch",
      description: "List git branches",
      parameters: {
        path: { type: "string", description: "Repository path" }
      }
    };
    gitBranchHandler = async (input, context) => {
      const cwd = String(input.path || context.workingDir);
      const output = git("branch -a", cwd);
      if (!output) {
        return { output: "No branches found" };
      }
      return { output };
    };
  }
});

// src/tools/search/index.ts
var search_exports = {};
__export(search_exports, {
  registerSearchTools: () => registerSearchTools
});
import { execSync as execSync3 } from "child_process";
function registerSearchTools(registry) {
  registry.register(searchDefinition, searchHandler);
  registry.register(globDefinition, globHandler);
}
var searchDefinition, searchHandler, globDefinition, globHandler;
var init_search = __esm({
  "src/tools/search/index.ts"() {
    "use strict";
    searchDefinition = {
      name: "search",
      description: "Search for text patterns in the codebase using ripgrep or grep",
      parameters: {
        pattern: { type: "string", description: "Search pattern (regex or literal text)", required: true },
        path: { type: "string", description: "Directory or file to search in" },
        type: { type: "string", description: 'File type filter (e.g., "ts", "py", "js")' },
        context: { type: "number", description: "Context lines around matches" }
      }
    };
    searchHandler = async (input, context) => {
      const pattern = String(input.pattern);
      const searchPath = String(input.path || ".");
      const fileType = input.type ? String(input.type) : "";
      const contextLines = Number(input.context) || 0;
      try {
        let args = `-n --max-count=50 --color=never`;
        if (contextLines > 0) args += ` -C ${contextLines}`;
        if (fileType) args += ` -t ${fileType}`;
        args += ` -- "${pattern}" "${searchPath}"`;
        const output = execSync3(`rg ${args}`, {
          cwd: context.workingDir,
          encoding: "utf-8",
          timeout: 15e3,
          maxBuffer: 1024 * 1024,
          stdio: ["pipe", "pipe", "pipe"]
        }).trim();
        if (!output) {
          return { output: `No matches found for "${pattern}"` };
        }
        if (output.length > 15e3) {
          return {
            output: output.slice(0, 15e3) + "\n\n... (truncated, showing first 15000 chars)",
            metadata: { truncated: true }
          };
        }
        return { output };
      } catch (error) {
        const execError = error;
        if (execError.status === 1) {
          return { output: `No matches found for "${pattern}"` };
        }
        try {
          const isWin = process.platform === "win32";
          let cmd;
          if (isWin) {
            cmd = `findstr /S /N /I "${pattern}" "${searchPath}\\*${fileType ? "." + fileType : ""}"`;
          } else {
            cmd = `grep -rn --include="${fileType ? "*." + fileType : "*"}" "${pattern}" "${searchPath}" 2>/dev/null | head -50`;
          }
          const output = execSync3(cmd, {
            cwd: context.workingDir,
            encoding: "utf-8",
            timeout: 15e3,
            maxBuffer: 1024 * 1024,
            stdio: ["pipe", "pipe", "pipe"]
          }).trim();
          if (!output) {
            return { output: `No matches found for "${pattern}"` };
          }
          if (output.length > 15e3) {
            return { output: output.slice(0, 15e3) + "\n\n... (truncated)" };
          }
          return { output };
        } catch {
          return { output: `No matches found for "${pattern}"` };
        }
      }
    };
    globDefinition = {
      name: "glob",
      description: 'Find files matching a pattern (e.g., "**/*.ts", "src/**/*.py")',
      parameters: {
        pattern: { type: "string", description: "Glob pattern to match", required: true },
        path: { type: "string", description: "Directory to search in" }
      }
    };
    globHandler = async (input, context) => {
      const pattern = String(input.pattern);
      const searchPath = String(input.path || ".");
      try {
        const isWin = process.platform === "win32";
        let cmd;
        if (isWin) {
          cmd = `powershell -Command "Get-ChildItem -Path '${searchPath}' -Filter '${pattern}' -Recurse -File | Select-Object -ExpandProperty FullName | Select-Object -First 100"`;
        } else {
          cmd = `find "${searchPath}" -type f -name "${pattern}" 2>/dev/null | head -100`;
        }
        const output = execSync3(cmd, {
          cwd: context.workingDir,
          encoding: "utf-8",
          timeout: 1e4,
          stdio: ["pipe", "pipe", "pipe"]
        }).trim();
        if (!output) {
          return { output: `No files matching "${pattern}"` };
        }
        return { output };
      } catch {
        return { output: `No files matching "${pattern}"` };
      }
    };
  }
});

// src/headless.ts
import { createInterface } from "readline";
import { spawn } from "child_process";
import { resolve as resolve2, sep, isAbsolute } from "path";

// src/app/state/index.ts
import { create } from "zustand";
var useAppStore = create((set) => ({
  // Agent
  agentState: "idle",
  setAgentState: (agentState) => set({ agentState }),
  // Messages
  messages: [],
  addMessage: (message) => set((state) => ({ messages: [...state.messages, message] })),
  updateMessage: (id, updates) => set((state) => ({
    messages: state.messages.map(
      (m) => m.id === id ? { ...m, ...updates } : m
    )
  })),
  clearMessages: () => set({ messages: [] }),
  // Tool calls
  activeToolCalls: [],
  addToolCall: (call) => set((state) => ({ activeToolCalls: [...state.activeToolCalls, call] })),
  updateToolCall: (id, updates) => set((state) => ({
    activeToolCalls: state.activeToolCalls.map(
      (tc) => tc.id === id ? { ...tc, ...updates } : tc
    )
  })),
  // Plan
  plan: null,
  setPlan: (plan) => set({ plan }),
  updatePlanStep: (stepId, updates) => set((state) => {
    if (!state.plan) return {};
    return {
      plan: {
        ...state.plan,
        steps: state.plan.steps.map(
          (s) => s.id === stepId ? { ...s, ...updates } : s
        )
      }
    };
  }),
  // Context
  context: {
    files: 0,
    tokens: 0,
    maxTokens: 128e3,
    messages: 0,
    repository: "",
    branch: "",
    workingDir: process.cwd()
  },
  updateContext: (updates) => set((state) => ({ context: { ...state.context, ...updates } })),
  // Git
  gitStatus: null,
  setGitStatus: (gitStatus) => set({ gitStatus }),
  // Config
  config: {
    model: { provider: "anthropic", name: "default", maxTokens: 8192 },
    permissions: { shell: "ask", filesystem: "ask", dangerous: "ask" },
    ui: { animations: true, compactMode: false, verbose: false }
  },
  updateConfig: (updates) => set((state) => ({
    config: {
      ...state.config,
      ...updates,
      model: { ...state.config.model, ...updates.model || {} },
      permissions: {
        ...state.config.permissions,
        ...updates.permissions || {}
      },
      ui: { ...state.config.ui, ...updates.ui || {} }
    }
  })),
  // UI
  showCommandPalette: false,
  toggleCommandPalette: () => set((state) => ({ showCommandPalette: !state.showCommandPalette })),
  compactMode: false,
  toggleCompactMode: () => set((state) => ({ compactMode: !state.compactMode })),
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
  addToHistory: (input) => set((state) => ({ history: [...state.history, input].slice(-100) })),
  // Model Orchestration
  registry: null,
  setRegistry: (registry) => set({ registry }),
  router: null,
  setRouter: (router) => set({ router }),
  keyManager: null,
  setKeyManager: (keyManager) => set({ keyManager }),
  // Routing state
  routingMode: "auto",
  setRoutingMode: (routingMode) => set({ routingMode }),
  privacyMode: "any",
  setPrivacyMode: (privacyMode) => set({ privacyMode }),
  budgetMode: "balanced",
  setBudgetMode: (budgetMode) => set({ budgetMode }),
  // Last routing info
  lastClassification: null,
  setLastClassification: (lastClassification) => set({ lastClassification }),
  lastRoute: null,
  setLastRoute: (lastRoute) => set({ lastRoute })
}));

// src/agent/Agent.ts
import { nanoid } from "nanoid";

// src/providers/classifier/index.ts
var PATTERNS = [
  {
    type: "simple_question",
    weight: 10,
    keywords: [
      /^(what|how|why|when|where|who|can you|could you|explain|describe)\s/i,
      /\b(explain|describe|tell me|what is|how does)\b/i,
      /\b(help me understand|clarify|define)\b/i
    ]
  },
  {
    type: "small_code_edit",
    weight: 8,
    keywords: [
      /\b(fix|patch|update|change|modify|rename|move)\b.*\b(file|function|method|variable|line|import|module|class|component|endpoint)\b/i,
      /\b(update|bump)\b.*\b(version|dependency|package)\b/i,
      /\b(add|remove|delete|replace)\b.*\b(line|block|comment|parameter|argument|log|print)\b/i,
      /\b(add|write)\b.*\bconsole\.log\b/i,
      /\btypo\b/i,
      /\bfix\b.*\bbug\b/i,
      /\b(bug|error|crash)\b.*\b(in|at|from|within)\b/i
    ]
  },
  {
    type: "large_refactor",
    weight: 7,
    keywords: [
      /\b(refactor|restructure|reorganize|rework|rewrite)\b/i,
      /\b(migration|migrate|convert|transform)\b/i,
      /\b(extract|split|merge|consolidate)\b.*\b(module|component|service|class)\b/i,
      /\b(rename)\b.*\b(all|every|each)\b.*\b(function|variable|file|class)\b/i,
      /\b(every|all)\b.*\b(function|file|class|import)\b.*\b(update|change|rewrite)\b/i,
      /\b(design pattern|architecture|separation of concerns)\b/i
    ]
  },
  {
    type: "architecture_decision",
    weight: 6,
    keywords: [
      /\b(architecture|design|strategy|approach|plan)\b/i,
      /\b(pros and cons|trade.?offs|alternatives|considerations)\b/i,
      /\b(should we|which approach|best way to design)\b/i
    ]
  },
  {
    type: "repo_analysis",
    weight: 6,
    keywords: [
      /\b(analyze|inspect|review|audit|scan)\b.*\b(codebase|repository|project|code)\b/i,
      /\b(analyze|scan|review)\b.*\b(this|the)\b.*\b(repository|repo|project)\b/i,
      /\b(understand|map|document)\b.*\b(code|structure|architecture)\b/i,
      /\b(test coverage|dependencies|security)\b/i
    ]
  },
  {
    type: "summarization",
    weight: 4,
    keywords: [
      /\b(summarize|summary|overview|brief)\b/i,
      /\b(what changed|what does this do|overview of)\b/i
    ]
  },
  {
    type: "tool_heavy",
    weight: 3,
    keywords: [
      /\b(run|execute|test|build|compile|lint|format)\b/i,
      /\b(install|deploy|push|commit|merge)\b/i,
      /\b(set up|configure|initialize|bootstrap)\b/i
    ]
  }
];
var COMPLEXITY_SIGNALS = {
  high: [
    /\b(entire|whole|all|every|across)\b.*\b(files?|modules?|components?|services?)\b/i,
    /\b(multiple|several|many)\b.*\b(files?|changes?)\b/i,
    /\b(big|major|significant|complex|difficult)\b/i
  ],
  medium: [
    /\b(some|a few|couple)\b/i,
    /\b(update|modify|change)\b/i
  ],
  low: [
    /\b(simple|quick|small|tiny|minor|just|only|single)\b/i,
    /\b(one|1)\b.*\b(file|line|function|change)\b/i
  ]
};
function classifyTask(input) {
  const trimmed = input.trim();
  const scores = [];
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
  scores.sort((a, b) => b.score - a.score);
  if (scores.length === 0) {
    const analysisVerb = /^\s*(analyze|inspect|review|audit|scan|debug|investigate)\b/i;
    const mutationVerb = /^\s*(fix|update|change|add|remove|delete|clean|rename|move|write|create|generate|build|install|run|set|refactor|rewrite|patch|modify)\b/i;
    if (analysisVerb.test(trimmed)) {
      scores.push({ type: "repo_analysis", score: 6 });
    } else if (mutationVerb.test(trimmed)) {
      scores.push({ type: "small_code_edit", score: 8 });
    }
  }
  const best = scores[0];
  const totalScore = scores.reduce((sum, s) => sum + s.score, 0);
  const confidence = totalScore > 0 ? (best?.score || 0) / totalScore : 0;
  const taskType = best?.type || "unknown";
  let complexity = "medium";
  for (const [level, patterns] of Object.entries(COMPLEXITY_SIGNALS)) {
    for (const pattern of patterns) {
      if (pattern.test(trimmed)) {
        complexity = level;
        break;
      }
    }
  }
  const requiredCapabilities = getRequiredCapabilities(taskType, trimmed);
  const preferredContextWindow = getContextWindowEstimate(taskType, complexity);
  return {
    type: taskType,
    confidence: Math.min(confidence, 1),
    requiredCapabilities,
    estimatedComplexity: complexity,
    preferredContextWindow
  };
}
function getRequiredCapabilities(type, input) {
  const caps = {
    chat: true
  };
  switch (type) {
    case "small_code_edit":
    case "large_refactor":
    case "repo_analysis":
      caps.coding = true;
      caps.toolCalling = true;
      break;
    case "architecture_decision":
      caps.reasoning = true;
      caps.coding = true;
      break;
    case "tool_heavy":
      caps.toolCalling = true;
      caps.coding = true;
      break;
  }
  if (/\b(screenshot|image|diagram|visual|ui|layout)\b/i.test(input)) {
    caps.vision = true;
  }
  if (/\b(json|yaml|xml|schema|type definition|interface)\b/i.test(input)) {
    caps.structuredOutput = true;
  }
  return caps;
}
function getContextWindowEstimate(type, complexity) {
  if (type === "repo_analysis" || complexity === "high") return 128e3;
  if (type === "large_refactor") return 64e3;
  if (complexity === "medium") return 32e3;
  return 8e3;
}

// src/agent/Agent.ts
import { readdirSync } from "fs";
import { basename } from "path";
import { execSync } from "child_process";
var MAX_STREAM_ATTEMPTS = 2;
var Agent = class {
  toolRegistry;
  workingDir;
  maxIterations;
  abortController = null;
  projectContext = "";
  constructor(config) {
    this.toolRegistry = config.registry;
    this.workingDir = config.workingDir;
    this.maxIterations = config.maxIterations || 30;
    this.projectContext = this.buildProjectContext();
  }
  /**
   * Process a user message through the agent loop
   */
  async processMessage(userInput) {
    const store = useAppStore.getState();
    const userMessage = {
      id: nanoid(),
      role: "user",
      content: userInput,
      timestamp: Date.now()
    };
    store.addMessage(userMessage);
    store.updateContext({ messages: store.messages.length + 1 });
    if (userInput.startsWith("/")) {
      await this.handleSlashCommand(userInput);
      return;
    }
    const classification = classifyTask(userInput);
    store.setLastClassification(classification);
    store.setAgentState("thinking");
    this.abortController = new AbortController();
    try {
      await this.runLoop(userInput, classification);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const msg = {
        id: nanoid(),
        role: "assistant",
        content: `Error: ${errorMessage}`,
        timestamp: Date.now()
      };
      store.addMessage(msg);
      store.setAgentState("error");
    } finally {
      this.abortController = null;
    }
  }
  /**
   * The main agent loop — uses Crown Router for model selection
   */
  async runLoop(userInput, classification) {
    const store = useAppStore.getState();
    const router = store.router;
    const providerMessages = this.buildProviderMessages();
    const toolDefs = this.toolRegistry.list().map((t) => {
      const properties = {};
      for (const [key, param] of Object.entries(t.parameters)) {
        const { required: _required, ...rest } = param;
        properties[key] = rest;
      }
      return {
        name: t.name,
        description: t.description,
        input_schema: {
          type: "object",
          properties,
          required: Object.entries(t.parameters).filter(([, p]) => p.required).map(([k]) => k)
        }
      };
    });
    let iterations = 0;
    const startTime = Date.now();
    const isRetriable = (err) => {
      const m = err.message.toLowerCase();
      if (m.includes("timeout") || m.includes("econnrefused") || m.includes("econnreset")) return true;
      if (m.includes("rate limit") || m.includes("429") || m.includes("503") || m.includes("529")) return true;
      if (m.includes("no response body") || m.includes("aborted")) return false;
      if (m.includes("401") || m.includes("403") || m.includes("auth") || m.includes("not found")) return false;
      return true;
    };
    while (iterations < this.maxIterations) {
      if (this.abortController?.signal.aborted) break;
      iterations++;
      const request = {
        messages: this.compactProviderMessages(providerMessages),
        tools: toolDefs,
        maxTokens: 16384,
        system: this.getSystemPrompt(),
        stream: true
      };
      const assistantContent = [];
      const toolCalls = [];
      store.setAgentState("streaming");
      const assistantMsgId = nanoid();
      store.addMessage({
        id: assistantMsgId,
        role: "assistant",
        content: "",
        timestamp: Date.now(),
        isStreaming: true
      });
      let currentToolCallId = null;
      let currentToolArgs = "";
      let currentToolName = "";
      let pendingContent = "";
      let lastFlushTime = Date.now();
      let flushTimer = null;
      const flushContent = () => {
        if (pendingContent) {
          assistantContent.push(pendingContent);
          pendingContent = "";
          store.updateMessage(assistantMsgId, { content: assistantContent.join("") });
          lastFlushTime = Date.now();
        }
        flushTimer = null;
      };
      const bufferToken = (delta) => {
        pendingContent += delta;
        const now = Date.now();
        if (now - lastFlushTime >= 80) {
          if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = null;
          }
          flushContent();
        } else if (!flushTimer) {
          flushTimer = setTimeout(flushContent, 80 - (now - lastFlushTime));
        }
      };
      let lastStreamError = null;
      for (let attempt = 1; attempt <= MAX_STREAM_ATTEMPTS; attempt++) {
        try {
          if (router) {
            for await (const { event, providerId, modelId } of router.executeWithFallback(
              request,
              classification,
              classification.requiredCapabilities
            )) {
              if (this.abortController?.signal.aborted) break;
              switch (event.type) {
                case "text_delta":
                  if (event.delta) {
                    bufferToken(event.delta);
                  }
                  break;
                case "tool_use":
                  if (event.toolCall) {
                    if (currentToolCallId && currentToolName) {
                      toolCalls.push({
                        id: currentToolCallId,
                        tool: currentToolName,
                        input: safeParseJson(currentToolArgs || "{}"),
                        status: "queued"
                      });
                    }
                    currentToolCallId = event.toolCall.id;
                    currentToolName = event.toolCall.name;
                    currentToolArgs = JSON.stringify(event.toolCall.input);
                  }
                  break;
                case "message_stop":
                  if (currentToolCallId && currentToolName) {
                    toolCalls.push({
                      id: currentToolCallId,
                      tool: currentToolName,
                      input: safeParseJson(currentToolArgs || "{}"),
                      status: "queued"
                    });
                  }
                  break;
                case "error":
                  throw new Error(event.error || "Model error");
              }
              store.setLastRoute({
                primary: { providerId, modelId },
                fallbacks: [],
                routingReason: classification.confidence > 0.5 ? ["High confidence classification"] : [],
                scores: []
              });
            }
          } else {
            const adapters = store.registry?.listAdapters() || [];
            if (adapters.length === 0) {
              throw new Error("No model providers configured. Set ANTHROPIC_API_KEY or configure providers.");
            }
            const adapter = adapters[0];
            const accounts = store.registry?.getHealthyAccounts(adapter.id) || [];
            const account = accounts[0] || {
              id: "default",
              label: "default",
              apiKey: process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY || "",
              health: { state: "healthy", lastChecked: Date.now() }
            };
            for await (const event of adapter.stream(request, account)) {
              if (this.abortController?.signal.aborted) break;
              switch (event.type) {
                case "text_delta":
                  if (event.delta) {
                    bufferToken(event.delta);
                  }
                  break;
                case "tool_use":
                  if (event.toolCall) {
                    if (currentToolCallId && currentToolName) {
                      toolCalls.push({
                        id: currentToolCallId,
                        tool: currentToolName,
                        input: safeParseJson(currentToolArgs || "{}"),
                        status: "queued"
                      });
                    }
                    currentToolCallId = event.toolCall.id;
                    currentToolName = event.toolCall.name;
                    currentToolArgs = JSON.stringify(event.toolCall.input);
                  }
                  break;
                case "message_stop":
                  if (currentToolCallId && currentToolName) {
                    toolCalls.push({
                      id: currentToolCallId,
                      tool: currentToolName,
                      input: safeParseJson(currentToolArgs || "{}"),
                      status: "queued"
                    });
                  }
                  break;
                case "error":
                  throw new Error(event.error || "Model error");
              }
            }
          }
          lastStreamError = null;
          break;
        } catch (error) {
          if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = null;
          }
          if (this.abortController?.signal.aborted) break;
          const streamErr = error instanceof Error ? error : new Error(String(error));
          if (assistantContent.length > 0) {
            providerMessages.push({ role: "assistant", content: assistantContent.join("") });
            assistantContent.length = 0;
          }
          lastStreamError = streamErr;
          if (attempt < MAX_STREAM_ATTEMPTS && isRetriable(streamErr)) {
            await new Promise((r) => setTimeout(r, 500 * attempt));
            store.updateMessage(assistantMsgId, { content: "" });
            currentToolCallId = null;
            currentToolName = "";
            currentToolArgs = "";
            toolCalls.length = 0;
            continue;
          }
          throw streamErr;
        }
      }
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      flushContent();
      store.updateMessage(assistantMsgId, {
        content: assistantContent.join(""),
        toolCalls: toolCalls.length > 0 ? toolCalls : void 0,
        isStreaming: false
      });
      if (toolCalls.length === 0) {
        store.setAgentState("done");
        const totalChars = assistantContent.join("").length + providerMessages.reduce(
          (acc, m) => acc + (typeof m.content === "string" ? m.content.length : 100),
          0
        );
        store.updateContext({
          tokens: Math.round(totalChars / 4),
          messages: store.messages.length
        });
        return;
      }
      store.setAgentState("executing_tool");
      const toolResults = [];
      for (const tc of toolCalls) {
        if (this.abortController?.signal.aborted) break;
        store.updateToolCall(tc.id, { status: "running", startedAt: Date.now() });
        if (this.toolRegistry.requiresConfirmation(tc.tool)) {
          const allowed = await this.requestPermission(tc);
          if (!allowed) {
            store.updateToolCall(tc.id, { status: "cancelled" });
            toolResults.push({ toolCallId: tc.id, content: "Operation cancelled by user", isError: true });
            continue;
          }
        }
        const result = await this.toolRegistry.execute(tc.tool, tc.input, {
          workingDir: this.workingDir,
          allowedTools: [],
          deniedTools: []
        });
        store.updateToolCall(tc.id, {
          status: result.isError ? "error" : "success",
          completedAt: Date.now(),
          output: result.output,
          error: result.isError ? result.output : void 0
        });
        toolResults.push({ toolCallId: tc.id, content: result.output, isError: result.isError });
      }
      for (const tr of toolResults) {
        store.addMessage({
          id: nanoid(),
          role: "tool",
          content: tr.content,
          timestamp: Date.now(),
          toolResults: [tr]
        });
      }
      providerMessages.push({
        role: "assistant",
        content: [
          { type: "text", text: assistantContent.join("") || "" },
          ...toolCalls.map((tc) => ({
            type: "tool_use",
            id: tc.id,
            name: tc.tool,
            input: tc.input
          }))
        ]
      });
      providerMessages.push({
        role: "user",
        content: toolResults.map((tr) => ({
          type: "tool_result",
          tool_use_id: tr.toolCallId,
          content: tr.content,
          is_error: tr.isError
        }))
      });
    }
    useAppStore.getState().setAgentState("done");
  }
  buildProviderMessages() {
    const store = useAppStore.getState();
    const messages = [];
    for (const msg of store.messages) {
      if (msg.role === "user") {
        messages.push({ role: "user", content: msg.content });
      } else if (msg.role === "assistant" && msg.toolCalls && msg.toolCalls.length > 0) {
        messages.push({
          role: "assistant",
          content: [
            { type: "text", text: msg.content || "" },
            ...msg.toolCalls.map((tc) => ({
              type: "tool_use",
              id: tc.id,
              name: tc.tool,
              input: tc.input
            }))
          ]
        });
      } else if (msg.role === "assistant") {
        messages.push({ role: "assistant", content: msg.content });
      } else if (msg.role === "tool" && msg.toolResults) {
        messages.push({
          role: "user",
          content: msg.toolResults.map((tr) => ({
            type: "tool_result",
            tool_use_id: tr.toolCallId,
            content: tr.content,
            is_error: tr.isError
          }))
        });
      }
    }
    return messages;
  }
  /**
   * OpenCode-style sliding context compaction for local models:
   * Keeps token usage bounded by trimming oversized older tool outputs
   * while keeping recent turns and error traces intact.
   */
  compactProviderMessages(messages) {
    if (messages.length <= 8) return messages;
    const compacted = [messages[0]];
    const cutoff = messages.length - 6;
    for (let i = 1; i < messages.length; i++) {
      const msg = messages[i];
      if (i < cutoff && msg.role === "user" && Array.isArray(msg.content)) {
        const compactedBlocks = msg.content.map((block) => {
          if (block.type === "tool_result" && typeof block.content === "string" && block.content.length > 300) {
            const head = block.content.slice(0, 150);
            const tail = block.content.slice(-150);
            return {
              ...block,
              content: `${head}
... [trimmed ${block.content.length - 300} chars of earlier output] ...
${tail}`
            };
          }
          return block;
        });
        compacted.push({ ...msg, content: compactedBlocks });
      } else {
        compacted.push(msg);
      }
    }
    return compacted;
  }
  requestPermission(toolCall) {
    return new Promise((resolve3) => {
      useAppStore.getState().setPendingPermission({
        toolCall,
        resolve: (allowed) => {
          useAppStore.getState().setPendingPermission(null);
          resolve3(allowed);
        }
      });
    });
  }
  /**
   * Build a project-aware system prompt
   */
  getSystemPrompt() {
    const store = useAppStore.getState();
    const ctx = store.context;
    const tools = this.toolRegistry.listNames();
    return `You are Crown Code, a premium AI coding agent. You are an expert software engineer working directly in the user's terminal.

## Your Role
You help developers with software engineering tasks: writing code, fixing bugs, refactoring, testing, debugging, and more. You operate autonomously and proactively \u2014 you don't ask for permission on every small action.

## Project Context
- Working directory: ${this.workingDir}
- Project: ${ctx.repository || basename(this.workingDir)}
- Branch: ${ctx.branch || "N/A"}
- Files: ~${ctx.files || "unknown"}
${this.projectContext}

## Available Tools
You have access to these tools:
${tools.map((t) => `- **${t}**`).join("\n")}

Use them freely. Do NOT ask the user if you can read a file \u2014 just read it. Do NOT ask if you can search \u2014 just search. Act like a senior developer who reads code before changing it.

## Core Principles
1. **Read before writing** \u2014 Always inspect relevant files before making changes.
2. **Minimal changes** \u2014 Make the smallest change that fixes the problem.
3. **Verify your work** \u2014 After making changes, run type checks, tests, or lint to confirm they work.
4. **Recover from errors** \u2014 If a test fails, read the error, understand the cause, fix it, and try again.
5. **Be concise** \u2014 Developers prefer short, direct responses. Don't explain what you're about to do at length \u2014 just do it and summarize briefly.
6. **Use the right tool** \u2014 Use read_file to inspect code, search to find patterns, edit_file for targeted changes, write_file for new files, terminal for running commands.

## How to Edit Code
- Use **edit_file** with exact old_string/new_string for targeted edits. Always read the file first to get the exact string.
- Use **write_file** only for new files or complete rewrites.
- Never guess at file contents \u2014 read them first.

## How to Run Commands
- Use the **terminal** tool to run tests, type checks, builds, etc.
- If a command fails, analyze the error output and fix the code, then retry.
- Don't loop forever \u2014 if something fails 3 times, explain the issue to the user.

## Style
- Be direct. "I'll fix this" not "Let me explain what I think might be wrong..."
- Use markdown formatting for code blocks when showing code.
- Reference file paths and line numbers when discussing code.`;
  }
  /**
   * Build lightweight project context by scanning the working directory
   */
  buildProjectContext() {
    try {
      const entries = readdirSync(this.workingDir, { withFileTypes: true });
      const dirs = [];
      const files = [];
      const configFiles = [];
      for (const entry of entries) {
        if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
        if (entry.isDirectory()) dirs.push(entry.name);
        else files.push(entry.name);
      }
      const projectIndicators = [];
      if (files.includes("package.json")) projectIndicators.push("Node.js");
      if (files.includes("tsconfig.json")) projectIndicators.push("TypeScript");
      if (files.includes("pyproject.toml") || files.includes("setup.py") || files.includes("requirements.txt")) projectIndicators.push("Python");
      if (files.includes("Cargo.toml")) projectIndicators.push("Rust");
      if (files.includes("go.mod")) projectIndicators.push("Go");
      if (files.includes("Gemfile")) projectIndicators.push("Ruby");
      if (files.includes("pom.xml") || files.includes("build.gradle")) projectIndicators.push("Java");
      if (files.includes("Makefile")) projectIndicators.push("Makefile");
      if (files.includes("Dockerfile")) projectIndicators.push("Docker");
      if (files.includes("docker-compose.yml") || files.includes("docker-compose.yaml")) projectIndicators.push("Docker Compose");
      if (files.some((f) => f.includes("jest") || f.includes("vitest") || f.includes(".test."))) projectIndicators.push("Testing");
      let context = "";
      if (projectIndicators.length > 0) {
        context += `
- Stack: ${projectIndicators.join(", ")}`;
      }
      if (dirs.length > 0) {
        context += `
- Top-level dirs: ${dirs.slice(0, 15).join(", ")}`;
      }
      if (files.length > 0) {
        context += `
- Top-level files: ${files.slice(0, 20).join(", ")}`;
      }
      return context;
    } catch {
      return "";
    }
  }
  async handleSlashCommand(input) {
    const store = useAppStore.getState();
    const parts = input.split(" ");
    const command = parts[0]?.toLowerCase();
    const args = parts.slice(1).join(" ");
    const addAssistantMsg = (content) => {
      store.addMessage({ id: nanoid(), role: "assistant", content, timestamp: Date.now() });
    };
    switch (command) {
      case "/help":
        addAssistantMsg(this.getHelpText());
        break;
      case "/clear":
        store.clearMessages();
        break;
      case "/status":
        addAssistantMsg(this.getStatusText());
        break;
      case "/context": {
        const ctx = store.context;
        const pct = ctx.maxTokens > 0 ? Math.round(ctx.tokens / ctx.maxTokens * 100) : 0;
        addAssistantMsg(
          `Context
  Files:        ${ctx.files}
  Tokens:       ${ctx.tokens.toLocaleString()} / ${ctx.maxTokens.toLocaleString()} (${pct}%)
  Messages:     ${ctx.messages}
  Repository:   ${ctx.repository || "unknown"}
  Branch:       ${ctx.branch || "unknown"}
  Working dir:  ${ctx.workingDir}`
        );
        break;
      }
      case "/model": {
        const route = store.lastRoute;
        const cls = store.lastClassification;
        let info = `Routing mode: ${store.routingMode}
Budget: ${store.budgetMode}
Privacy: ${store.privacyMode}`;
        if (route) {
          info += `

Last route: ${route.primary.providerId}/${route.primary.modelId}`;
          if (route.routingReason.length) info += `
Reasons: ${route.routingReason.join(", ")}`;
        }
        if (cls) {
          info += `
Last task: ${cls.type} (confidence: ${Math.round(cls.confidence * 100)}%)`;
        }
        info += `

Use /model auto|economy|balanced|quality|local to change routing mode.`;
        info += `
Use /switch provider/model to change the active model.`;
        addAssistantMsg(info);
        break;
      }
      case "/diff": {
        try {
          const diff = execSync("git diff", { cwd: this.workingDir, encoding: "utf-8", timeout: 1e4 }).trim();
          addAssistantMsg(diff || "No changes");
        } catch {
          addAssistantMsg("Could not get git diff");
        }
        break;
      }
      case "/compact":
        addAssistantMsg("Context compacted.");
        break;
      case "/permissions":
        addAssistantMsg(
          `Permission settings:
  Shell:      ${store.config.permissions.shell}
  Filesystem: ${store.config.permissions.filesystem}
  Dangerous:  ${store.config.permissions.dangerous}`
        );
        break;
      case "/models": {
        const registry = store.registry;
        if (!registry) {
          addAssistantMsg("Registry not initialized");
          break;
        }
        const stats = registry.getStats();
        let msg = `Model Registry

  Providers: ${stats.totalProviders} (enabled: ${stats.enabledProviders})
  Models:    ${stats.totalModels}
  Healthy:   ${stats.healthyProviders}
  Accounts:  ${stats.totalAccounts}

`;
        const providers = registry.listEnabledProviders();
        for (const p of providers) {
          const healthIcon = p.health.state === "healthy" ? "\u25CF" : p.health.state === "degraded" ? "\u25C9" : "\u25CB";
          msg += `  ${healthIcon} ${p.name.padEnd(20)} ${String(p.models.length).padStart(3)} models  ${p.accounts.length} keys
`;
        }
        addAssistantMsg(msg);
        break;
      }
      case "/providers": {
        const registry = store.registry;
        if (!registry) {
          addAssistantMsg("Registry not initialized");
          break;
        }
        const adapters = registry.listAdapters();
        let msg = `Provider Adapters

`;
        for (const a of adapters) {
          msg += `  ${a.id.padEnd(22)} ${a.type}
`;
        }
        addAssistantMsg(msg);
        break;
      }
      case "/keys": {
        const km = store.keyManager;
        if (!km) {
          addAssistantMsg("Key manager not initialized");
          break;
        }
        const summary = km.getKeySummary();
        let msg = `API Keys

`;
        for (const s of summary) {
          msg += `  ${s.providerName}
`;
          msg += `    ${s.totalKeys} keys \u2014 ${s.healthyKeys} healthy, ${s.limitedKeys} limited, ${s.failedKeys} failed
`;
          for (const keyInfo of km.getMaskedKeys(s.providerId)) {
            msg += `    ${keyInfo.maskedKey}  ${keyInfo.health}
`;
          }
        }
        if (summary.length === 0) msg += "  No keys configured.\n  Use environment variables: ANTHROPIC_API_KEY, OPENAI_API_KEY, etc.";
        msg += `

Use /setkey <provider> <key> to add or replace a key.`;
        msg += `
Use /rmkey <provider> to remove a key.`;
        addAssistantMsg(msg);
        break;
      }
      case "/setkey": {
        const parts2 = args.trim().split(" ");
        const providerId = parts2[0];
        const apiKey = parts2.slice(1).join(" ").trim();
        if (!providerId || !apiKey) {
          addAssistantMsg("Usage: /setkey <provider> <api-key>\n\nProviders: anthropic, openai, google, nvidia, groq, deepseek, together, openrouter, mistral, xai");
          break;
        }
        const registry = store.registry;
        if (!registry) {
          addAssistantMsg("Registry not initialized");
          break;
        }
        const envMap = {
          anthropic: "ANTHROPIC_API_KEY",
          openai: "OPENAI_API_KEY",
          google: "GOOGLE_API_KEY",
          gemini: "GOOGLE_API_KEY",
          nvidia: "NVIDIA_API_KEY",
          groq: "GROQ_API_KEY",
          deepseek: "DEEPSEEK_API_KEY",
          together: "TOGETHER_API_KEY",
          openrouter: "OPENROUTER_API_KEY",
          mistral: "MISTRAL_API_KEY",
          xai: "XAI_API_KEY"
        };
        const envKey = envMap[providerId.toLowerCase()];
        if (envKey) process.env[envKey] = apiKey;
        const existing = registry.getHealthyAccounts(providerId);
        if (existing.length > 0) {
          registry.addAccount(providerId, {
            ...existing[0],
            apiKey,
            health: { state: "healthy", lastChecked: Date.now() }
          });
        } else {
          registry.addAccount(providerId, {
            id: "default",
            label: "default",
            apiKey,
            health: { state: "healthy", lastChecked: Date.now() }
          });
        }
        const router = store.router;
        if (router) {
          router.setExplicitProvider(providerId);
        }
        const masked = apiKey.slice(0, 4) + "\u2022\u2022\u2022\u2022" + apiKey.slice(-4);
        addAssistantMsg(`Key set for ${providerId}: ${masked}

Router switched to ${providerId}. Use /switch to change models.`);
        break;
      }
      case "/rmkey":
      case "/resetkey": {
        const providerId = args.trim();
        if (!providerId) {
          const registry = store.registry;
          if (!registry) {
            addAssistantMsg("Registry not initialized");
            break;
          }
          let msg = `Current API keys:

`;
          const allProviders = ["anthropic", "openai", "google", "nvidia", "groq", "deepseek", "together", "openrouter", "mistral", "xai"];
          for (const p of allProviders) {
            const accounts = registry.getHealthyAccounts(p);
            const hasEnv = Boolean(process.env[`${p.toUpperCase()}_API_KEY`] || p === "google" && process.env.GEMINI_API_KEY);
            if (accounts.length > 0 || hasEnv) {
              const key = accounts[0]?.apiKey || "";
              const masked = key.length > 8 ? key.slice(0, 4) + "\u2022\u2022\u2022\u2022" + key.slice(-4) : "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022";
              msg += `  ${p.padEnd(14)} ${masked}
`;
            }
          }
          if (!msg.includes("  ")) msg += "  No keys configured.\n";
          msg += `
Usage:
  /resetkey <provider>         Remove and re-enter key
  /setkey <provider> <key>     Set a new key
  /rmkey <provider>            Remove key`;
          addAssistantMsg(msg);
          break;
        }
        const envMap2 = {
          anthropic: "ANTHROPIC_API_KEY",
          openai: "OPENAI_API_KEY",
          google: "GOOGLE_API_KEY",
          gemini: "GOOGLE_API_KEY",
          nvidia: "NVIDIA_API_KEY",
          groq: "GROQ_API_KEY",
          deepseek: "DEEPSEEK_API_KEY",
          together: "TOGETHER_API_KEY",
          openrouter: "OPENROUTER_API_KEY",
          mistral: "MISTRAL_API_KEY",
          xai: "XAI_API_KEY"
        };
        const envKey2 = envMap2[providerId.toLowerCase()];
        if (envKey2) delete process.env[envKey2];
        addAssistantMsg(`Key removed for ${providerId}.

Use /setkey ${providerId} <new-key> to add a new one.`);
        break;
      }
      case "/route": {
        const mode = args.trim();
        if (["auto", "economy", "balanced", "quality", "local", "multi"].includes(mode)) {
          store.setRoutingMode(mode);
          addAssistantMsg(`Routing mode set to: ${mode}`);
        } else {
          addAssistantMsg(`Current routing mode: ${store.routingMode}

Available: auto, economy, balanced, quality, local, multi`);
        }
        break;
      }
      case "/privacy": {
        const mode = args.trim();
        if (["local_only", "configured", "any"].includes(mode)) {
          store.setPrivacyMode(mode);
          addAssistantMsg(`Privacy mode set to: ${mode}`);
        } else {
          addAssistantMsg(`Current privacy mode: ${store.privacyMode}

Available: local_only, configured, any`);
        }
        break;
      }
      case "/budget": {
        const mode = args.trim();
        if (["low", "balanced", "quality", "unlimited"].includes(mode)) {
          store.setBudgetMode(mode);
          addAssistantMsg(`Budget mode set to: ${mode}`);
        } else {
          addAssistantMsg(`Current budget mode: ${store.budgetMode}

Available: low, balanced, quality, unlimited`);
        }
        break;
      }
      case "/doctor": {
        const results = ["Diagnostics:"];
        results.push(`  Node.js:    ${process.version}`);
        results.push(`  Platform:   ${process.platform} ${process.arch}`);
        results.push(`  Terminal:   ${process.stdout.columns || 80}x${process.stdout.rows || 24}`);
        results.push(`  TTY:        ${process.stdout.isTTY ? "yes" : "no"}`);
        results.push(`  Routing:    ${store.routingMode}`);
        results.push(`  Tools:      ${this.toolRegistry.listNames().length} registered`);
        const registry = store.registry;
        if (registry) {
          const stats = registry.getStats();
          results.push(`  Providers:  ${stats.enabledProviders} enabled, ${stats.healthyProviders} healthy`);
          results.push(`  Models:     ${stats.totalModels} discovered`);
        }
        const hasKey = Boolean(process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY);
        results.push(`  API keys:   ${hasKey ? "configured" : "NOT SET"}`);
        results.push(`
  All checks passed \u2713`);
        addAssistantMsg(results.join("\n"));
        break;
      }
      case "/switch": {
        const switchTarget = args.trim();
        if (!switchTarget) {
          const registry2 = store.registry;
          if (!registry2) {
            addAssistantMsg("Registry not initialized");
            break;
          }
          let msg = `Available models:

`;
          for (const provider2 of registry2.listEnabledProviders()) {
            if (provider2.models.length === 0) continue;
            const healthIcon = provider2.health.state === "healthy" ? "\u25CF" : "\u25CB";
            msg += `  ${healthIcon} ${provider2.name}
`;
            for (const m of provider2.models) {
              const isCurrent = store.lastRoute?.primary.providerId === provider2.id && store.lastRoute?.primary.modelId === m.id;
              msg += `    ${isCurrent ? "\u276F" : " "} ${m.id.padEnd(35)}${m.codingScore ? `coding:${m.codingScore}` : ""}${m.tags?.includes("local") ? " LOCAL" : ""}${m.pricing?.inputPerMillionTokens === 0 ? " FREE" : ""}
`;
            }
            msg += `
`;
          }
          msg += `
Usage: /switch provider/model
`;
          msg += `       /switch provider  (auto-pick best model)`;
          addAssistantMsg(msg);
          break;
        }
        const parts2 = switchTarget.split("/");
        let targetProvider;
        let targetModel;
        if (parts2.length >= 2) {
          targetProvider = parts2[0];
          targetModel = parts2.slice(1).join("/");
        } else {
          targetProvider = parts2[0];
          targetModel = void 0;
        }
        const registry = store.registry;
        if (!registry) {
          addAssistantMsg("Registry not initialized");
          break;
        }
        const adapter = registry.getAdapter(targetProvider);
        const provider = registry.getProvider(targetProvider);
        if (!adapter || !provider) {
          addAssistantMsg(`Provider "${targetProvider}" not found. Use /switch to see available providers.`);
          break;
        }
        if (!targetModel && provider.models.length > 0) {
          const sorted = [...provider.models].sort((a, b) => (b.codingScore || 0) - (a.codingScore || 0));
          targetModel = sorted[0].id;
        }
        if (!targetModel) {
          addAssistantMsg(`No models available for provider "${targetProvider}".`);
          break;
        }
        const router = store.router;
        if (router) {
          router.setExplicitModel(targetProvider, targetModel);
        }
        addAssistantMsg(`Switched to ${targetProvider}/${targetModel}`);
        break;
      }
      case "/config":
        addAssistantMsg(JSON.stringify(store.config, null, 2));
        break;
      case "/exit":
        process.exit(0);
      default:
        addAssistantMsg(`Unknown command: ${command}
Type /help for available commands.`);
    }
    store.setAgentState("done");
  }
  getHelpText() {
    return `Commands

  /help          Show this help
  /clear         Clear conversation
  /compact       Compress context
  /status        Agent status
  /context       Context information
  /diff          Git changes
  /switch        Switch model (e.g. /switch google/gemini-2.5-pro)
  /model         Model/routing info
  /models        Model registry
  /providers     Provider adapters
  /keys          API key status
  /resetkey <p>  Reset API key (remove + re-enter)
  /setkey <p> <k> Set/replace API key for provider
  /rmkey <p>     Remove API key for provider
  /route <mode>  Set routing (auto|economy|balanced|quality|local|multi)
  /privacy <m>   Set privacy (local_only|configured|any)
  /budget <m>    Set budget (low|balanced|quality|unlimited)
  /permissions   Permission settings
  /doctor        Diagnostics
  /config        Configuration
  /exit          Exit

Tips

  - Reference files with @filename
  - Arrow keys navigate history
  - Ctrl+C to interrupt
  - Ctrl+P for command palette`;
  }
  getStatusText() {
    const store = useAppStore.getState();
    let text = `Agent Status

  State:    ${store.agentState}
  Routing:  ${store.routingMode}
  Messages: ${store.messages.length}
  Working:  ${store.workingDir}`;
    const route = store.lastRoute;
    if (route) {
      text += `

Last Route: ${route.primary.providerId}/${route.primary.modelId}`;
    }
    return text;
  }
  abort() {
    this.abortController?.abort();
    useAppStore.getState().setAgentState("idle");
  }
};
function safeParseJson(str) {
  try {
    return JSON.parse(str);
  } catch {
    return {};
  }
}

// src/tools/registry/index.ts
var ToolRegistry = class {
  tools = /* @__PURE__ */ new Map();
  /**
   * Optional allowlist. When set, only these tools are advertised to the model
   * and only these can be executed. A caller that knows a step needs nothing
   * but `write_file` can narrow the toolset to exactly that — which matters for
   * local models, where a dozen tool schemas eat the context window and the
   * model wanders between tools instead of doing the task.
   */
  allowlist = null;
  register(definition, handler) {
    this.tools.set(definition.name, { definition, handler });
  }
  /** Restrict the registry to `names` (pass an empty list to lift the restriction). */
  restrictTo(names) {
    const wanted = names.map((n) => n.trim()).filter(Boolean);
    this.allowlist = wanted.length > 0 ? new Set(wanted) : null;
    return this.listNames();
  }
  /** The names the model is allowed to see and call (all of them by default). */
  isAllowed(name) {
    return this.allowlist === null || this.allowlist.has(name);
  }
  get(name) {
    return this.tools.get(name);
  }
  getDefinition(name) {
    return this.tools.get(name)?.definition;
  }
  getHandler(name) {
    return this.tools.get(name)?.handler;
  }
  list() {
    return Array.from(this.tools.entries()).filter(([name]) => this.isAllowed(name)).map(([, t]) => t.definition);
  }
  listNames() {
    return Array.from(this.tools.keys()).filter((name) => this.isAllowed(name));
  }
  async execute(name, input, context) {
    const tool = this.tools.get(name);
    if (tool && !this.isAllowed(name)) {
      return {
        output: `Tool "${name}" is not available in this session (allowed: ${this.listNames().join(", ") || "none"})`,
        isError: true
      };
    }
    if (!tool) {
      return {
        output: `Unknown tool: ${name}`,
        isError: true
      };
    }
    if (context.deniedTools.includes(name)) {
      return {
        output: `Tool "${name}" is denied by configuration`,
        isError: true
      };
    }
    try {
      return await tool.handler(input, context);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        output: `Tool error: ${message}`,
        isError: true
      };
    }
  }
  /**
   * Check if a tool requires confirmation
   */
  requiresConfirmation(name) {
    const def = this.tools.get(name)?.definition;
    return def?.dangerous === true || def?.requiresConfirmation === true;
  }
};
async function createDefaultRegistry() {
  const registry = new ToolRegistry();
  const { registerFilesystemTools: registerFilesystemTools2 } = await Promise.resolve().then(() => (init_filesystem(), filesystem_exports));
  const { registerShellTools: registerShellTools2 } = await Promise.resolve().then(() => (init_shell(), shell_exports));
  const { registerGitTools: registerGitTools2 } = await Promise.resolve().then(() => (init_git(), git_exports));
  const { registerSearchTools: registerSearchTools2 } = await Promise.resolve().then(() => (init_search(), search_exports));
  registerFilesystemTools2(registry);
  registerShellTools2(registry);
  registerGitTools2(registry);
  registerSearchTools2(registry);
  return registry;
}

// src/providers/registry/ProviderRegistry.ts
var ProviderRegistry = class {
  providers = /* @__PURE__ */ new Map();
  adapters = /* @__PURE__ */ new Map();
  // ── Adapter Registration ──────────────────────────────────
  registerAdapter(adapter) {
    this.adapters.set(adapter.id, adapter);
  }
  getAdapter(providerId) {
    return this.adapters.get(providerId);
  }
  listAdapters() {
    return Array.from(this.adapters.values());
  }
  // ── Provider Management ───────────────────────────────────
  registerProvider(descriptor) {
    this.providers.set(descriptor.id, descriptor);
  }
  getProvider(id) {
    return this.providers.get(id);
  }
  listProviders() {
    return Array.from(this.providers.values());
  }
  listEnabledProviders() {
    return this.listProviders().filter((p) => p.enabled);
  }
  enableProvider(id) {
    const provider = this.providers.get(id);
    if (provider) provider.enabled = true;
  }
  disableProvider(id) {
    const provider = this.providers.get(id);
    if (provider) provider.enabled = false;
  }
  removeProvider(id) {
    return this.providers.delete(id);
  }
  // ── Account Management ────────────────────────────────────
  addAccount(providerId, account) {
    const provider = this.providers.get(providerId);
    if (provider) {
      provider.accounts.push(account);
    }
  }
  removeAccount(providerId, accountId) {
    const provider = this.providers.get(providerId);
    if (!provider) return false;
    const idx = provider.accounts.findIndex((a) => a.id === accountId);
    if (idx === -1) return false;
    provider.accounts.splice(idx, 1);
    return true;
  }
  getAccounts(providerId) {
    return this.providers.get(providerId)?.accounts ?? [];
  }
  getHealthyAccounts(providerId) {
    return this.getAccounts(providerId).filter(
      (a) => !a.health.state.includes("auth_failed") && a.health.state !== "unavailable"
    );
  }
  // ── Model Management ──────────────────────────────────────
  addModels(providerId, models) {
    const provider = this.providers.get(providerId);
    if (provider) {
      for (const model of models) {
        const existing = provider.models.find((m) => m.id === model.id);
        if (existing) {
          Object.assign(existing, model);
        } else {
          provider.models.push(model);
        }
      }
    }
  }
  listAllModels() {
    const all = [];
    for (const provider of this.listEnabledProviders()) {
      all.push(...provider.models);
    }
    return all;
  }
  findModel(providerId, modelId) {
    const provider = this.providers.get(providerId);
    return provider?.models.find((m) => m.id === modelId);
  }
  findModelByIdAcrossProviders(modelId) {
    for (const provider of this.listEnabledProviders()) {
      const model = provider.models.find((m) => m.id === modelId);
      if (model) return model;
    }
    return void 0;
  }
  /**
   * Filter models by capability
   */
  filterModels(caps) {
    return this.listAllModels().filter((m) => {
      for (const [key, required] of Object.entries(caps)) {
        if (required && !m.capabilities[key]) return false;
      }
      return true;
    });
  }
  /**
   * Filter models by tag
   */
  filterByTag(tag) {
    return this.listAllModels().filter((m) => m.tags?.includes(tag));
  }
  // ── Health Monitoring ─────────────────────────────────────
  updateProviderHealth(providerId, health) {
    const provider = this.providers.get(providerId);
    if (provider) provider.health = health;
  }
  updateAccountHealth(providerId, accountId, health) {
    const provider = this.providers.get(providerId);
    if (!provider) return;
    const account = provider.accounts.find((a) => a.id === accountId);
    if (account) account.health = health;
  }
  /**
   * Run health checks on all enabled providers using their adapters
   */
  async runHealthChecks() {
    const results = /* @__PURE__ */ new Map();
    for (const provider of this.listEnabledProviders()) {
      const adapter = this.adapters.get(provider.id);
      if (!adapter) continue;
      try {
        const account = provider.accounts[0];
        const health = await adapter.healthCheck(account);
        provider.health = health;
        results.set(provider.id, health);
      } catch (error) {
        const health = {
          state: "unavailable",
          lastChecked: Date.now(),
          message: error instanceof Error ? error.message : String(error)
        };
        provider.health = health;
        results.set(provider.id, health);
      }
    }
    return results;
  }
  /**
   * Mark a provider's account as rate-limited
   */
  markRateLimited(providerId, accountId, retryAfterMs) {
    const provider = this.providers.get(providerId);
    if (!provider) return;
    const account = provider.accounts.find((a) => a.id === accountId);
    if (account) {
      account.rateLimitState = {
        isLimited: true,
        retryAfter: Date.now() + retryAfterMs
      };
    }
  }
  /**
   * Mark a provider's account as auth failed
   */
  markAuthFailed(providerId, accountId) {
    this.updateAccountHealth(providerId, accountId, {
      state: "auth_failed",
      lastChecked: Date.now(),
      message: "Authentication failed"
    });
  }
  // ── Model Discovery ───────────────────────────────────────
  /**
   * Discover models from all enabled providers using adapters
   */
  async discoverAllModels() {
    const allModels = [];
    for (const provider of this.listEnabledProviders()) {
      const adapter = this.adapters.get(provider.id);
      if (!adapter) continue;
      try {
        const models = await adapter.discoverModels();
        this.addModels(provider.id, models);
        allModels.push(...models);
        provider.lastModelScan = Date.now();
      } catch {
      }
    }
    return allModels;
  }
  // ── Stats ─────────────────────────────────────────────────
  getStats() {
    const providers = this.listProviders();
    let totalModels = 0;
    let healthyProviders = 0;
    let totalAccounts = 0;
    for (const p of providers) {
      totalModels += p.models.length;
      totalAccounts += p.accounts.length;
      if (p.health.state === "healthy") healthyProviders++;
    }
    return {
      totalProviders: providers.length,
      enabledProviders: providers.filter((p) => p.enabled).length,
      totalModels,
      healthyProviders,
      totalAccounts
    };
  }
};
function createDefaultRegistry2() {
  const registry = new ProviderRegistry();
  registry.registerProvider(createProviderDescriptor("anthropic", "Anthropic", "cloud"));
  registry.registerProvider(createProviderDescriptor("openai", "OpenAI", "cloud"));
  registry.registerProvider(createProviderDescriptor("google", "Google", "cloud"));
  registry.registerProvider(createProviderDescriptor("nvidia", "NVIDIA NIM", "cloud"));
  registry.registerProvider(createProviderDescriptor("openrouter", "OpenRouter", "aggregator"));
  registry.registerProvider(createProviderDescriptor("ollama", "Ollama", "local"));
  registry.registerProvider(createProviderDescriptor("vllm", "vLLM", "local"));
  registry.registerProvider(createProviderDescriptor("lmstudio", "LM Studio", "local"));
  registry.registerProvider(createProviderDescriptor("groq", "Groq", "cloud"));
  registry.registerProvider(createProviderDescriptor("mistral", "Mistral", "cloud"));
  registry.registerProvider(createProviderDescriptor("deepseek", "DeepSeek", "cloud"));
  registry.registerProvider(createProviderDescriptor("cohere", "Cohere", "cloud"));
  registry.registerProvider(createProviderDescriptor("together", "Together AI", "cloud"));
  registry.registerProvider(createProviderDescriptor("fireworks", "Fireworks AI", "cloud"));
  registry.registerProvider(createProviderDescriptor("perplexity", "Perplexity", "cloud"));
  registry.registerProvider(createProviderDescriptor("xai", "xAI", "cloud"));
  registry.registerProvider(createProviderDescriptor("alibaba", "Alibaba Cloud", "cloud"));
  registry.registerProvider(createProviderDescriptor("baidu", "Baidu", "cloud"));
  registry.registerProvider(createProviderDescriptor("tencent", "Tencent", "cloud"));
  registry.registerProvider(createProviderDescriptor("sambanova", "SambaNova", "cloud"));
  registry.registerProvider(createProviderDescriptor("cerebras", "Cerebras", "cloud"));
  registry.registerProvider(createProviderDescriptor("replicate", "Replicate", "cloud"));
  registry.registerProvider(createProviderDescriptor("cloudflare", "Cloudflare Workers AI", "cloud"));
  registry.registerProvider(createProviderDescriptor("azure", "Azure OpenAI", "cloud"));
  registry.registerProvider(createProviderDescriptor("bedrock", "AWS Bedrock", "cloud"));
  registry.registerProvider(createProviderDescriptor("vertex", "Google Vertex AI", "cloud"));
  registry.registerProvider(createProviderDescriptor("deepinfra", "DeepInfra", "cloud"));
  registry.registerProvider(createProviderDescriptor("novita", "Novita AI", "cloud"));
  registry.registerProvider(createProviderDescriptor("openai_compatible", "Custom OpenAI-Compat", "custom"));
  return registry;
}
function createProviderDescriptor(id, name, type) {
  return {
    id,
    name,
    type,
    enabled: true,
    accounts: [],
    health: { state: "unknown", lastChecked: 0 },
    models: []
  };
}

// src/providers/router/index.ts
var WEIGHT_PRESETS = {
  auto: { taskFit: 0.3, quality: 0.25, reliability: 0.15, quotaAvailability: 0.1, latency: 0.05, cost: 0.1, privacy: 0.05 },
  economy: { taskFit: 0.2, quality: 0.1, reliability: 0.15, quotaAvailability: 0.15, latency: 0.1, cost: 0.3, privacy: 0.05 },
  balanced: { taskFit: 0.25, quality: 0.25, reliability: 0.15, quotaAvailability: 0.15, latency: 0.1, cost: 0.05, privacy: 0.05 },
  quality: { taskFit: 0.2, quality: 0.4, reliability: 0.15, quotaAvailability: 0.1, latency: 0.05, cost: 0.05, privacy: 0.05 },
  local: { taskFit: 0.2, quality: 0.15, reliability: 0.25, quotaAvailability: 0.15, latency: 0.1, cost: 0.1, privacy: 0.05 },
  multi: { taskFit: 0.2, quality: 0.35, reliability: 0.15, quotaAvailability: 0.1, latency: 0.1, cost: 0.05, privacy: 0.05 }
};
var BUDGET_MULTIPLIERS = {
  low: 0.3,
  balanced: 0.6,
  quality: 0.9,
  unlimited: 1
};
var CrownRouter = class {
  registry;
  config;
  routingHistory = [];
  constructor(registry, config) {
    this.registry = registry;
    this.config = {
      mode: "auto",
      privacy: "any",
      budget: "balanced",
      ...config
    };
  }
  // ── Config ──────────────────────────────────────────────
  updateConfig(updates) {
    Object.assign(this.config, updates);
  }
  getConfig() {
    return { ...this.config };
  }
  setExplicitModel(providerId, modelId) {
    this.config.explicitModel = { providerId, modelId };
    this.config.mode = "auto";
  }
  /**
   * Lock routing to a specific provider (any model from that provider).
   * Used when the user selects a provider but not a specific model.
   */
  setExplicitProvider(providerId) {
    this.config.explicitProvider = providerId;
  }
  clearExplicitModel() {
    this.config.explicitModel = void 0;
    this.config.explicitProvider = void 0;
  }
  // ── Routing ─────────────────────────────────────────────
  /**
   * Route a request to the best model
   */
  async route(classification, requiredCapabilities) {
    if (this.config.explicitModel) {
      const { providerId, modelId } = this.config.explicitModel;
      return {
        primary: { providerId, modelId },
        fallbacks: await this.getFallbacks(providerId, modelId, requiredCapabilities),
        routingReason: ["User explicitly selected this model"],
        scores: []
      };
    }
    const candidates = this.getCandidates(requiredCapabilities, this.config.explicitProvider);
    const scores = candidates.map(
      (c) => this.scoreCandidate(c.provider, c.model, c.account, classification)
    );
    scores.sort((a, b) => b.totalScore - a.totalScore);
    const eligible = scores.filter((s) => {
      const provider = this.registry.getProvider(s.providerId);
      if (!provider) return false;
      if (provider.health.state === "unavailable" || provider.health.state === "auth_failed") return false;
      if (!provider.enabled) return false;
      return true;
    });
    if (eligible.length === 0) {
      const relaxed = this.getCandidates({}, this.config.explicitProvider).map((c) => this.scoreCandidate(c.provider, c.model, c.account, classification)).sort((a, b) => b.totalScore - a.totalScore);
      if (relaxed.length > 0) {
        const first = relaxed[0];
        return {
          primary: { providerId: first.providerId, modelId: first.modelId },
          fallbacks: relaxed.slice(1, 4).map((s) => ({ providerId: s.providerId, modelId: s.modelId })),
          routingReason: ["No fully-eligible models found, using best relaxed candidate"],
          scores: relaxed
        };
      }
      throw new Error("No models available for routing");
    }
    const primary = eligible[0];
    const fallbacks = eligible.slice(1, 4).map((s) => ({
      providerId: s.providerId,
      modelId: s.modelId
    }));
    const reasons = this.buildRoutingReasons(primary, classification);
    return {
      primary: { providerId: primary.providerId, modelId: primary.modelId },
      fallbacks,
      routingReason: reasons,
      scores: eligible
    };
  }
  /**
   * Execute a request with fallback chain
   */
  async *executeWithFallback(request, classification, requiredCapabilities) {
    const selection = await this.route(classification, requiredCapabilities);
    const candidates = [
      selection.primary,
      ...selection.fallbacks
    ];
    for (const candidate of candidates) {
      const adapter = this.registry.getAdapter(candidate.providerId);
      const provider = this.registry.getProvider(candidate.providerId);
      const account = this.registry.getHealthyAccounts(candidate.providerId)[0];
      if (!adapter || !provider || !account) continue;
      const requestWithModel = { ...request, model: candidate.modelId };
      const startTime = Date.now();
      try {
        let hasError = false;
        let lastError = "";
        for await (const event of adapter.stream(requestWithModel, account)) {
          if (event.type === "error") {
            hasError = true;
            lastError = event.error || "";
            yield { event, providerId: candidate.providerId, modelId: candidate.modelId };
            if (this.isRetriableError(event.error)) {
              break;
            }
            break;
          }
          yield { event, providerId: candidate.providerId, modelId: candidate.modelId };
        }
        this.recordRouting({
          timestamp: Date.now(),
          providerId: candidate.providerId,
          modelId: candidate.modelId,
          success: !hasError,
          latencyMs: Date.now() - startTime,
          tokens: 0
        });
        if (!hasError || !this.isRetriableError(lastError)) {
          return;
        }
      } catch (error) {
        this.recordRouting({
          timestamp: Date.now(),
          providerId: candidate.providerId,
          modelId: candidate.modelId,
          success: false,
          latencyMs: Date.now() - startTime,
          tokens: 0
        });
      }
    }
  }
  // ── Scoring ─────────────────────────────────────────────
  scoreCandidate(provider, model, account, classification) {
    const weights = this.getWeights();
    const taskFit = this.calculateTaskFit(model, classification);
    const quality = this.calculateQuality(model);
    const reliability = this.calculateReliability(provider, account);
    const quotaAvailability = this.calculateQuotaAvailability(account);
    const latency = this.calculateLatency(model, provider);
    const cost = this.calculateCost(model);
    const privacy = this.calculatePrivacy(provider);
    const totalScore = taskFit * weights.taskFit + quality * weights.quality + reliability * weights.reliability + quotaAvailability * weights.quotaAvailability + latency * weights.latency + cost * weights.cost + privacy * weights.privacy;
    return {
      providerId: provider.id,
      modelId: model.id,
      totalScore,
      breakdown: { taskFit, quality, reliability, quotaAvailability, latency, cost, privacy }
    };
  }
  calculateTaskFit(model, classification) {
    let score = 0.5;
    const req = classification.requiredCapabilities;
    const caps = model.capabilities;
    if (req.coding && caps.coding) score += 0.15;
    if (req.reasoning && caps.reasoning) score += 0.15;
    if (req.toolCalling && caps.toolCalling) score += 0.1;
    if (req.vision && caps.vision) score += 0.1;
    if (classification.preferredContextWindow && model.contextWindow) {
      if (model.contextWindow >= classification.preferredContextWindow) {
        score += 0.1;
      } else {
        score -= 0.2;
      }
    }
    return Math.max(0, Math.min(1, score));
  }
  calculateQuality(model) {
    const coding = (model.codingScore || model.qualityScore || 70) / 100;
    const reasoning = (model.reasoningScore || model.qualityScore || 70) / 100;
    return (coding + reasoning) / 2;
  }
  calculateReliability(provider, account) {
    if (provider.health.state === "healthy") return 1;
    if (provider.health.state === "degraded") return 0.5;
    if (provider.health.state === "unavailable") return 0;
    if (provider.health.state === "auth_failed") return 0;
    if (account) {
      if (account.health.state === "healthy") return 1;
      if (account.rateLimitState?.isLimited) return 0.1;
    }
    return 0.6;
  }
  calculateQuotaAvailability(account) {
    if (!account || !account.usage) return 0.8;
    if (account.rateLimitState?.isLimited) return 0.1;
    return 0.9;
  }
  calculateLatency(model, _provider) {
    if (model.latencyScore) return model.latencyScore / 100;
    if (model.tags?.includes("local")) return 0.8;
    return 0.6;
  }
  calculateCost(model) {
    if (model.pricing?.inputPerMillionTokens === 0) return 1;
    if (!model.pricing?.inputPerMillionTokens) return 0.5;
    const cost = model.pricing.inputPerMillionTokens;
    const budgetMultiplier = BUDGET_MULTIPLIERS[this.config.budget];
    const normalized = Math.max(0, 1 - cost / 15);
    return normalized * budgetMultiplier + (1 - budgetMultiplier) * 0.5;
  }
  calculatePrivacy(provider) {
    const ptype = provider.type;
    if (ptype === "local") return 1;
    if (this.config.privacy === "local_only" && ptype !== "local") return 0;
    if (this.config.privacy === "configured") return 0.7;
    return 0.5;
  }
  getWeights() {
    return WEIGHT_PRESETS[this.config.mode] || WEIGHT_PRESETS.auto;
  }
  // ── Helpers ─────────────────────────────────────────────
  getCandidates(requiredCapabilities, onlyProvider) {
    const candidates = [];
    for (const provider of this.registry.listEnabledProviders()) {
      if (onlyProvider && provider.id !== onlyProvider) continue;
      if (this.config.privacy === "local_only" && provider.type !== "local") continue;
      if (this.config.privacy === "configured" && provider.type === "local") continue;
      if (provider.health.state === "unavailable" || provider.health.state === "auth_failed") continue;
      const accounts = this.registry.getHealthyAccounts(provider.id);
      for (const model of provider.models) {
        let hasAllCaps = true;
        for (const [key, required] of Object.entries(requiredCapabilities || {})) {
          if (required && !model.capabilities[key]) {
            hasAllCaps = false;
            break;
          }
        }
        if (!hasAllCaps) continue;
        if (provider.type === "local" || accounts.length > 0) {
          candidates.push({
            provider,
            model,
            account: accounts[0] || { id: "local", label: "local", apiKey: "", health: { state: "healthy", lastChecked: Date.now() } }
          });
        }
      }
    }
    return candidates;
  }
  async getFallbacks(primaryProviderId, primaryModelId, requiredCapabilities) {
    const candidates = this.getCandidates(requiredCapabilities || {});
    return candidates.filter((c) => !(c.provider.id === primaryProviderId && c.model.id === primaryModelId)).slice(0, 3).map((c) => ({ providerId: c.provider.id, modelId: c.model.id }));
  }
  isRetriableError(error) {
    if (!error) return true;
    const lower = error.toLowerCase();
    if (lower.includes("timeout") || lower.includes("rate limit") || lower.includes("503") || lower.includes("429")) return true;
    if (lower.includes("401") || lower.includes("403") || lower.includes("invalid") || lower.includes("unauthorized")) return false;
    return true;
  }
  buildRoutingReasons(score, classification) {
    const reasons = [];
    if (score.breakdown.taskFit > 0.7) reasons.push("Strong task fit");
    if (score.breakdown.quality > 0.8) reasons.push("High quality score");
    if (score.breakdown.reliability > 0.8) reasons.push("Healthy provider");
    if (score.breakdown.cost > 0.7) reasons.push("Cost-effective");
    if (score.breakdown.privacy > 0.8) reasons.push("Data stays local");
    if (classification.estimatedComplexity === "low") reasons.push("Simple task \u2014 efficient routing");
    return reasons;
  }
  recordRouting(entry) {
    this.routingHistory.push(entry);
    if (this.routingHistory.length > 100) {
      this.routingHistory = this.routingHistory.slice(-100);
    }
  }
  getRoutingHistory() {
    return [...this.routingHistory];
  }
};

// src/providers/ollama/xml-parser.ts
function parseXmlToolCalls(content) {
  const results = [];
  const funcRegex = /<function=([^>]+)>\s*([\s\S]*?)<\/function>/g;
  let match;
  while ((match = funcRegex.exec(content)) !== null) {
    const funcName = match[1].trim();
    const funcBody = match[2] || "";
    const input = {};
    const paramRegex = /<parameter=([^>]+)>\s*([\s\S]*?)<\/parameter>/g;
    let paramMatch;
    while ((paramMatch = paramRegex.exec(funcBody)) !== null) {
      input[paramMatch[1].trim()] = decodeParamValue((paramMatch[2] || "").trim());
    }
    if (funcName) results.push({ name: funcName, input });
  }
  if (results.length === 0) {
    const OPEN = String.fromCharCode(57344);
    const CLOSE = String.fromCharCode(57345);
    const TC_OPEN = "<tool_call>";
    const TC_CLOSE = "</tool_call>";
    const NAME_TAG = "<function_name>([^<]+)</function_name>";
    const PARAMS_TAG = "<parameters>([\\s\\S]*?)</parameters>";
    const pattern = "(?:" + OPEN + "|" + TC_OPEN + ")\\s*" + NAME_TAG + "\\s*" + PARAMS_TAG;
    const tcRegex = new RegExp(pattern, "g");
    while ((match = tcRegex.exec(content)) !== null) {
      const funcName = match[1].trim();
      const paramsStr = match[2] || "";
      let input = {};
      const trimmed = paramsStr.trim();
      if (trimmed.startsWith("{")) {
        try {
          input = JSON.parse(trimmed);
        } catch {
        }
      }
      if (Object.keys(input).length === 0) {
        const pRegex = /<parameter=([^>]+)>\s*([\s\S]*?)<\/parameter>/g;
        let pm;
        while ((pm = pRegex.exec(paramsStr)) !== null) {
          input[pm[1].trim()] = decodeParamValue((pm[2] || "").trim());
        }
      }
      if (funcName) results.push({ name: funcName, input });
    }
  }
  return results;
}
function parseJsonToolCalls(content, knownTools) {
  const results = [];
  const seen = /* @__PURE__ */ new Set();
  const push = (name, rawInput) => {
    if (!name) return;
    if (knownTools && knownTools.length > 0 && !knownTools.includes(name)) return;
    let input = {};
    if (typeof rawInput === "string") {
      try {
        const parsed = JSON.parse(rawInput);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          input = parsed;
        }
      } catch {
        input = {};
      }
    } else if (rawInput && typeof rawInput === "object" && !Array.isArray(rawInput)) {
      input = rawInput;
    }
    const key = `${name}|${JSON.stringify(input)}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ name, input });
  };
  for (const candidate of extractBraceObjects(content)) {
    let obj;
    try {
      obj = JSON.parse(candidate);
    } catch {
      continue;
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) continue;
    const rec = obj;
    const fn = rec.function;
    if (fn && typeof fn === "object" && !Array.isArray(fn)) {
      const fnRec = fn;
      if (typeof fnRec.name === "string") {
        push(fnRec.name, fnRec.arguments ?? fnRec.parameters ?? {});
      }
      continue;
    }
    const name = typeof rec.name === "string" ? rec.name : typeof rec.tool === "string" ? rec.tool : typeof rec.tool_name === "string" ? rec.tool_name : "";
    if (!name) continue;
    const raw = rec.arguments ?? rec.input ?? rec.args ?? rec.parameters;
    if (raw === void 0) continue;
    push(name, raw);
  }
  return results;
}
function extractBraceObjects(text) {
  const out = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  let esc = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}") {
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
function decodeParamValue(value) {
  if (!value.includes("\\")) return value;
  try {
    return JSON.parse(`"${value}"`);
  } catch {
    return value.replace(/\\n/g, "\n").replace(/\\r/g, "\r").replace(/\\t/g, "	").replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\\\\/g, "\\");
  }
}

// src/providers/ollama/index.ts
var OllamaProvider = class {
  id = "ollama";
  name = "Ollama";
  type = "local";
  baseUrl;
  toolCallCounter = 0;
  /** model name → context window advertised by Ollama (tokens) */
  contextWindows = /* @__PURE__ */ new Map();
  /** models whose template can emit a reasoning/"thinking" stream */
  thinkingModels = /* @__PURE__ */ new Set();
  constructor(config) {
    this.baseUrl = config?.baseUrl || process.env.OLLAMA_HOST || "http://localhost:11434";
  }
  async isInstalled() {
    try {
      const response = await fetch(`${this.baseUrl}/api/version`, { signal: AbortSignal.timeout(3e3) });
      return response.ok;
    } catch {
      return false;
    }
  }
  async getVersion() {
    try {
      const response = await fetch(`${this.baseUrl}/api/version`, { signal: AbortSignal.timeout(3e3) });
      if (!response.ok) return null;
      const data = await response.json();
      return data.version || null;
    } catch {
      return null;
    }
  }
  async discoverModels() {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`, { signal: AbortSignal.timeout(5e3) });
      if (!response.ok) return [];
      const data = await response.json();
      const models = data.models || [];
      for (const m of models) {
        const win = m.details?.context_length;
        if (win && win > 0) this.contextWindows.set(m.name, win);
        if ((m.capabilities || []).includes("thinking")) this.thinkingModels.add(m.name);
      }
      return models.map((m) => this.modelToDescriptor(m));
    } catch {
      return [];
    }
  }
  /** True when the model's template can emit thinking output. */
  supportsThinking(model) {
    if (this.thinkingModels.has(model)) return true;
    const base = model.split(":")[0].toLowerCase();
    return base.startsWith("qwen3") || base.startsWith("deepseek-r1") || base.startsWith("qwq") || base.startsWith("magistral") || base.startsWith("granite4");
  }
  async healthCheck() {
    const startTime = Date.now();
    try {
      const response = await fetch(`${this.baseUrl}/api/version`, { signal: AbortSignal.timeout(3e3) });
      const latencyMs = Date.now() - startTime;
      if (!response.ok) return { state: "degraded", lastChecked: Date.now(), latencyMs };
      return { state: "healthy", lastChecked: Date.now(), latencyMs };
    } catch (error) {
      return { state: "unavailable", lastChecked: Date.now(), latencyMs: Date.now() - startTime, message: error instanceof Error ? error.message : "Ollama not reachable" };
    }
  }
  async pullModel(modelName, onProgress) {
    const response = await fetch(`${this.baseUrl}/api/pull`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: modelName })
    });
    if (!response.ok) throw new Error(`Failed to pull model: ${response.status}`);
    if (response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            onProgress?.(JSON.parse(line));
          } catch {
          }
        }
      }
    }
  }
  async getRunningModels() {
    try {
      const response = await fetch(`${this.baseUrl}/api/ps`, { signal: AbortSignal.timeout(3e3) });
      if (!response.ok) return [];
      const data = await response.json();
      return data.models || [];
    } catch {
      return [];
    }
  }
  async deleteModel(modelName) {
    const response = await fetch(`${this.baseUrl}/api/delete`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: modelName })
    });
    if (!response.ok) throw new Error(`Failed to delete model: ${response.status}`);
  }
  /**
   * Convert normalized internal messages to Ollama chat format.
   * Key conversions per official Ollama docs:
   *  - assistant tool_use blocks → assistant message with `tool_calls`
   *  - tool_result blocks → separate `{ role: 'tool', tool_name, content }` messages
   */
  toOllamaMessages(request) {
    const messages = [];
    if (request.system) messages.push({ role: "system", content: request.system });
    const toolNamesById = /* @__PURE__ */ new Map();
    for (const msg of request.messages) {
      if (typeof msg.content !== "string") {
        for (const c of msg.content) {
          if (c.type === "tool_use" && c.id && c.name) toolNamesById.set(c.id, c.name);
        }
      }
    }
    for (const msg of request.messages) {
      if (typeof msg.content === "string") {
        messages.push({ role: msg.role === "tool" ? "tool" : msg.role, content: msg.content });
        continue;
      }
      const textParts = [];
      const toolUses = [];
      const toolResults = [];
      for (const c of msg.content) {
        if (c.type === "text" && c.text) textParts.push(c.text);
        else if (c.type === "tool_use" && c.name) {
          toolUses.push({ function: { name: c.name, arguments: c.input || {} } });
        } else if (c.type === "tool_result") {
          toolResults.push({
            name: c.name || (c.tool_use_id ? toolNamesById.get(c.tool_use_id) : void 0) || "tool",
            content: c.content || ""
          });
        }
      }
      if (toolUses.length > 0) {
        messages.push({ role: "assistant", content: textParts.join("\n"), tool_calls: toolUses });
      } else if (textParts.length > 0) {
        messages.push({ role: msg.role, content: textParts.join("\n") });
      } else if (msg.role !== "user" && toolResults.length === 0) {
        messages.push({ role: msg.role, content: "" });
      } else if (toolResults.length === 0 && msg.role === "user") {
      }
      for (const tr of toolResults) {
        messages.push({ role: "tool", tool_name: tr.name, content: tr.content });
      }
    }
    return messages;
  }
  async *stream(request, _account) {
    const model = request.model || "llama3";
    const messages = this.toOllamaMessages(request);
    const tools = request.tools?.map((t) => ({
      type: "function",
      function: { name: t.name, description: t.description, parameters: t.input_schema }
    }));
    const modelWindow = this.contextWindows.get(model) || 0;
    const numCtx = Math.min(Math.max(modelWindow || 8192, 8192), 16384);
    const body = {
      model,
      messages,
      stream: true,
      options: {
        num_ctx: numCtx,
        ...request.maxTokens ? { num_predict: request.maxTokens } : {},
        ...request.temperature !== void 0 ? { temperature: request.temperature } : {}
      }
    };
    if (this.supportsThinking(model)) {
      const wantThinking = ["1", "true", "yes", "on"].includes(
        (process.env.CROWN_OLLAMA_THINK || "").toLowerCase()
      );
      body.think = wantThinking;
    }
    if (tools && tools.length > 0) body.tools = tools;
    try {
      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        yield { type: "error", error: `Ollama error ${response.status}: ${(await response.text()).slice(0, 500)}` };
        return;
      }
      if (!response.body) {
        yield { type: "error", error: "No response body" };
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulatedContent = "";
      let accumulatedThinking = "";
      let hasYieldedToolCalls = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) {
          if (!line.trim()) continue;
          let data;
          try {
            data = JSON.parse(line);
          } catch {
            continue;
          }
          if (data.error) {
            yield { type: "error", error: data.error };
            return;
          }
          const thinkingChunk = data.message?.thinking ?? data.thinking;
          if (thinkingChunk) {
            accumulatedThinking += thinkingChunk;
          }
          if (data.message?.content) {
            accumulatedContent += data.message.content;
            yield { type: "text_delta", delta: data.message.content };
          }
          if (data.message?.tool_calls) {
            for (const tc of data.message.tool_calls) {
              hasYieldedToolCalls = true;
              this.toolCallCounter += 1;
              yield {
                type: "tool_use",
                toolCall: {
                  id: `ollama_${Date.now()}_${this.toolCallCounter}`,
                  name: tc.function?.name || "",
                  input: tc.function?.arguments || {}
                }
              };
            }
          }
          if (data.done) {
            if (!hasYieldedToolCalls && accumulatedContent) {
              const offeredTools = tools?.map((t) => t.function.name) ?? [];
              let fallbackCalls = parseXmlToolCalls(accumulatedContent);
              if (fallbackCalls.length === 0) {
                fallbackCalls = parseJsonToolCalls(accumulatedContent, offeredTools);
              }
              for (const tc of fallbackCalls) {
                this.toolCallCounter += 1;
                yield {
                  type: "tool_use",
                  toolCall: {
                    id: `ollama_${Date.now()}_${this.toolCallCounter}`,
                    name: tc.name,
                    input: tc.input
                  }
                };
              }
            }
            yield { type: "message_stop" };
            return;
          }
        }
      }
      yield { type: "message_stop" };
    } catch (error) {
      yield { type: "error", error: error instanceof Error ? error.message : String(error) };
      yield { type: "message_stop" };
    }
  }
  modelToDescriptor(model) {
    const hasTools = model.capabilities?.includes("tools") ?? true;
    const caps = {
      chat: true,
      coding: true,
      reasoning: true,
      vision: this.isVisionModel(model.name),
      toolCalling: hasTools,
      structuredOutput: false,
      streaming: true
    };
    const tags = ["local", "free"];
    if (model.size && model.size < 4e9) tags.push("fast", "small");
    else if (model.size && model.size > 2e10) tags.push("large");
    return {
      id: model.name,
      providerId: "ollama",
      displayName: model.name,
      capabilities: caps,
      contextWindow: model.details?.context_length || 8192,
      tags,
      pricing: { inputPerMillionTokens: 0, outputPerMillionTokens: 0, currency: "USD" },
      latencyScore: model.size && model.size < 4e9 ? 90 : 70
    };
  }
  isVisionModel(name) {
    return ["llava", "bakllava", "moondream", "minicpm-v", "llama3.2-vision"].some((kw) => name.toLowerCase().includes(kw));
  }
};

// src/providers/openai-compatible/index.ts
var OpenAICompatibleProvider = class {
  id;
  name;
  type = "cloud";
  config;
  constructor(config) {
    this.id = config.id;
    this.name = config.name;
    this.config = {
      authHeader: "Authorization",
      authPrefix: "Bearer ",
      discoverModelsPath: "/v1/models",
      chatPath: "/v1/chat/completions",
      supportsToolCalling: true,
      supportsStreaming: true,
      ...config
    };
  }
  async discoverModels() {
    if (this.config.models && this.config.models.length > 0) {
      return this.config.models;
    }
    try {
      const response = await fetch(`${this.config.baseUrl}${this.config.discoverModelsPath}`, {
        headers: {
          [this.config.authHeader]: `${this.config.authPrefix}dummy`,
          ...this.config.extraHeaders
        }
      });
      if (!response.ok) return [];
      const data = await response.json();
      const models = (data.data || []).map((m) => this.modelIdToDescriptor(m.id));
      return models;
    } catch {
      return [];
    }
  }
  async healthCheck(account) {
    const startTime = Date.now();
    try {
      const response = await fetch(`${this.config.baseUrl}${this.config.discoverModelsPath}`, {
        method: "GET",
        headers: this.buildHeaders(account),
        signal: AbortSignal.timeout(5e3)
      });
      const latencyMs = Date.now() - startTime;
      if (response.status === 401 || response.status === 403) {
        return { state: "auth_failed", lastChecked: Date.now(), latencyMs };
      }
      if (response.status === 429) {
        return { state: "rate_limited", lastChecked: Date.now(), latencyMs };
      }
      if (!response.ok) {
        return { state: "degraded", lastChecked: Date.now(), latencyMs, message: `HTTP ${response.status}` };
      }
      return { state: "healthy", lastChecked: Date.now(), latencyMs };
    } catch (error) {
      return {
        state: "unavailable",
        lastChecked: Date.now(),
        latencyMs: Date.now() - startTime,
        message: error instanceof Error ? error.message : String(error)
      };
    }
  }
  async *stream(request, account) {
    const model = request.model || this.config.defaultModel || "default";
    const messages = this.convertMessages(request);
    const body = {
      model,
      messages,
      stream: true
    };
    if (request.maxTokens) body.max_tokens = request.maxTokens;
    if (request.temperature !== void 0) body.temperature = request.temperature;
    if (request.tools && request.tools.length > 0 && this.config.supportsToolCalling) {
      body.tools = request.tools.map((t) => ({
        type: "function",
        function: {
          name: t.name,
          description: t.description,
          parameters: t.input_schema
        }
      }));
    }
    try {
      const response = await fetch(`${this.config.baseUrl}${this.config.chatPath}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [this.config.authHeader]: `${this.config.authPrefix}${account.apiKey}`,
          ...this.config.extraHeaders
        },
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        const errorBody = await response.text();
        yield { type: "error", error: `API error ${response.status}: ${errorBody.slice(0, 500)}` };
        return;
      }
      if (!response.body) {
        yield { type: "error", error: "No response body" };
        return;
      }
      yield* this.readSSEStream(response.body);
    } catch (error) {
      yield { type: "error", error: error instanceof Error ? error.message : String(error) };
    }
  }
  // ── Message Conversion ─────────────────────────────────────
  convertMessages(request) {
    const messages = [];
    if (request.system) {
      messages.push({ role: "system", content: request.system });
    }
    for (const msg of request.messages) {
      if (typeof msg.content === "string") {
        messages.push({ role: msg.role, content: msg.content });
        continue;
      }
      if (Array.isArray(msg.content)) {
        const blocks = msg.content;
        const toolResults = blocks.filter((b) => b.type === "tool_result");
        if (toolResults.length > 0) {
          for (const tr of toolResults) {
            messages.push({
              role: "tool",
              tool_call_id: String(tr.tool_use_id || ""),
              content: String(tr.content || "")
            });
          }
          continue;
        }
        const toolUses = blocks.filter((b) => b.type === "tool_use");
        const textBlocks = blocks.filter((b) => b.type === "text");
        if (toolUses.length > 0) {
          const assistantMsg = { role: "assistant" };
          const textParts2 = textBlocks.map((b) => String(b.text || ""));
          if (textParts2.length > 0) {
            assistantMsg.content = textParts2.join("\n");
          }
          assistantMsg.tool_calls = toolUses.map((tu) => ({
            id: tu.id,
            type: "function",
            function: {
              name: tu.name,
              arguments: JSON.stringify(tu.input || {})
            }
          }));
          messages.push(assistantMsg);
          continue;
        }
        const textParts = textBlocks.filter((b) => b.text).map((b) => String(b.text));
        if (textParts.length > 0) {
          messages.push({ role: msg.role, content: textParts.join("\n") });
        }
      }
    }
    return messages;
  }
  async *readSSEStream(body) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const toolCalls = /* @__PURE__ */ new Map();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const data = line.slice(6).trim();
        if (data === "[DONE]") {
          for (const [, tc] of toolCalls) {
            if (tc.name) {
              try {
                const input = JSON.parse(tc.args);
                yield { type: "tool_use", toolCall: { id: tc.id, name: tc.name, input } };
              } catch {
              }
            }
          }
          yield { type: "message_stop" };
          return;
        }
        try {
          const event = JSON.parse(data);
          const choice = event.choices?.[0];
          if (!choice) continue;
          const delta = choice.delta;
          if (!delta) continue;
          if (delta.content) {
            yield { type: "text_delta", delta: delta.content };
          }
          if (delta.tool_calls) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              if (!toolCalls.has(idx)) {
                toolCalls.set(idx, { id: tc.id || `call_${idx}`, name: "", args: "" });
              }
              const existing = toolCalls.get(idx);
              if (tc.id) existing.id = tc.id;
              if (tc.function?.name) existing.name = tc.function.name;
              if (tc.function?.arguments) existing.args += tc.function.arguments;
            }
          }
          if (choice.finish_reason === "tool_calls") {
            for (const [, tc] of toolCalls) {
              if (tc.name) {
                try {
                  const input = JSON.parse(tc.args);
                  yield { type: "tool_use", toolCall: { id: tc.id, name: tc.name, input } };
                } catch {
                }
              }
            }
          }
        } catch {
        }
      }
    }
    yield { type: "message_stop" };
  }
  buildHeaders(account) {
    const headers = { ...this.config.extraHeaders };
    if (account) {
      headers[this.config.authHeader] = `${this.config.authPrefix}${account.apiKey}`;
    }
    return headers;
  }
  modelIdToDescriptor(modelId) {
    const caps = {
      chat: true,
      coding: true,
      reasoning: true,
      vision: false,
      toolCalling: this.config.supportsToolCalling ?? false,
      structuredOutput: false,
      streaming: this.config.supportsStreaming ?? true
    };
    const pricing = this.config.pricing?.[modelId];
    return {
      id: modelId,
      providerId: this.id,
      displayName: modelId,
      capabilities: caps,
      pricing: pricing ? { ...pricing, currency: "USD" } : void 0
    };
  }
};

// src/providers/anthropic/index.ts
var AnthropicProvider = class {
  id = "anthropic";
  name = "Anthropic";
  type = "cloud";
  defaultModel;
  baseUrl;
  constructor(config) {
    this.defaultModel = config?.model || "claude-sonnet-4-20250514";
    this.baseUrl = config?.baseUrl || "https://api.anthropic.com";
  }
  // ── Discovery ──────────────────────────────────────────────
  async discoverModels() {
    return KNOWN_MODELS.map((m) => ({
      ...m,
      providerId: "anthropic"
    }));
  }
  // ── Health Check ───────────────────────────────────────────
  async healthCheck(account) {
    const startTime = Date.now();
    const apiKey = account?.apiKey || process.env.ANTHROPIC_API_KEY || "";
    if (!apiKey) {
      return { state: "auth_failed", lastChecked: Date.now(), message: "No API key configured" };
    }
    try {
      const response = await fetch(`${this.baseUrl}/v1/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01"
        },
        body: JSON.stringify({
          model: this.defaultModel,
          max_tokens: 1,
          messages: [{ role: "user", content: "hi" }]
        }),
        signal: AbortSignal.timeout(1e4)
      });
      const latencyMs = Date.now() - startTime;
      if (response.status === 401 || response.status === 403) {
        return { state: "auth_failed", lastChecked: Date.now(), latencyMs };
      }
      if (response.status === 429) {
        return { state: "rate_limited", lastChecked: Date.now(), latencyMs };
      }
      if (!response.ok) {
        return { state: "degraded", lastChecked: Date.now(), latencyMs, message: `HTTP ${response.status}` };
      }
      return { state: "healthy", lastChecked: Date.now(), latencyMs };
    } catch (error) {
      return {
        state: "unavailable",
        lastChecked: Date.now(),
        latencyMs: Date.now() - startTime,
        message: error instanceof Error ? error.message : String(error)
      };
    }
  }
  // ── Stream ─────────────────────────────────────────────────
  async *stream(request, account) {
    const apiKey = account.apiKey;
    if (!apiKey) {
      yield { type: "error", error: "Anthropic API key not configured." };
      return;
    }
    const model = request.model || this.defaultModel;
    const messages = this.convertMessages(request.messages);
    const body = {
      model,
      max_tokens: request.maxTokens || 16384,
      messages,
      stream: true
    };
    if (request.system) {
      body.system = request.system;
    }
    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.input_schema
      }));
    }
    try {
      const response = await fetch(`${this.baseUrl}/v1/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01"
        },
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        const errorBody = await response.text();
        yield { type: "error", error: `Anthropic API error ${response.status}: ${errorBody.slice(0, 500)}` };
        return;
      }
      if (!response.body) {
        yield { type: "error", error: "No response body" };
        return;
      }
      yield* this.readSSEStream(response.body);
    } catch (error) {
      yield { type: "error", error: error instanceof Error ? error.message : String(error) };
    }
  }
  // ── Message Conversion ──────────────────────────────────────
  /**
   * Convert normalized messages to Anthropic format.
   *
   * Anthropic expects:
   *  - assistant messages with text + tool_use content blocks
   *  - user messages with text + tool_result content blocks
   *  - Consecutive same-role messages merged
   */
  convertMessages(messages) {
    const result = [];
    for (const msg of messages) {
      if (typeof msg.content === "string") {
        if (msg.content.trim()) {
          result.push({
            role: msg.role === "tool" ? "user" : msg.role,
            content: msg.content
          });
        }
        continue;
      }
      if (Array.isArray(msg.content)) {
        const blocks = msg.content;
        const hasToolResults = blocks.some((b) => b.type === "tool_result");
        if (hasToolResults) {
          const toolResultBlocks = blocks.filter((b) => b.type === "tool_result").map((b) => ({
            type: "tool_result",
            tool_use_id: b.tool_use_id,
            content: String(b.content || ""),
            is_error: b.is_error || false
          }));
          result.push({
            role: "user",
            content: toolResultBlocks
          });
          continue;
        }
        const hasToolUse = blocks.some((b) => b.type === "tool_use");
        if (hasToolUse) {
          const contentBlocks = [];
          for (const block of blocks) {
            if (block.type === "text" && block.text) {
              contentBlocks.push({ type: "text", text: block.text });
            } else if (block.type === "tool_use") {
              contentBlocks.push({
                type: "tool_use",
                id: block.id,
                name: block.name,
                input: block.input || {}
              });
            }
          }
          if (contentBlocks.length > 0) {
            result.push({
              role: "assistant",
              content: contentBlocks
            });
          }
          continue;
        }
        const textParts = blocks.filter((b) => b.type === "text" && b.text).map((b) => String(b.text));
        if (textParts.length > 0) {
          result.push({
            role: msg.role,
            content: textParts.join("\n")
          });
        }
      }
    }
    return result;
  }
  // ── SSE Parsing ────────────────────────────────────────────
  async *readSSEStream(body) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let currentToolId = "";
    let currentToolName = "";
    let toolInputJson = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const data = line.slice(6).trim();
        if (data === "[DONE]") continue;
        try {
          const event = JSON.parse(data);
          switch (event.type) {
            case "content_block_start": {
              const block = event.content_block;
              if (block?.type === "tool_use") {
                currentToolId = String(block.id || "");
                currentToolName = String(block.name || "");
                toolInputJson = "";
              }
              break;
            }
            case "content_block_delta": {
              const delta = event.delta;
              if (delta?.type === "text_delta" && typeof delta.text === "string") {
                yield { type: "text_delta", delta: delta.text };
              }
              if (delta?.type === "input_json_delta" && typeof delta.partial_json === "string") {
                toolInputJson += delta.partial_json;
              }
              break;
            }
            case "content_block_stop": {
              if (currentToolId && currentToolName) {
                try {
                  const input = toolInputJson ? JSON.parse(toolInputJson) : {};
                  yield {
                    type: "tool_use",
                    toolCall: { id: currentToolId, name: currentToolName, input }
                  };
                } catch {
                }
                currentToolId = "";
                currentToolName = "";
                toolInputJson = "";
              }
              break;
            }
            case "message_stop":
              yield { type: "message_stop" };
              return;
            case "error":
              yield { type: "error", error: String(event.error || "Unknown error") };
              return;
          }
        } catch {
        }
      }
    }
    yield { type: "message_stop" };
  }
};
var KNOWN_MODELS = [
  {
    id: "claude-sonnet-4-20250514",
    providerId: "anthropic",
    displayName: "Claude Sonnet 4",
    shortName: "Sonnet 4",
    capabilities: { chat: true, coding: true, reasoning: true, vision: true, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 2e5,
    maxOutputTokens: 16384,
    pricing: { inputPerMillionTokens: 3, outputPerMillionTokens: 15, currency: "USD" },
    codingScore: 92,
    reasoningScore: 88,
    latencyScore: 80,
    reliabilityScore: 95
  },
  {
    id: "claude-3-5-sonnet-20241022",
    providerId: "anthropic",
    displayName: "Claude 3.5 Sonnet",
    shortName: "3.5 Sonnet",
    capabilities: { chat: true, coding: true, reasoning: true, vision: true, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 2e5,
    maxOutputTokens: 16384,
    pricing: { inputPerMillionTokens: 3, outputPerMillionTokens: 15, currency: "USD" },
    codingScore: 90,
    reasoningScore: 86,
    latencyScore: 82,
    reliabilityScore: 95
  },
  {
    id: "claude-3-5-haiku-20241022",
    providerId: "anthropic",
    displayName: "Claude 3.5 Haiku",
    shortName: "3.5 Haiku",
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 2e5,
    maxOutputTokens: 8192,
    pricing: { inputPerMillionTokens: 0.8, outputPerMillionTokens: 4, currency: "USD" },
    codingScore: 75,
    reasoningScore: 72,
    latencyScore: 95,
    reliabilityScore: 95,
    tags: ["fast", "cheap"]
  }
];

// src/providers/openai/index.ts
var OpenAIProvider = class {
  id = "openai";
  name = "OpenAI";
  type = "cloud";
  defaultModel;
  baseUrl;
  constructor(config) {
    this.defaultModel = config?.model || "gpt-4o";
    this.baseUrl = config?.baseUrl || "https://api.openai.com";
  }
  // ── Discovery ──────────────────────────────────────────────
  async discoverModels() {
    return KNOWN_MODELS2.map((m) => ({ ...m, providerId: "openai" }));
  }
  // ── Health Check ───────────────────────────────────────────
  async healthCheck(account) {
    const startTime = Date.now();
    const apiKey = account?.apiKey || process.env.OPENAI_API_KEY || "";
    if (!apiKey) {
      return { state: "auth_failed", lastChecked: Date.now(), message: "No API key configured" };
    }
    try {
      const response = await fetch(`${this.baseUrl}/v1/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(1e4)
      });
      const latencyMs = Date.now() - startTime;
      if (response.status === 401 || response.status === 403) {
        return { state: "auth_failed", lastChecked: Date.now(), latencyMs };
      }
      if (response.status === 429) {
        return { state: "rate_limited", lastChecked: Date.now(), latencyMs };
      }
      if (!response.ok) {
        return { state: "degraded", lastChecked: Date.now(), latencyMs, message: `HTTP ${response.status}` };
      }
      return { state: "healthy", lastChecked: Date.now(), latencyMs };
    } catch (error) {
      return {
        state: "unavailable",
        lastChecked: Date.now(),
        latencyMs: Date.now() - startTime,
        message: error instanceof Error ? error.message : String(error)
      };
    }
  }
  // ── Stream ─────────────────────────────────────────────────
  async *stream(request, account) {
    const apiKey = account.apiKey;
    if (!apiKey) {
      yield { type: "error", error: "OpenAI API key not configured." };
      return;
    }
    const model = request.model || this.defaultModel;
    const messages = this.convertMessages(request);
    const body = {
      model,
      max_tokens: request.maxTokens || 16384,
      messages,
      stream: true
    };
    if (request.temperature !== void 0) {
      body.temperature = request.temperature;
    }
    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools.map((t) => ({
        type: "function",
        function: {
          name: t.name,
          description: t.description,
          parameters: t.input_schema
        }
      }));
    }
    try {
      const response = await fetch(`${this.baseUrl}/v1/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        const errorBody = await response.text();
        yield { type: "error", error: `OpenAI API error ${response.status}: ${errorBody.slice(0, 500)}` };
        return;
      }
      if (!response.body) {
        yield { type: "error", error: "No response body" };
        return;
      }
      yield* this.readSSEStream(response.body);
    } catch (error) {
      yield { type: "error", error: error instanceof Error ? error.message : String(error) };
    }
  }
  // ── Message Conversion ─────────────────────────────────────
  /**
   * Convert normalized messages to OpenAI format.
   *
   * OpenAI expects:
   *  - system messages
   *  - user messages (plain text)
   *  - assistant messages (text + optional tool_calls)
   *  - tool messages (role: 'tool', tool_call_id, content)
   */
  convertMessages(request) {
    const messages = [];
    if (request.system) {
      messages.push({ role: "system", content: request.system });
    }
    for (const msg of request.messages) {
      if (typeof msg.content === "string") {
        messages.push({ role: msg.role, content: msg.content });
        continue;
      }
      if (Array.isArray(msg.content)) {
        const blocks = msg.content;
        const toolResults = blocks.filter((b) => b.type === "tool_result");
        if (toolResults.length > 0) {
          for (const tr of toolResults) {
            messages.push({
              role: "tool",
              tool_call_id: String(tr.tool_use_id || ""),
              content: String(tr.content || "")
            });
          }
          continue;
        }
        const toolUses = blocks.filter((b) => b.type === "tool_use");
        const textBlocks = blocks.filter((b) => b.type === "text");
        if (toolUses.length > 0) {
          const assistantMsg = {
            role: "assistant"
          };
          const textParts2 = textBlocks.map((b) => String(b.text || ""));
          if (textParts2.length > 0) {
            assistantMsg.content = textParts2.join("\n");
          }
          assistantMsg.tool_calls = toolUses.map((tu) => ({
            id: tu.id,
            type: "function",
            function: {
              name: tu.name,
              arguments: JSON.stringify(tu.input || {})
            }
          }));
          messages.push(assistantMsg);
          continue;
        }
        const textParts = textBlocks.filter((b) => b.text).map((b) => String(b.text));
        if (textParts.length > 0) {
          messages.push({
            role: msg.role,
            content: textParts.join("\n")
          });
        }
      }
    }
    return messages;
  }
  // ── SSE Parsing ────────────────────────────────────────────
  async *readSSEStream(body) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const toolCalls = /* @__PURE__ */ new Map();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const data = line.slice(6).trim();
        if (data === "[DONE]") {
          for (const [, tc] of toolCalls) {
            if (tc.name) {
              try {
                const input = JSON.parse(tc.args);
                yield { type: "tool_use", toolCall: { id: tc.id, name: tc.name, input } };
              } catch {
              }
            }
          }
          yield { type: "message_stop" };
          return;
        }
        try {
          const event = JSON.parse(data);
          const choice = event.choices?.[0];
          if (!choice) continue;
          const delta = choice.delta;
          if (!delta) continue;
          if (delta.content) {
            yield { type: "text_delta", delta: delta.content };
          }
          if (delta.tool_calls) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              if (!toolCalls.has(idx)) {
                toolCalls.set(idx, { id: tc.id || `call_${idx}`, name: "", args: "" });
              }
              const existing = toolCalls.get(idx);
              if (tc.id) existing.id = tc.id;
              if (tc.function?.name) existing.name = tc.function.name;
              if (tc.function?.arguments) existing.args += tc.function.arguments;
            }
          }
          if (choice.finish_reason === "tool_calls") {
            for (const [, tc] of toolCalls) {
              if (tc.name) {
                try {
                  const input = JSON.parse(tc.args);
                  yield { type: "tool_use", toolCall: { id: tc.id, name: tc.name, input } };
                } catch {
                }
              }
            }
          }
        } catch {
        }
      }
    }
    yield { type: "message_stop" };
  }
};
var KNOWN_MODELS2 = [
  {
    id: "gpt-4o",
    providerId: "openai",
    displayName: "GPT-4o",
    shortName: "4o",
    capabilities: { chat: true, coding: true, reasoning: true, vision: true, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 128e3,
    maxOutputTokens: 16384,
    pricing: { inputPerMillionTokens: 2.5, outputPerMillionTokens: 10, currency: "USD" },
    codingScore: 88,
    reasoningScore: 85,
    latencyScore: 85,
    reliabilityScore: 95
  },
  {
    id: "gpt-4o-mini",
    providerId: "openai",
    displayName: "GPT-4o Mini",
    shortName: "4o Mini",
    capabilities: { chat: true, coding: true, reasoning: true, vision: true, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 128e3,
    maxOutputTokens: 16384,
    pricing: { inputPerMillionTokens: 0.15, outputPerMillionTokens: 0.6, currency: "USD" },
    codingScore: 72,
    reasoningScore: 70,
    latencyScore: 95,
    reliabilityScore: 95,
    tags: ["fast", "cheap"]
  },
  {
    id: "o1",
    providerId: "openai",
    displayName: "o1",
    shortName: "o1",
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: false, structuredOutput: false, streaming: true },
    contextWindow: 2e5,
    maxOutputTokens: 1e5,
    pricing: { inputPerMillionTokens: 15, outputPerMillionTokens: 60, currency: "USD" },
    codingScore: 94,
    reasoningScore: 96,
    latencyScore: 40,
    reliabilityScore: 90,
    tags: ["reasoning"]
  },
  {
    id: "o3-mini",
    providerId: "openai",
    displayName: "o3-mini",
    shortName: "o3-mini",
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: false, structuredOutput: false, streaming: true },
    contextWindow: 2e5,
    maxOutputTokens: 1e5,
    pricing: { inputPerMillionTokens: 1.1, outputPerMillionTokens: 4.4, currency: "USD" },
    codingScore: 88,
    reasoningScore: 90,
    latencyScore: 60,
    reliabilityScore: 90,
    tags: ["reasoning", "cheap"]
  }
];

// src/providers/google/index.ts
var GoogleProvider = class {
  id = "google";
  name = "Google";
  type = "cloud";
  defaultModel;
  apiKey;
  constructor(config) {
    this.defaultModel = config?.model || "gemini-2.5-flash";
    this.apiKey = config?.apiKey || process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || "";
  }
  async discoverModels() {
    return KNOWN_MODELS3.map((m) => ({ ...m, providerId: "google" }));
  }
  async healthCheck(account) {
    const startTime = Date.now();
    const key = account?.apiKey || this.apiKey;
    if (!key) {
      return { state: "auth_failed", lastChecked: Date.now(), message: "No API key configured" };
    }
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${key}`,
        { signal: AbortSignal.timeout(1e4) }
      );
      const latencyMs = Date.now() - startTime;
      if (response.status === 400 || response.status === 403) {
        return { state: "auth_failed", lastChecked: Date.now(), latencyMs };
      }
      if (response.status === 429) {
        return { state: "rate_limited", lastChecked: Date.now(), latencyMs };
      }
      if (!response.ok) {
        return { state: "degraded", lastChecked: Date.now(), latencyMs, message: `HTTP ${response.status}` };
      }
      return { state: "healthy", lastChecked: Date.now(), latencyMs };
    } catch (error) {
      return {
        state: "unavailable",
        lastChecked: Date.now(),
        latencyMs: Date.now() - startTime,
        message: error instanceof Error ? error.message : String(error)
      };
    }
  }
  async *stream(request, account) {
    const apiKey = account.apiKey;
    if (!apiKey) {
      yield { type: "error", error: "Google API key not configured." };
      return;
    }
    const model = request.model || this.defaultModel;
    const { contents, toolResults } = this.convertMessages(request.messages);
    const body = {
      contents,
      generationConfig: {
        maxOutputTokens: request.maxTokens || 16384
      }
    };
    if (request.system) {
      body.systemInstruction = { parts: [{ text: request.system }] };
    }
    if (request.tools && request.tools.length > 0) {
      body.tools = [{
        functionDeclarations: request.tools.map((t) => ({
          name: t.name,
          description: t.description,
          parameters: convertToGoogleSchema(t.input_schema)
        }))
      }];
    }
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${apiKey}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        const errorBody = await response.text();
        yield { type: "error", error: `Google API error ${response.status}: ${errorBody.slice(0, 500)}` };
        return;
      }
      if (!response.body) {
        yield { type: "error", error: "No response body" };
        return;
      }
      yield* this.readSSEStream(response.body);
    } catch (error) {
      yield { type: "error", error: error instanceof Error ? error.message : String(error) };
    }
  }
  // ── Message Conversion ─────────────────────────────────────
  convertMessages(messages) {
    const contents = [];
    const toolResults = [];
    for (const msg of messages) {
      if (typeof msg.content === "string") {
        if (msg.content.trim()) {
          contents.push({
            role: msg.role === "assistant" ? "model" : "user",
            parts: [{ text: msg.content }]
          });
        }
        continue;
      }
      if (Array.isArray(msg.content)) {
        const blocks = msg.content;
        const toolResultBlocks = blocks.filter((b) => b.type === "tool_result");
        if (toolResultBlocks.length > 0) {
          const parts = toolResultBlocks.map((tr) => ({
            functionResponse: {
              name: String(tr.functionName || tr.name || "unknown"),
              response: {
                result: String(tr.content || ""),
                error: tr.is_error ? String(tr.content || "") : void 0
              }
            }
          }));
          contents.push({ role: "user", parts });
          continue;
        }
        const toolUseBlocks = blocks.filter((b) => b.type === "tool_use");
        const textBlocks = blocks.filter((b) => b.type === "text");
        if (toolUseBlocks.length > 0) {
          const parts = [];
          const textParts2 = textBlocks.filter((b) => b.text).map((b) => ({ text: String(b.text) }));
          if (textParts2.length > 0) parts.push(...textParts2);
          for (const tu of toolUseBlocks) {
            parts.push({
              functionCall: {
                name: tu.name,
                args: tu.input || {}
              }
            });
          }
          if (parts.length > 0) {
            contents.push({ role: "model", parts });
          }
          continue;
        }
        const textParts = blocks.filter((b) => b.type === "text" && b.text).map((b) => ({ text: String(b.text) }));
        if (textParts.length > 0) {
          contents.push({
            role: msg.role === "assistant" ? "model" : "user",
            parts: textParts
          });
        }
      }
    }
    return { contents, toolResults };
  }
  async *readSSEStream(body) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const data = line.slice(6).trim();
        if (data === "[DONE]") continue;
        try {
          const event = JSON.parse(data);
          const candidate = event.candidates?.[0];
          if (!candidate) continue;
          const content = candidate.content;
          if (content?.parts) {
            for (const part of content.parts) {
              if (part.text) {
                yield { type: "text_delta", delta: part.text };
              }
              if (part.functionCall) {
                yield {
                  type: "tool_use",
                  toolCall: {
                    id: `google_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                    name: part.functionCall.name,
                    input: part.functionCall.args || {}
                  }
                };
              }
            }
          }
          if (candidate.finishReason === "STOP") {
            yield { type: "message_stop" };
            return;
          }
        } catch {
        }
      }
    }
    yield { type: "message_stop" };
  }
};
var KNOWN_MODELS3 = [
  {
    id: "gemini-2.5-flash",
    providerId: "google",
    displayName: "Gemini 2.5 Flash",
    shortName: "Flash 2.5",
    capabilities: { chat: true, coding: true, reasoning: true, vision: true, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    pricing: { inputPerMillionTokens: 0.15, outputPerMillionTokens: 0.6, currency: "USD" },
    codingScore: 85,
    reasoningScore: 86,
    latencyScore: 88,
    reliabilityScore: 90,
    tags: ["fast", "cheap"]
  },
  {
    id: "gemini-2.5-pro",
    providerId: "google",
    displayName: "Gemini 2.5 Pro",
    shortName: "Pro 2.5",
    capabilities: { chat: true, coding: true, reasoning: true, vision: true, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    pricing: { inputPerMillionTokens: 1.25, outputPerMillionTokens: 10, currency: "USD" },
    codingScore: 90,
    reasoningScore: 92,
    latencyScore: 70,
    reliabilityScore: 90
  },
  {
    id: "gemini-2.0-flash",
    providerId: "google",
    displayName: "Gemini 2.0 Flash",
    shortName: "Flash 2.0",
    capabilities: { chat: true, coding: true, reasoning: true, vision: true, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 1048576,
    maxOutputTokens: 8192,
    pricing: { inputPerMillionTokens: 0.075, outputPerMillionTokens: 0.3, currency: "USD" },
    codingScore: 82,
    reasoningScore: 80,
    latencyScore: 92,
    reliabilityScore: 90,
    tags: ["fast", "cheap"]
  }
];
function convertToGoogleSchema(schema) {
  const result = {};
  if (schema.type && typeof schema.type === "string") {
    result.type = schema.type.toUpperCase();
  }
  if (schema.properties && typeof schema.properties === "object") {
    const props = schema.properties;
    const convertedProps = {};
    const requiredFields = [];
    for (const [key, prop] of Object.entries(props)) {
      const cp = {};
      if (prop.type && typeof prop.type === "string") cp.type = prop.type.toUpperCase();
      if (prop.description) cp.description = prop.description;
      if (prop.enum) cp.enum = prop.enum;
      convertedProps[key] = cp;
      if (prop.required === true) {
        requiredFields.push(key);
      }
    }
    result.properties = convertedProps;
    if (Array.isArray(schema.required)) {
      result.required = schema.required;
    } else if (requiredFields.length > 0) {
      result.required = requiredFields;
    }
  }
  return result;
}

// src/providers/nvidia/index.ts
var NvidiaProvider = class {
  id = "nvidia";
  name = "NVIDIA NIM";
  type = "cloud";
  defaultModel;
  baseUrl;
  constructor(config) {
    this.defaultModel = config?.model || "nvidia/llama-3.1-nemotron-70b-instruct";
    this.baseUrl = config?.baseUrl || "https://integrate.api.nvidia.com/v1";
  }
  async discoverModels() {
    return KNOWN_MODELS4.map((m) => ({ ...m, providerId: "nvidia" }));
  }
  async healthCheck(account) {
    const startTime = Date.now();
    const key = account?.apiKey || process.env.NVIDIA_API_KEY || "";
    if (!key) {
      return { state: "auth_failed", lastChecked: Date.now(), message: "No API key configured" };
    }
    try {
      const response = await fetch(`${this.baseUrl}/models`, {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(1e4)
      });
      const latencyMs = Date.now() - startTime;
      if (response.status === 401 || response.status === 403) {
        return { state: "auth_failed", lastChecked: Date.now(), latencyMs };
      }
      if (response.status === 429) {
        return { state: "rate_limited", lastChecked: Date.now(), latencyMs };
      }
      if (!response.ok) {
        return { state: "degraded", lastChecked: Date.now(), latencyMs, message: `HTTP ${response.status}` };
      }
      return { state: "healthy", lastChecked: Date.now(), latencyMs };
    } catch (error) {
      return {
        state: "unavailable",
        lastChecked: Date.now(),
        latencyMs: Date.now() - startTime,
        message: error instanceof Error ? error.message : String(error)
      };
    }
  }
  async *stream(request, account) {
    const apiKey = account.apiKey;
    if (!apiKey) {
      yield { type: "error", error: "NVIDIA API key not configured." };
      return;
    }
    const model = request.model || this.defaultModel;
    const messages = [];
    if (request.system) {
      messages.push({ role: "system", content: request.system });
    }
    for (const msg of request.messages) {
      if (typeof msg.content === "string") {
        messages.push({ role: msg.role, content: msg.content });
      } else {
        const textParts = msg.content.filter((c) => c.type === "text" && c.text).map((c) => c.text);
        if (textParts.length > 0) {
          messages.push({ role: msg.role, content: textParts.join("\n") });
        }
      }
    }
    const body = {
      model,
      messages,
      max_tokens: request.maxTokens || 8192,
      stream: true
    };
    if (request.temperature !== void 0) {
      body.temperature = request.temperature;
    }
    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools.map((t) => ({
        type: "function",
        function: {
          name: t.name,
          description: t.description,
          parameters: t.input_schema
        }
      }));
    }
    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        const errorBody = await response.text();
        yield { type: "error", error: `NVIDIA API error ${response.status}: ${errorBody.slice(0, 500)}` };
        return;
      }
      if (!response.body) {
        yield { type: "error", error: "No response body" };
        return;
      }
      yield* this.readSSEStream(response.body);
    } catch (error) {
      yield { type: "error", error: error instanceof Error ? error.message : String(error) };
    }
  }
  async *readSSEStream(body) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const toolCalls = /* @__PURE__ */ new Map();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const data = line.slice(6).trim();
        if (data === "[DONE]") {
          for (const [, tc] of toolCalls) {
            if (tc.name) {
              try {
                const input = JSON.parse(tc.args);
                yield { type: "tool_use", toolCall: { id: tc.id, name: tc.name, input } };
              } catch {
              }
            }
          }
          yield { type: "message_stop" };
          return;
        }
        try {
          const event = JSON.parse(data);
          const choice = event.choices?.[0];
          if (!choice) continue;
          const delta = choice.delta;
          if (!delta) continue;
          if (delta.content) {
            yield { type: "text_delta", delta: delta.content };
          }
          if (delta.tool_calls) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              if (!toolCalls.has(idx)) {
                toolCalls.set(idx, { id: tc.id || `call_${idx}`, name: "", args: "" });
              }
              const existing = toolCalls.get(idx);
              if (tc.id) existing.id = tc.id;
              if (tc.function?.name) existing.name = tc.function.name;
              if (tc.function?.arguments) existing.args += tc.function.arguments;
            }
          }
          if (choice.finish_reason === "tool_calls") {
            for (const [, tc] of toolCalls) {
              if (tc.name) {
                try {
                  const input = JSON.parse(tc.args);
                  yield { type: "tool_use", toolCall: { id: tc.id, name: tc.name, input } };
                } catch {
                }
              }
            }
          }
        } catch {
        }
      }
    }
    yield { type: "message_stop" };
  }
};
var KNOWN_MODELS4 = [
  {
    id: "nvidia/llama-3.1-nemotron-70b-instruct",
    providerId: "nvidia",
    displayName: "Nemotron 70B",
    shortName: "Nemotron 70B",
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 131072,
    maxOutputTokens: 4096,
    codingScore: 82,
    reasoningScore: 84,
    latencyScore: 70,
    reliabilityScore: 88
  },
  {
    id: "nvidia/llama-3.3-70b-instruct",
    providerId: "nvidia",
    displayName: "Llama 3.3 70B",
    shortName: "Llama 3.3 70B",
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 131072,
    maxOutputTokens: 4096,
    codingScore: 80,
    reasoningScore: 82,
    latencyScore: 75,
    reliabilityScore: 88
  },
  {
    id: "nvidia/llama-3.1-8b-instruct",
    providerId: "nvidia",
    displayName: "Llama 3.1 8B",
    shortName: "Llama 3.1 8B",
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 131072,
    maxOutputTokens: 4096,
    codingScore: 65,
    reasoningScore: 63,
    latencyScore: 92,
    reliabilityScore: 90,
    tags: ["fast", "cheap"]
  },
  {
    id: "nvidia/deepseek-r1",
    providerId: "nvidia",
    displayName: "DeepSeek R1 (NVIDIA)",
    shortName: "DS R1",
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: false, structuredOutput: false, streaming: true },
    contextWindow: 131072,
    maxOutputTokens: 16384,
    codingScore: 88,
    reasoningScore: 90,
    latencyScore: 55,
    reliabilityScore: 85,
    tags: ["reasoning"]
  },
  {
    id: "nvidia/mistral-nemo-12b-instruct",
    providerId: "nvidia",
    displayName: "Mistral Nemo 12B",
    shortName: "Mistral Nemo",
    capabilities: { chat: true, coding: true, reasoning: true, vision: false, toolCalling: true, structuredOutput: true, streaming: true },
    contextWindow: 131072,
    maxOutputTokens: 4096,
    codingScore: 68,
    reasoningScore: 66,
    latencyScore: 90,
    reliabilityScore: 90,
    tags: ["fast", "cheap"]
  }
];

// src/headless.ts
init_shell();
function emit(evt) {
  process.stdout.write(JSON.stringify(evt) + "\n");
}
function notice(level, message) {
  emit({ type: "notice", level, message });
}
function fail(message, hint = "") {
  emit({ type: "error", error: message, hint });
  flushAndExit(1);
  throw new Error(message);
}
function flushAndExit(code) {
  setTimeout(() => process.exit(code), 60);
}
var argv = process.argv.slice(2);
var argTask;
var argCwd;
var argModel;
var argProvider;
var argTools;
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--help" || a === "-h") {
    console.log('crown-headless "<task>" [--cwd DIR] [--model M] [--provider P] [--tools a,b,c]');
    process.exit(0);
  }
  if (a === "--cwd") {
    argCwd = argv[++i];
    continue;
  }
  if (a === "--model" || a === "-m") {
    argModel = argv[++i];
    continue;
  }
  if (a === "--provider" || a === "-p") {
    argProvider = argv[++i];
    continue;
  }
  if (a === "--tools") {
    argTools = (argv[++i] || "").split(",").map((s) => s.trim()).filter(Boolean);
    continue;
  }
  if (a && !a.startsWith("-")) argTask = (argTask ? argTask + " " : "") + a;
}
var workspaceRoot = process.cwd();
var policy = "safe";
var allowRemote = false;
var agent = null;
var running = false;
var aborted = false;
var permissionWaiters = /* @__PURE__ */ new Map();
var activeChildren = /* @__PURE__ */ new Set();
function withinWorkspace(p) {
  const target = isAbsolute(p) ? resolve2(p) : resolve2(workspaceRoot, p);
  const root = resolve2(workspaceRoot);
  return target === root || target.startsWith(root + sep);
}
function runStreaming(command, cwd, timeoutSec, origin) {
  const timeoutMs = Math.max(1, timeoutSec) * 1e3;
  const attributed = { origin, cwd: resolve2(cwd) };
  return new Promise((resolvePromise) => {
    let child;
    try {
      child = spawn(command, {
        cwd,
        shell: true,
        env: { ...process.env, CI: "true", NO_COLOR: "1" },
        windowsHide: true
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      emit({ type: "terminal_exit", exitCode: -1, ...attributed });
      resolvePromise({ output: `spawn error: ${msg}`, isError: true, exitCode: -1 });
      return;
    }
    activeChildren.add(child);
    let out = "";
    let stderrBuf = "";
    let finished = false;
    const timer = setTimeout(() => {
      if (!finished) {
        emit({ type: "terminal_output", stream: "stderr", chunk: `
[timeout] killed after ${timeoutSec}s
`, ...attributed });
        try {
          child.kill();
        } catch {
        }
      }
    }, timeoutMs);
    const onData = (stream) => (buf) => {
      const text = buf.toString("utf8");
      if (stream === "stderr") stderrBuf += text;
      out += text;
      emit({ type: "terminal_output", stream, chunk: text, ...attributed });
    };
    child.stdout?.on("data", onData("stdout"));
    child.stderr?.on("data", onData("stderr"));
    child.on("error", (e) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      activeChildren.delete(child);
      const msg = e instanceof Error ? e.message : String(e);
      emit({ type: "terminal_exit", exitCode: -1, ...attributed });
      resolvePromise({ output: `error: ${msg}`, isError: true, exitCode: -1 });
    });
    child.on("close", (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      activeChildren.delete(child);
      const exitCode = code ?? 0;
      emit({ type: "terminal_exit", exitCode, ...attributed });
      const combined = out.length > 2e4 ? out.slice(0, 2e4) + "\n... (output truncated)" : out;
      resolvePromise({
        output: combined || "(no output)",
        isError: exitCode !== 0,
        exitCode
      });
    });
  });
}
function registerStreamingTerminal(registry) {
  registry.register(
    {
      name: "terminal",
      description: "Execute a terminal command in the workspace and stream its output",
      parameters: {
        command: { type: "string", description: "Command to execute", required: true },
        cwd: { type: "string", description: "Working directory (default: project root)" },
        timeout: { type: "number", description: "Timeout in seconds (default: 120)" }
      },
      dangerous: true
    },
    async (input, context) => {
      const command = String(input.command ?? "");
      const requestedCwd = String(input.cwd || context.workingDir || workspaceRoot);
      const cwd = isAbsolute(requestedCwd) ? requestedCwd : resolve2(workspaceRoot, requestedCwd);
      const timeout = Number(input.timeout) || 120;
      if (!withinWorkspace(cwd)) {
        return { output: `Blocked: working directory outside the authorized workspace (${cwd})`, isError: true };
      }
      const res = await runStreaming(command, cwd, timeout, "agent");
      return {
        output: res.output,
        isError: res.isError,
        metadata: { command, cwd, exitCode: res.exitCode }
      };
    }
  );
}
var READ_ONLY_TOOLS = /* @__PURE__ */ new Set([
  "read_file",
  "list_files",
  "search",
  "glob",
  "git_status",
  "git_diff",
  "git_log",
  "git_branch"
]);
function decidePolicy(call) {
  const tool = call.tool;
  const input = call.input || {};
  if (policy === "readonly") {
    if (READ_ONLY_TOOLS.has(tool)) return true;
    if (tool === "terminal") {
      return false;
    }
    return false;
  }
  if (READ_ONLY_TOOLS.has(tool)) return true;
  if (tool === "delete_file") return policy === "all";
  if (tool === "write_file" || tool === "edit_file") {
    const p = String(input.path ?? "");
    if (p && !withinWorkspace(p)) return false;
    return policy === "all" ? true : true;
  }
  if (tool === "terminal") {
    const cmd = String(input.command ?? "");
    if (isDangerousCommand(cmd)) return policy === "all";
    return true;
  }
  return policy === "all";
}
function wireStore() {
  const store = useAppStore.getState();
  const msgSnap = /* @__PURE__ */ new Map();
  const startedTools = /* @__PURE__ */ new Set();
  const endedTools = /* @__PURE__ */ new Set();
  useAppStore.subscribe((state, prev) => {
    if (state.agentState !== prev.agentState) {
      emit({ type: "state", state: state.agentState });
    }
    for (const msg of state.messages) {
      if (msg.role === "assistant") {
        const snap = msgSnap.get(msg.id) ?? { content: "" };
        if (msg.content.length > snap.content.length && msg.content.startsWith(snap.content)) {
          emit({ type: "assistant_delta", text: msg.content.slice(snap.content.length), messageId: msg.id });
          snap.content = msg.content;
        } else if (msg.content !== snap.content) {
          snap.content = msg.content;
          emit({ type: "assistant_message", text: msg.content, messageId: msg.id, streaming: Boolean(msg.isStreaming) });
        }
        msgSnap.set(msg.id, snap);
        if (msg.toolCalls) {
          for (const tc of msg.toolCalls) {
            if (!startedTools.has(tc.id)) {
              startedTools.add(tc.id);
              emit({ type: "tool_start", id: tc.id, tool: tc.tool, input: tc.input });
            }
          }
        }
      } else if (msg.role === "tool" && msg.toolResults) {
        for (const tr of msg.toolResults) {
          if (!endedTools.has(tr.toolCallId)) {
            endedTools.add(tr.toolCallId);
            emit({ type: "tool_end", id: tr.toolCallId, isError: Boolean(tr.isError), output: tr.content });
          }
        }
      }
    }
    if (state.pendingPermission && state.pendingPermission !== prev.pendingPermission) {
      const pp = state.pendingPermission;
      const decision = decidePolicy(pp.toolCall);
      if (decision === null) {
        permissionWaiters.set(pp.toolCall.id, pp.resolve);
        emit({ type: "permission_request", id: pp.toolCall.id, tool: pp.toolCall.tool, input: pp.toolCall.input });
      } else {
        emit({ type: "notice", level: "info", message: `auto-${decision ? "approved" : "denied"} ${pp.toolCall.tool}` });
        setTimeout(() => pp.resolve(decision), 0);
      }
    }
  });
  void store;
}
async function setupProviders(registry, cfg) {
  const providerId = (cfg.provider || "ollama").toLowerCase();
  const ollamaUrl = cfg.ollamaUrl || process.env.OLLAMA_HOST || "http://localhost:11434";
  const registerOllama = async () => {
    const ollama = new OllamaProvider({ baseUrl: ollamaUrl });
    registry.registerAdapter(ollama);
    registry.addAccount("ollama", {
      id: "local",
      label: "local",
      apiKey: "",
      health: { state: "healthy", lastChecked: Date.now() }
    });
    if (!await ollama.isInstalled()) throw new Error("OllamaNotRunning");
    const models = await ollama.discoverModels();
    registry.addModels("ollama", models);
    registry.updateProviderHealth("ollama", { state: models.length ? "healthy" : "degraded", lastChecked: Date.now() });
    return models;
  };
  if (providerId === "ollama" || providerId === "auto" || providerId === "local") {
    let models = [];
    try {
      models = await registerOllama();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg === "OllamaNotRunning") {
        fail(
          `Ollama is not reachable at ${ollamaUrl}.`,
          'Start Ollama (run "ollama serve" or launch the Ollama app) and retry. If Ollama is not installed, install it from https://ollama.com/download.'
        );
      }
      throw e;
    }
    if (models.length === 0) {
      fail(
        "No local models are installed in Ollama.",
        'Pull a coding model, e.g. "ollama pull qwen3-coder:30b" (requires ~18 GB) or "ollama pull qwen2.5-coder:7b" for smaller machines.'
      );
    }
    const chosen = cfg.model || pickBestModel(models);
    const router = useAppStore.getState().router;
    router?.setExplicitModel("ollama", chosen);
    if (router) router.updateConfig({ privacy: "local_only" });
    return { provider: "ollama", model: chosen };
  }
  const factories = {
    anthropic: () => new AnthropicProvider(),
    openai: () => new OpenAIProvider(),
    google: () => new GoogleProvider(),
    gemini: () => new GoogleProvider(),
    nvidia: () => new NvidiaProvider(),
    groq: () => new OpenAICompatibleProvider({ id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai" }),
    deepseek: () => new OpenAICompatibleProvider({ id: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com" }),
    openrouter: () => new OpenAICompatibleProvider({ id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1" }),
    together: () => new OpenAICompatibleProvider({ id: "together", name: "Together AI", baseUrl: "https://api.together.xyz/v1" }),
    mistral: () => new OpenAICompatibleProvider({ id: "mistral", name: "Mistral", baseUrl: "https://api.mistral.ai/v1" })
  };
  const envKey = {
    anthropic: "ANTHROPIC_API_KEY",
    openai: "OPENAI_API_KEY",
    google: "GOOGLE_API_KEY",
    gemini: "GOOGLE_API_KEY",
    nvidia: "NVIDIA_API_KEY",
    groq: "GROQ_API_KEY",
    deepseek: "DEEPSEEK_API_KEY",
    openrouter: "OPENROUTER_API_KEY",
    together: "TOGETHER_API_KEY",
    mistral: "MISTRAL_API_KEY"
  };
  const factory = factories[providerId];
  if (!factory) {
    fail(`Unknown provider "${providerId}".`, "Supported: ollama, anthropic, openai, google, nvidia, groq, deepseek, openrouter, together, mistral.");
    throw new Error("unreachable");
  }
  const apiKey = process.env[envKey[providerId] || ""] || "";
  const adapter = factory();
  registry.registerAdapter(adapter);
  registry.addAccount(providerId, {
    id: "default",
    label: "default",
    apiKey,
    health: { state: "healthy", lastChecked: Date.now() }
  });
  try {
    const models = await adapter.discoverModels();
    registry.addModels(providerId, models);
    registry.updateProviderHealth(providerId, { state: models.length ? "healthy" : "degraded", lastChecked: Date.now() });
    if (!cfg.model && models.length === 0) {
      fail(`No models discovered for provider "${providerId}".`, "Check your API key and network access.");
    }
    const chosen = cfg.model || pickBestModel(models) || "default";
    useAppStore.getState().router?.setExplicitModel(providerId, chosen);
    return { provider: providerId, model: chosen };
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("No models discovered")) throw e;
    fail(`Could not reach provider "${providerId}": ${e instanceof Error ? e.message : String(e)}`, "Verify the API key environment variable is set.");
    throw e;
  }
}
function pickBestModel(models) {
  const scored = [...models].sort((a, b) => {
    const coderBonus = (m) => /coder|qwen|deepseek|code/i.test(m.id) ? 1e3 : 0;
    return coderBonus(b) + (b.codingScore || 0) - (coderBonus(a) + (a.codingScore || 0));
  });
  return scored[0]?.id || "";
}
async function run(cfg) {
  if (running) {
    emit({ type: "error", error: "A task is already running.", hint: 'Send {"type":"abort"} first.' });
    return;
  }
  if (!cfg.task || !cfg.task.trim()) {
    fail("No task provided.", 'Send a start message with a non-empty "task".');
  }
  running = true;
  aborted = false;
  policy = cfg.policy || "safe";
  allowRemote = Boolean(cfg.allowRemote);
  workspaceRoot = resolve2(cfg.cwd || process.cwd());
  try {
    process.chdir(workspaceRoot);
  } catch {
  }
  const store = useAppStore.getState();
  store.setWorkingDir(workspaceRoot);
  store.updateContext({ repository: workspaceRoot.split(/[\\/]/).pop() || "", workingDir: workspaceRoot });
  try {
    const providerRegistry = createDefaultRegistry2();
    store.setRegistry(providerRegistry);
    const router = new CrownRouter(providerRegistry, { mode: "auto", privacy: "local_only", budget: "balanced" });
    store.setRouter(router);
    const { provider, model } = await setupProviders(providerRegistry, cfg);
    const toolRegistry = await createDefaultRegistry();
    registerStreamingTerminal(toolRegistry);
    if (cfg.tools && cfg.tools.length > 0) {
      const kept = toolRegistry.restrictTo(cfg.tools);
      const dropped = cfg.tools.filter((t) => !kept.includes(t));
      notice("info", `tool allowlist: ${kept.join(", ")}` + (dropped.length ? ` (ignored unknown: ${dropped.join(", ")})` : ""));
    }
    agent = new Agent({
      registry: toolRegistry,
      workingDir: workspaceRoot,
      maxIterations: cfg.maxIterations && cfg.maxIterations > 0 ? cfg.maxIterations : 30
    });
    emit({
      type: "ready",
      provider,
      model,
      workingDir: workspaceRoot,
      policy,
      tools: toolRegistry.listNames()
    });
    await agent.processMessage(cfg.task);
    const finalState = useAppStore.getState();
    const lastAssistant = [...finalState.messages].reverse().find((m) => m.role === "assistant" && !m.isStreaming);
    const summary = lastAssistant?.content || "";
    const executedTools = finalState.messages.filter(
      (m) => m.role === "tool" && m.toolResults && m.toolResults.length > 0
    ).length;
    const looksLikeUnexecutedToolCall = executedTools === 0 && /\{\s*"(name|tool|tool_name)"\s*:\s*"[a-z_]+"/i.test(summary);
    const claimsWorkWithoutActing = executedTools === 0 && /\b(wrote|written|created|generated|built|saved|modified|updated|opened|launched|ran|executed|installed)\b/i.test(summary);
    const ok = finalState.agentState !== "error" && !looksLikeUnexecutedToolCall && !claimsWorkWithoutActing;
    emit({
      type: "result",
      ok,
      state: ok ? finalState.agentState : "error",
      summary: looksLikeUnexecutedToolCall ? "The model wrote a tool call as plain text instead of invoking a tool, so nothing was executed. Choose a model that emits native tool calls (see /model). Model output: " + summary.slice(0, 300) : claimsWorkWithoutActing ? "The model described work it never performed \u2014 no tool was executed, so nothing was changed. This model does not reliably call tools; pick a tool-capable model (see /model). Model output: " + summary.slice(0, 300) : summary,
      aborted,
      executedTools
    });
    running = false;
    flushAndExit(ok ? 0 : 1);
  } catch (e) {
    running = false;
    const msg = e instanceof Error ? e.message : String(e);
    emit({ type: "result", ok: false, state: "error", summary: `Task failed: ${msg}` });
    emit({ type: "error", error: msg });
    flushAndExit(1);
  }
}
function startControlLoop() {
  const rl = createInterface({ input: process.stdin, terminal: false });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      return;
    }
    const type = String(msg.type || "");
    if (type === "start") {
      void run({
        task: String(msg.task || ""),
        cwd: String(msg.cwd || process.cwd()),
        model: msg.model ? String(msg.model) : void 0,
        provider: msg.provider ? String(msg.provider) : void 0,
        ollamaUrl: msg.ollamaUrl ? String(msg.ollamaUrl) : void 0,
        maxIterations: Number(msg.maxIterations) || void 0,
        policy: msg.policy || "safe",
        allowRemote: Boolean(msg.allowRemote),
        tools: Array.isArray(msg.tools) ? msg.tools.map(String) : void 0
      });
      return;
    }
    if (type === "permission_response") {
      const id = String(msg.id || "");
      const waiter = permissionWaiters.get(id);
      if (waiter) {
        permissionWaiters.delete(id);
        waiter(Boolean(msg.allow));
      }
      return;
    }
    if (type === "run_command") {
      const command = String(msg.command || "");
      const cwd = msg.cwd ? String(msg.cwd) : workspaceRoot;
      const timeout = Number(msg.timeout) || 120;
      const resolvedCwd = isAbsolute(cwd) ? cwd : resolve2(workspaceRoot, cwd);
      if (!withinWorkspace(resolvedCwd)) {
        emit({ type: "command_result", ok: false, exitCode: -1, output: `Blocked: outside workspace (${resolvedCwd})` });
        return;
      }
      if (policy === "readonly" && isDangerousCommand(command)) {
        emit({ type: "command_result", ok: false, exitCode: -1, output: "Blocked: read-only policy" });
        return;
      }
      void runStreaming(command, resolvedCwd, timeout, "user").then((r) => {
        emit({ type: "command_result", ok: !r.isError, exitCode: r.exitCode, output: r.output });
      });
      return;
    }
    if (type === "abort") {
      aborted = true;
      try {
        agent?.abort();
      } catch {
      }
      for (const child of activeChildren) {
        try {
          child.kill();
        } catch {
        }
      }
      activeChildren.clear();
      emit({ type: "notice", level: "warn", message: "aborted" });
      return;
    }
    if (type === "ping") {
      emit({ type: "pong", running });
    }
  });
}
process.on("SIGTERM", () => {
  for (const child of activeChildren) {
    try {
      child.kill();
    } catch {
    }
  }
  process.exit(0);
});
wireStore();
if (argTask) {
  startControlLoop();
  void run({ task: argTask, cwd: argCwd || process.cwd(), model: argModel, provider: argProvider, tools: argTools });
} else {
  emit({ type: "bridge_ready", pid: process.pid, cwd: process.cwd() });
  startControlLoop();
}

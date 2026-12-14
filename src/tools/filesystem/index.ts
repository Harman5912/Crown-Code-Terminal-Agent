/**
 * Filesystem tools for Crown Code
 */

import { readFileSync, writeFileSync, existsSync, statSync, readdirSync, unlinkSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import type { ToolDefinition, ToolHandler } from '../../utils/types.js';
import type { ToolRegistry } from '../registry/index.js';

// ── Read File ─────────────────────────────────────────────────

const readFileDefinition: ToolDefinition = {
  name: 'read_file',
  description: 'Read the contents of a file',
  parameters: {
    path: { type: 'string', description: 'Path to the file', required: true },
    offset: { type: 'number', description: 'Line number to start reading from (1-indexed)' },
    limit: { type: 'number', description: 'Maximum number of lines to read' },
  },
};

const readFileHandler: ToolHandler = async (input) => {
  const filePath = String(input.path);
  const offset = Number(input.offset) || 1;
  const limit = Number(input.limit) || 2000;

  if (!existsSync(filePath)) {
    return { output: `File not found: ${filePath}`, isError: true };
  }

  try {
    const stat = statSync(filePath);
    if (stat.isDirectory()) {
      return { output: `Path is a directory: ${filePath}`, isError: true };
    }

    const content = readFileSync(filePath, 'utf-8');
    const lines = content.split('\n');
    const totalLines = lines.length;
    const startLine = Math.max(1, offset);
    const endLine = Math.min(totalLines, startLine + limit - 1);
    const sliced = lines.slice(startLine - 1, endLine);

    let output = sliced.join('\n');
    if (endLine < totalLines) {
      output += `\n\n... ${totalLines - endLine} more lines (total: ${totalLines})`;
    }

    return { output, metadata: { totalLines, startLine, endLine } };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { output: `Error reading file: ${msg}`, isError: true };
  }
};

// ── Write File ────────────────────────────────────────────────

const writeFileDefinition: ToolDefinition = {
  name: 'write_file',
  description: 'Write content to a file, creating it if it doesn\'t exist',
  parameters: {
    path: { type: 'string', description: 'Path to the file', required: true },
    content: { type: 'string', description: 'Content to write', required: true },
  },
  dangerous: true,
};

const writeFileHandler: ToolHandler = async (input) => {
  const filePath = String(input.path);
  const content = String(input.content);

  try {
    const dir = dirname(filePath);
    if (!existsSync(dir)) {
      const { mkdirSync } = await import('node:fs');
      mkdirSync(dir, { recursive: true });
    }

    const existed = existsSync(filePath);
    writeFileSync(filePath, content, 'utf-8');

    return {
      output: existed ? `Updated ${filePath}` : `Created ${filePath}`,
      metadata: { path: filePath, bytes: Buffer.byteLength(content) },
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { output: `Error writing file: ${msg}`, isError: true };
  }
};

// ── Edit File ─────────────────────────────────────────────────

const editFileDefinition: ToolDefinition = {
  name: 'edit_file',
  description: 'Replace a string in a file with a new string',
  parameters: {
    path: { type: 'string', description: 'Path to the file', required: true },
    old_string: { type: 'string', description: 'String to find and replace', required: true },
    new_string: { type: 'string', description: 'Replacement string', required: true },
  },
  dangerous: true,
};

const editFileHandler: ToolHandler = async (input) => {
  const filePath = String(input.path);
  const oldString = String(input.old_string);
  const newString = String(input.new_string);

  if (!existsSync(filePath)) {
    return { output: `File not found: ${filePath}`, isError: true };
  }

  try {
    const content = readFileSync(filePath, 'utf-8');

    if (!content.includes(oldString)) {
      return {
        output: `String not found in ${filePath}:\n"${oldString.slice(0, 100)}${oldString.length > 100 ? '...' : ''}"`,
        isError: true,
      };
    }

    const count = content.split(oldString).length - 1;
    const updated = content.replace(oldString, newString);

    writeFileSync(filePath, updated, 'utf-8');

    return {
      output: `Updated ${filePath} (${count} replacement${count > 1 ? 's' : ''})`,
      metadata: { path: filePath, replacements: count },
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { output: `Error editing file: ${msg}`, isError: true };
  }
};

// ── List Files ────────────────────────────────────────────────

const listFilesDefinition: ToolDefinition = {
  name: 'list_files',
  description: 'List files and directories in a path',
  parameters: {
    path: { type: 'string', description: 'Directory path (default: current directory)' },
    recursive: { type: 'boolean', description: 'List recursively' },
    pattern: { type: 'string', description: 'Glob pattern to filter files' },
  },
};

const listFilesHandler: ToolHandler = async (input, context) => {
  const dirPath = String(input.path || '.');
  const recursive = Boolean(input.recursive);

  try {
    const resolved = resolve(context.workingDir, dirPath);

    if (!existsSync(resolved)) {
      return { output: `Directory not found: ${resolved}`, isError: true };
    }

    const stat = statSync(resolved);
    if (!stat.isDirectory()) {
      return { output: `Not a directory: ${resolved}`, isError: true };
    }

    const entries: string[] = [];

    function listDir(dir: string, prefix: string = '') {
      const items = readdirSync(dir, { withFileTypes: true });
      for (const item of items) {
        // Skip hidden files and node_modules
        if (item.name.startsWith('.') || item.name === 'node_modules' || item.name === 'dist') continue;

        const relPath = prefix ? `${prefix}/${item.name}` : item.name;

        if (item.isDirectory()) {
          entries.push(`${relPath}/`);
          if (recursive) {
            listDir(join(dir, item.name), relPath);
          }
        } else {
          entries.push(relPath);
        }
      }
    }

    listDir(resolved);

    if (entries.length === 0) {
      return { output: `Empty directory: ${dirPath}` };
    }

    return {
      output: entries.join('\n'),
      metadata: { count: entries.length },
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { output: `Error listing files: ${msg}`, isError: true };
  }
};

// ── Delete File ───────────────────────────────────────────────

const deleteFileDefinition: ToolDefinition = {
  name: 'delete_file',
  description: 'Delete a file (requires explicit authorization)',
  parameters: {
    path: { type: 'string', description: 'Path to the file to delete', required: true },
  },
  dangerous: true,
  requiresConfirmation: true,
};

const deleteFileHandler: ToolHandler = async (input) => {
  const filePath = String(input.path);

  if (!existsSync(filePath)) {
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

// ── Register all filesystem tools ─────────────────────────────

export function registerFilesystemTools(registry: ToolRegistry): void {
  registry.register(readFileDefinition, readFileHandler);
  registry.register(writeFileDefinition, writeFileHandler);
  registry.register(editFileDefinition, editFileHandler);
  registry.register(listFilesDefinition, listFilesHandler);
  registry.register(deleteFileDefinition, deleteFileHandler);
}

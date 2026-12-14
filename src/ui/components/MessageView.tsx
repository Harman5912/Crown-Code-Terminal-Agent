/**
 * Message rendering components for Crown Code
 *
 * Premium message display with:
 * - Streaming text with animated cursor
 * - Inline tool call indicators with status
 * - Tool result snippets
 * - Tool message rendering
 * - Markdown-aware formatting
 */

import { useState, useEffect } from 'react';
import { Box, Text } from 'ink';
import { theme } from '../theme/index.js';
import { useAppStore } from '../../app/state/index.js';
import type { Message, ToolCall, ToolResult } from '../../utils/types.js';

const T = theme;

// ── Streaming Cursor ───────────────────────────────────────────

function StreamingCursor() {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const interval = setInterval(() => setVisible((v) => !v), 530);
    return () => clearInterval(interval);
  }, []);

  return (
    <Text color={T.accent.primary} bold={visible}>
      {visible ? '█' : ' '}
    </Text>
  );
}

// ── User Message ──────────────────────────────────────────────

export function UserMessage({ message }: { message: Message }) {
  return (
    <Box flexDirection="column" paddingTop={0}>
      <Box gap={1}>
        <Text color={T.accent.primary} bold>❯</Text>
        <Text color={T.text.primary}>{message.content}</Text>
      </Box>
    </Box>
  );
}

// ── Assistant Message ─────────────────────────────────────────

export function AssistantMessage({ message }: { message: Message }) {
  const lines = message.content.split('\n');
  const isStreaming = message.isStreaming;

  return (
    <Box flexDirection="column" paddingTop={0}>
      {lines.map((line, i) => (
        <Box key={i}>
          <Text color={T.text.secondary}>{line || ' '}</Text>
        </Box>
      ))}
      {isStreaming && lines.length === 0 && (
        <Box>
          <Text color={T.text.muted}>Thinking...</Text>
          <StreamingCursor />
        </Box>
      )}
      {isStreaming && lines.length > 0 && <StreamingCursor />}
      {message.toolCalls && message.toolCalls.length > 0 && (
        <Box flexDirection="column" paddingTop={0}>
          {message.toolCalls.map((tc) => (
            <ToolCallView key={tc.id} toolCall={tc} />
          ))}
        </Box>
      )}
    </Box>
  );
}

// ── Tool Call View ────────────────────────────────────────────

export function ToolCallView({ toolCall }: { toolCall: ToolCall }) {
  const statusIcon = getStatusIcon(toolCall.status);
  const statusColor = getStatusColor(toolCall.status);
  const toolLabel = formatToolName(toolCall.tool);
  const target = getToolTarget(toolCall);
  const duration = toolCall.startedAt && toolCall.completedAt
    ? ` (${formatDuration(toolCall.completedAt - toolCall.startedAt)})`
    : '';

  return (
    <Box flexDirection="column" paddingTop={0} paddingLeft={1}>
      <Box gap={1}>
        <Text color={statusColor}>{statusIcon}</Text>
        <Text color={T.text.primary} bold>{toolLabel}</Text>
        {target && <Text color={T.text.muted}>{target}</Text>}
        {duration && <Text color={T.text.muted}>{duration}</Text>}
      </Box>
      {/* Show brief output for completed tool calls */}
      {toolCall.status === 'success' && toolCall.output && (
        <Box paddingLeft={2}>
          <ToolResultSnippet output={toolCall.output} />
        </Box>
      )}
      {toolCall.status === 'error' && toolCall.error && (
        <Box paddingLeft={2}>
          <Text color={T.status.error}>{truncate(toolCall.error, 120)}</Text>
        </Box>
      )}
      {toolCall.status === 'running' && (
        <Box paddingLeft={2}>
          <Text color={T.text.muted}>executing...</Text>
          <StreamingCursor />
        </Box>
      )}
    </Box>
  );
}

// ── Tool Result Snippet (inline, brief) ────────────────────────

function ToolResultSnippet({ output }: { output: string }) {
  const firstLine = output.split('\n')[0] || '';
  const lineCount = output.split('\n').length;
  const display = truncate(firstLine, 100);

  return (
    <Box gap={1}>
      <Text color={T.text.muted}>{display}</Text>
      {lineCount > 1 && (
        <Text color={T.text.muted}> (+{lineCount - 1} lines)</Text>
      )}
    </Box>
  );
}

// ── Tool Result View (full, expandable) ────────────────────────

export function ToolResultView({ result }: { result: ToolResult }) {
  const output = result.content;
  const lines = output.split('\n');
  const maxLines = 25;
  const truncated = lines.length > maxLines;
  const displayLines = truncated ? lines.slice(0, maxLines) : lines;

  return (
    <Box flexDirection="column" paddingLeft={3} paddingTop={0}>
      {displayLines.map((line, i) => (
        <Text key={i} color={result.isError ? T.status.error : T.text.muted}>{line}</Text>
      ))}
      {truncated && (
        <Text color={T.text.muted}>... {lines.length - maxLines} more lines</Text>
      )}
    </Box>
  );
}

// ── Conversation ──────────────────────────────────────────────

export function Conversation() {
  const { messages } = useAppStore();

  return (
    <Box flexDirection="column" paddingLeft={1} paddingRight={1}>
      {messages.map((msg: Message) => (
        <MessageItem key={msg.id} message={msg} />
      ))}
    </Box>
  );
}

function MessageItem({ message }: { message: Message }) {
  if (message.role === 'user') {
    return <UserMessage message={message} />;
  }
  if (message.role === 'assistant') {
    return <AssistantMessage message={message} />;
  }
  if (message.role === 'tool' && message.toolResults) {
    return (
      <Box flexDirection="column" paddingTop={0}>
        {message.toolResults.map((tr) => (
          <ToolResultView key={tr.toolCallId} result={tr} />
        ))}
      </Box>
    );
  }
  return null;
}

// ── Helpers ───────────────────────────────────────────────────

function getStatusIcon(status: ToolCall['status']): string {
  switch (status) {
    case 'queued': return '○';
    case 'running': return '◉';
    case 'success': return '✓';
    case 'error': return '✕';
    case 'cancelled': return '⊘';
    default: return '○';
  }
}

function getStatusColor(status: ToolCall['status']): string {
  switch (status) {
    case 'queued': return T.text.muted;
    case 'running': return T.accent.primary;
    case 'success': return T.status.success;
    case 'error': return T.status.error;
    case 'cancelled': return T.text.muted;
    default: return T.text.muted;
  }
}

function formatToolName(tool: string): string {
  const names: Record<string, string> = {
    read_file: 'Read',
    write_file: 'Write',
    edit_file: 'Edit',
    terminal: 'Run',
    search: 'Search',
    glob: 'Glob',
    list_files: 'List',
    delete_file: 'Delete',
    git_status: 'Git',
    git_diff: 'Diff',
    git_log: 'Log',
    git_branch: 'Branch',
  };
  return names[tool] || tool;
}

function getToolTarget(tc: ToolCall): string {
  const i = tc.input;
  switch (tc.tool) {
    case 'read_file': return String(i.path || '');
    case 'write_file': return String(i.path || '');
    case 'edit_file': return String(i.path || '');
    case 'terminal': return truncate(String(i.command || ''), 60);
    case 'search': return truncate(String(i.pattern || ''), 40);
    case 'glob': return String(i.pattern || '');
    case 'list_files': return String(i.path || '.');
    case 'delete_file': return String(i.path || '');
    case 'git_diff': return String(i.path || 'all');
    case 'git_status': return '';
    case 'git_log': return '';
    case 'git_branch': return '';
    default: return '';
  }
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
}

function truncate(str: string, maxLen: number): string {
  if (str.length <= maxLen) return str;
  return str.slice(0, maxLen - 1) + '…';
}

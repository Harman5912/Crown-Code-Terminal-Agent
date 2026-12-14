/**
 * Permission dialog component for Crown Code
 * Shows confirmation prompts for dangerous operations
 */

import { useState } from 'react';
import { Box, Text, useInput } from 'ink';
import { theme } from '../theme/index.js';
import { useAppStore } from '../../app/state/index.js';

const T = theme;

export function PermissionDialog() {
  const { pendingPermission } = useAppStore();
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Hooks MUST be called unconditionally — check permission inside the handler
  useInput((_inputChar, key) => {
    if (!pendingPermission) return;

    if (key.upArrow) {
      setSelectedIndex((prev) => Math.max(0, prev - 1));
      return;
    }
    if (key.downArrow) {
      setSelectedIndex((prev) => Math.min(2, prev + 1));
      return;
    }
    if (key.return) {
      const options = [true, 'always', false];
      const value = options[selectedIndex];
      if (value !== undefined && pendingPermission) {
        pendingPermission.resolve(value as boolean);
        useAppStore.getState().setPendingPermission(null);
        setSelectedIndex(0);
      }
      return;
    }
    if (key.escape) {
      pendingPermission.resolve(false);
      useAppStore.getState().setPendingPermission(null);
      setSelectedIndex(0);
    }
  });

  if (!pendingPermission) return null;

  const { toolCall } = pendingPermission;
  const toolName = formatToolName(toolCall.tool);
  const dangerousCommands = getDangerousDescription(toolCall);
  const options = [
    { label: 'Allow once', value: true },
    { label: 'Always allow this tool', value: 'always' },
    { label: 'Deny', value: false },
  ];

  return (
    <Box flexDirection="column" paddingX={1} paddingTop={1} paddingBottom={1}>
      <Box borderStyle="round" borderColor={T.status.warning} paddingX={1} flexDirection="column">
        <Box paddingBottom={1}>
          <Text color={T.status.warning} bold>⚠ Permission required</Text>
        </Box>
        <Box paddingBottom={1}>
          <Text color={T.text.secondary}>The agent wants to {toolName}:</Text>
        </Box>
        <Box paddingBottom={1} paddingLeft={1}>
          <Text color={T.text.primary}>{dangerousCommands}</Text>
        </Box>
        <Box paddingBottom={1}>
          <Text color={T.text.muted}>This may have significant effects on your project.</Text>
        </Box>
        <Box flexDirection="column" gap={0}>
          {options.map((option, i) => (
            <Box key={option.label} gap={1}>
              <Text color={i === selectedIndex ? T.accent.primary : T.text.muted}>{i === selectedIndex ? '>' : ' '}</Text>
              <Text color={i === selectedIndex ? T.text.primary : T.text.secondary}>{option.label}</Text>
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  );
}

function formatToolName(tool: string): string {
  const names: Record<string, string> = {
    terminal: 'execute',
    write_file: 'create/overwrite',
    edit_file: 'modify',
    delete_file: 'delete',
  };
  return names[tool] || tool;
}

function getDangerousDescription(toolCall: { tool: string; input: Record<string, unknown> }): string {
  switch (toolCall.tool) {
    case 'terminal':
      return String(toolCall.input.command || 'a command');
    case 'write_file':
      return `write to ${String(toolCall.input.path || 'a file')}`;
    case 'edit_file':
      return `edit ${String(toolCall.input.path || 'a file')}`;
    case 'delete_file':
      return `delete ${String(toolCall.input.path || 'a file')}`;
    default:
      return `run ${toolCall.tool}`;
  }
}

/**
 * Header component for Crown Code
 *
 * Optimized: no animation intervals to avoid triggering extra re-renders.
 */

import { Box, Text } from 'ink';
import { theme } from '../theme/index.js';
import { useAppStore } from '../../app/state/index.js';
import { truncate } from '../../utils/terminal.js';
import { CrownCodeLogo } from './CrownCodeLogo.tsx';

const T = theme;

export function Header() {
  const { workingDir, agentState, gitStatus, lastRoute } = useAppStore();

  const cwd = truncate(workingDir, Math.max(20, (process.stdout.columns || 80) - 50));
  const shortCwd = cwd.length > 35 ? '…' + cwd.slice(-34) : cwd;

  const stateIndicator = getStateIndicator(agentState);

  const modelShort = lastRoute?.primary.modelId
    ? lastRoute.primary.modelId.length > 20
      ? lastRoute.primary.modelId.slice(0, 18) + '…'
      : lastRoute.primary.modelId
    : '';

  return (
    <Box
      justifyContent="space-between"
      alignItems="center"
      paddingX={1}
      paddingTop={1}
      paddingBottom={0}
    >
      <Box alignItems="center" gap={1}>
        <CrownCodeLogo large={false} />
        <Text color={T.text.muted}>│</Text>
        <Text color={T.text.muted}>{shortCwd}</Text>
        {gitStatus && (
          <Text color={T.accent.soft}>
            {gitStatus.branch}
            {gitStatus.isDirty ? ' ●' : ''}
            {gitStatus.ahead > 0 ? ` ↑${gitStatus.ahead}` : ''}
            {gitStatus.behind > 0 ? ` ↓${gitStatus.behind}` : ''}
          </Text>
        )}
      </Box>
      <Box alignItems="center" gap={1}>
        <Text color={stateIndicator.color}>{stateIndicator.icon}</Text>
        <Text color={T.text.muted}>{stateIndicator.label}</Text>
        {modelShort && (
          <>
            <Text color={T.text.muted}>│</Text>
            <Text color={T.text.muted}>{modelShort}</Text>
          </>
        )}
      </Box>
    </Box>
  );
}

function getStateIndicator(state: string): { icon: string; label: string; color: string } {
  switch (state) {
    case 'thinking':
      return { icon: '◉', label: 'Thinking', color: T.accent.primary };
    case 'executing_tool':
      return { icon: '◉', label: 'Working', color: T.accent.primary };
    case 'streaming':
      return { icon: '◉', label: 'Streaming', color: T.accent.primary };
    case 'waiting_for_permission':
      return { icon: '⚠', label: 'Permission', color: T.status.warning };
    case 'error':
      return { icon: '✕', label: 'Error', color: T.status.error };
    case 'done':
      return { icon: '✓', label: 'Ready', color: T.status.success };
    default:
      return { icon: '✓', label: 'Ready', color: T.status.success };
  }
}

/**
 * Status bar component for Crown Code
 *
 * Optimized: no animation intervals — just static state display.
 * The spinner lives in Header only to avoid triggering extra re-renders.
 */

import { Box, Text } from 'ink';
import { theme } from '../theme/index.js';
import { useAppStore } from '../../app/state/index.js';

const T = theme;

export function StatusBar() {
  const { context, gitStatus, agentState, lastRoute } = useAppStore();

  const tokenPercent = context.maxTokens > 0
    ? Math.round((context.tokens / context.maxTokens) * 100)
    : 0;

  const barWidth = 10;
  const filledBars = Math.round((tokenPercent / 100) * barWidth);
  const emptyBars = barWidth - filledBars;
  const barColor = tokenPercent > 80 ? T.status.warning : tokenPercent > 95 ? T.status.error : T.accent.primary;

  const shortDir = context.workingDir
    ? context.workingDir.split('/').pop() || context.workingDir.split('\\').pop() || context.workingDir
    : '~';

  const providerModel = lastRoute
    ? `${lastRoute.primary.providerId}/${lastRoute.primary.modelId}`
    : '';

  return (
    <Box
      justifyContent="space-between"
      alignItems="center"
      paddingX={1}
      paddingTop={0}
      paddingBottom={1}
    >
      <Box alignItems="center" gap={1}>
        <Text color={T.text.muted}>{shortDir}</Text>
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
        {providerModel && (
          <Text color={T.text.muted}>{providerModel}</Text>
        )}
        <Text color={T.text.muted}>│</Text>
        <Box alignItems="center">
          <Text color={barColor}>{'█'.repeat(filledBars)}</Text>
          <Text color={T.text.muted}>{'░'.repeat(emptyBars)}</Text>
          <Text color={T.text.muted}> {tokenPercent}%</Text>
        </Box>
        <Text color={T.text.muted}>│</Text>
        <Text color={T.text.muted}>{context.messages} msgs</Text>
        <Text color={T.text.muted}>│</Text>
        <Text color={getStatusColor(agentState)}>
          {getStatusLabel(agentState)}
        </Text>
      </Box>
    </Box>
  );
}

function getStatusLabel(state: string): string {
  switch (state) {
    case 'thinking': return 'Thinking';
    case 'streaming': return 'Streaming';
    case 'executing_tool': return 'Running';
    case 'waiting_for_permission': return 'Permission';
    case 'error': return 'Error';
    case 'done': return 'Ready';
    default: return 'Ready';
  }
}

function getStatusColor(state: string): string {
  switch (state) {
    case 'error': return T.status.error;
    case 'waiting_for_permission': return T.status.warning;
    default: return T.status.success;
  }
}

/**
 * Empty state component for Crown Code
 *
 * Shown when there are no messages. Displays:
 * - Crown Code logo
 * - Working directory
 * - Quick-start suggestions
 * - Keyboard shortcuts
 */

import { Box, Text } from 'ink';
import { theme } from '../theme/index.js';
import { useAppStore } from '../../app/state/index.js';
import { CrownCodeLogo } from './CrownCodeLogo.tsx';

export function EmptyState() {
  const { workingDir, lastRoute } = useAppStore();

  const terminalWidth = process.stdout.columns || 80;
  const RED = theme.accent.primary;
  const WHITE = theme.text.primary;
  const MUTED = theme.text.muted;
  const SEC = theme.text.secondary;
  const line = '─'.repeat(Math.min(46, terminalWidth - 8));

  const modelLabel = lastRoute
    ? `${lastRoute.primary.providerId}/${lastRoute.primary.modelId}`
    : 'No model configured';

  return (
    <Box flexDirection="column" paddingX={1} paddingTop={1} alignItems="center">
      <CrownCodeLogo large={true} />

      <Box paddingTop={1}>
        <Text color={MUTED}>AI coding agent for your terminal</Text>
      </Box>

      <Box paddingTop={1} paddingBottom={0}>
        <Text color={MUTED}>{line}</Text>
      </Box>

      <Box paddingBottom={0}>
        <Text color={WHITE} bold>{workingDir}</Text>
      </Box>
      <Box paddingBottom={1}>
        <Text color={MUTED}>{modelLabel}</Text>
      </Box>

      <Box flexDirection="column" gap={0} paddingBottom={1} paddingLeft={2}>
        <Text color={SEC}>Try asking:</Text>
        <Box gap={1}>
          <Text color={RED}>❯</Text>
          <Text color={WHITE}>"What does this project do?"</Text>
        </Box>
        <Box gap={1}>
          <Text color={MUTED}> </Text>
          <Text color={SEC}>"Fix the failing tests"</Text>
        </Box>
        <Box gap={1}>
          <Text color={MUTED}> </Text>
          <Text color={SEC}>"Add a new API endpoint for user profiles"</Text>
        </Box>
        <Box gap={1}>
          <Text color={MUTED}> </Text>
          <Text color={SEC}>"Refactor the auth module to use JWT"</Text>
        </Box>
        <Box gap={1}>
          <Text color={MUTED}> </Text>
          <Text color={SEC}>"Run the test suite and fix any failures"</Text>
        </Box>
      </Box>

      <Box paddingBottom={1}>
        <Text color={MUTED}>{line}</Text>
      </Box>

      <Box gap={3}>
        <Text color={MUTED}>/help</Text>
        <Text color={MUTED}>Ctrl+C exit</Text>
        <Text color={MUTED}>↑↓ history</Text>
      </Box>
    </Box>
  );
}

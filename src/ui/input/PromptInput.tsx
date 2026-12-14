/**
 * Prompt input component for Crown Code
 *
 * Premium input with:
 * - Always-enabled typing (even while agent works)
 * - Interrupt/abort on submit while working
 * - Slash command autocomplete
 * - History navigation
 * - Visual state indicators
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import { Box, Text, useInput } from 'ink';
import { theme } from '../theme/index.js';
import { useAppStore } from '../../app/state/index.js';

const T = theme;

interface PromptInputProps {
  onSubmit: (input: string) => void;
  disabled?: boolean;
}

const SLASH_COMMANDS: { name: string; description: string }[] = [
  { name: '/help', description: 'Show available commands' },
  { name: '/clear', description: 'Clear conversation' },
  { name: '/compact', description: 'Compress context' },
  { name: '/status', description: 'Show agent status' },
  { name: '/diff', description: 'Show current changes' },
  { name: '/switch', description: 'Switch model mid-session' },
  { name: '/resetkey', description: 'Reset API key' },
  { name: '/setkey', description: 'Set/replace API key' },
  { name: '/rmkey', description: 'Remove API key' },
  { name: '/model', description: 'Routing info' },
  { name: '/models', description: 'Model registry' },
  { name: '/providers', description: 'Provider adapters' },
  { name: '/keys', description: 'API key status' },
  { name: '/config', description: 'Configure agent' },
  { name: '/context', description: 'Show context info' },
  { name: '/permissions', description: 'Manage permissions' },
  { name: '/doctor', description: 'Diagnostics' },
  { name: '/exit', description: 'Exit Crown Code' },
];

export function PromptInput({ onSubmit, disabled = false }: PromptInputProps) {
  const [input, setInput] = useState('');
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [showCommands, setShowCommands] = useState(false);
  const [commandFilter, setCommandFilter] = useState('');
  const [selectedCommand, setSelectedCommand] = useState(0);
  const { history, agentState } = useAppStore();
  const inputRef = useRef('');
  const [cursorVisible, setCursorVisible] = useState(true);

  const filteredCommands = SLASH_COMMANDS.filter((cmd) =>
    cmd.name.toLowerCase().includes(commandFilter.toLowerCase()) ||
    cmd.description.toLowerCase().includes(commandFilter.toLowerCase())
  );

  useEffect(() => {
    if (showCommands && selectedCommand >= filteredCommands.length) {
      setSelectedCommand(Math.max(0, filteredCommands.length - 1));
    }
  }, [filteredCommands.length, selectedCommand, showCommands]);

  // Cursor blink
  useEffect(() => {
    const interval = setInterval(() => setCursorVisible((v) => !v), 530);
    return () => clearInterval(interval);
  }, []);

  const handleSubmit = useCallback(() => {
    const trimmed = inputRef.current.trim();
    if (!trimmed) return;

    onSubmit(trimmed);
    setInput('');
    inputRef.current = '';
    setHistoryIndex(-1);
    setShowCommands(false);
  }, [onSubmit]);

  const handleSlashCommand = useCallback((cmd: string) => {
    onSubmit(cmd);
    setInput('');
    inputRef.current = '';
    setShowCommands(false);
  }, [onSubmit]);

  useInput((inputChar, key) => {
    if (key.return) {
      if (showCommands && filteredCommands.length > 0) {
        const cmd = filteredCommands[selectedCommand];
        if (cmd) {
          handleSlashCommand(cmd.name);
          return;
        }
      }
      handleSubmit();
      return;
    }

    if (key.backspace) {
      if (showCommands) {
        if (commandFilter.length > 0) {
          setCommandFilter((s) => s.slice(0, -1));
        } else {
          setShowCommands(false);
        }
        return;
      }
      if (input.length > 0) {
        const newInput = input.slice(0, -1);
        setInput(newInput);
        inputRef.current = newInput;
      }
      return;
    }

    if (key.escape) {
      if (showCommands) {
        setShowCommands(false);
        return;
      }
      setInput('');
      inputRef.current = '';
      return;
    }

    if (key.upArrow) {
      if (showCommands) {
        setSelectedCommand(Math.max(0, selectedCommand - 1));
        return;
      }
      if (history.length > 0) {
        const newIdx = historyIndex === -1 ? history.length - 1 : Math.max(0, historyIndex - 1);
        setHistoryIndex(newIdx);
        const cmd = history[newIdx];
        if (cmd) {
          setInput(cmd);
          inputRef.current = cmd;
        }
      }
      return;
    }

    if (key.downArrow) {
      if (showCommands) {
        setSelectedCommand(Math.min(filteredCommands.length - 1, selectedCommand + 1));
        return;
      }
      if (historyIndex !== -1) {
        const newIdx = historyIndex + 1;
        if (newIdx >= history.length) {
          setHistoryIndex(-1);
          setInput('');
          inputRef.current = '';
        } else {
          setHistoryIndex(newIdx);
          const cmd = history[newIdx];
          if (cmd) {
            setInput(cmd);
            inputRef.current = cmd;
          }
        }
      }
      return;
    }

    // Handle slash command prefix
    if (inputChar === '/' && input === '' && !showCommands) {
      setShowCommands(true);
      setCommandFilter('');
      setSelectedCommand(0);
      return;
    }

    // If showing commands, filter them
    if (showCommands) {
      setCommandFilter(input + inputChar);
      return;
    }

    // Regular character input — ALWAYS accept, even when agent is working
    if (!key.ctrl && !key.meta && inputChar) {
      const newInput = input + inputChar;
      setInput(newInput);
      inputRef.current = newInput;
      setHistoryIndex(-1);
    }
  });

  const RED = T.accent.primary;
  const WHITE = T.text.primary;
  const MUTED = T.text.muted;
  const isWorking = agentState !== 'idle' && agentState !== 'error' && agentState !== 'done';

  // Show what the user is typing even while working
  if (isWorking) {
    return (
      <Box flexDirection="column" paddingX={1}>
        {showCommands && filteredCommands.length > 0 && (
          <Box flexDirection="column" marginBottom={1} paddingX={1}>
            <Text color={MUTED}>{'─'.repeat(40)}</Text>
            {filteredCommands.slice(0, 10).map((cmd, i) => (
              <Box key={cmd.name} gap={2}>
                <Text color={i === selectedCommand ? RED : T.text.secondary} bold={i === selectedCommand}>
                  {i === selectedCommand ? '❯' : ' '}
                </Text>
                <Text color={i === selectedCommand ? WHITE : T.text.secondary} bold>
                  {cmd.name.padEnd(14)}
                </Text>
                <Text color={MUTED}>{cmd.description}</Text>
              </Box>
            ))}
            <Text color={MUTED}>{'─'.repeat(40)}</Text>
          </Box>
        )}
        <Box gap={1} alignItems="center">
          <Text color={T.status.warning} bold>{'\u2588'}</Text>
          <Text color={input ? WHITE : MUTED}>
            {input || getStateLabel(agentState)}
          </Text>
          <Text color={cursorVisible ? RED : ' '} bold>█</Text>
        </Box>
        {!input && (
          <Box paddingLeft={3}>
            <Text color={T.text.muted}>Enter to interrupt</Text>
          </Box>
        )}
      </Box>
    );
  }

  return (
    <Box flexDirection="column" paddingX={1}>
      {showCommands && filteredCommands.length > 0 && (
        <Box flexDirection="column" marginBottom={1} paddingX={1}>
          <Text color={MUTED}>{'─'.repeat(40)}</Text>
          {filteredCommands.slice(0, 10).map((cmd, i) => (
            <Box key={cmd.name} gap={2}>
              <Text color={i === selectedCommand ? RED : T.text.secondary} bold={i === selectedCommand}>
                {i === selectedCommand ? '❯' : ' '}
              </Text>
              <Text color={i === selectedCommand ? WHITE : T.text.secondary} bold>
                {cmd.name.padEnd(14)}
              </Text>
              <Text color={MUTED}>{cmd.description}</Text>
            </Box>
          ))}
          <Text color={MUTED}>{'─'.repeat(40)}</Text>
        </Box>
      )}
      <Box gap={1} alignItems="center">
        <Text color={RED} bold>❯</Text>
        <Text color={input ? WHITE : MUTED}>
          {input || 'Ask anything...'}
        </Text>
        <Text color={cursorVisible ? RED : ' '} bold>█</Text>
      </Box>
    </Box>
  );
}

function getStateLabel(state: string): string {
  switch (state) {
    case 'thinking': return 'Thinking...';
    case 'streaming': return 'Generating... (Enter to interrupt)';
    case 'executing_tool': return 'Running tool... (Enter to interrupt)';
    case 'waiting_for_permission': return 'Waiting for approval...';
    default: return 'Working...';
  }
}

/**
 * Command Palette for Crown Code
 * Triggered by Ctrl+P, provides fuzzy search over commands
 */

import React, { useState } from 'react';
import { Box, Text, useInput } from 'ink';
import { useAppStore } from '../../app/state/index.js';

interface PaletteCommand {
  label: string;
  description: string;
  action: string;
  category: string;
}

const PALETTE_COMMANDS: PaletteCommand[] = [
  { label: 'Show Git Status', description: 'View repository status', action: '/status', category: 'Git' },
  { label: 'Show Git Diff', description: 'View current changes', action: '/diff', category: 'Git' },
  { label: 'Show Git Log', description: 'View recent commits', action: 'git log', category: 'Git' },
  { label: 'Clear Conversation', description: 'Start fresh', action: '/clear', category: 'Chat' },
  { label: 'Compress Context', description: 'Free up context space', action: '/compact', category: 'Chat' },
  { label: 'Show Context', description: 'View token usage', action: '/context', category: 'Chat' },
  { label: 'Select Model', description: 'Change AI model', action: '/model', category: 'Config' },
  { label: 'Open Configuration', description: 'View settings', action: '/config', category: 'Config' },
  { label: 'Manage Permissions', description: 'View permission settings', action: '/permissions', category: 'Config' },
  { label: 'Run Diagnostics', description: 'Check system health', action: '/doctor', category: 'System' },
  { label: 'Show Agent Status', description: 'View agent state', action: '/status', category: 'System' },
  { label: 'Help', description: 'Show all commands', action: '/help', category: 'System' },
];

function fuzzyMatch(query: string, text: string): boolean {
  const lower = query.toLowerCase();
  const lowerText = text.toLowerCase();
  if (lowerText.includes(lower)) return true;

  let qi = 0;
  for (let i = 0; i < lowerText.length && qi < lower.length; i++) {
    if (lowerText[i] === lower[qi]) qi++;
  }
  return qi === lower.length;
}

export function CommandPalette() {
  const { showCommandPalette, toggleCommandPalette, setAgentState } = useAppStore();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  if (!showCommandPalette) return null;

  const filtered = PALETTE_COMMANDS.filter(
    (cmd) => fuzzyMatch(query, cmd.label) || fuzzyMatch(query, cmd.description)
  );

  useInput((inputChar, key) => {
    if (key.escape) {
      toggleCommandPalette();
      setQuery('');
      setSelectedIndex(0);
      return;
    }

    if (key.upArrow) {
      setSelectedIndex(Math.max(0, selectedIndex - 1));
      return;
    }

    if (key.downArrow) {
      setSelectedIndex(Math.min(filtered.length - 1, selectedIndex + 1));
      return;
    }

    if (key.return) {
      const cmd = filtered[selectedIndex];
      if (cmd) {
        toggleCommandPalette();
        setQuery('');
        setSelectedIndex(0);
        // Execute the command through the agent
        // This dispatches to the slash command handler
        useAppStore.getState().addToHistory(cmd.action);
      }
      return;
    }

    if (key.backspace) {
      setQuery((q) => q.slice(0, -1));
      setSelectedIndex(0);
      return;
    }

    if (inputChar && !key.ctrl && !key.meta) {
      setQuery((q) => q + inputChar);
      setSelectedIndex(0);
    }
  });

  // Group commands by category
  const grouped = new Map<string, PaletteCommand[]>();
  for (const cmd of filtered) {
    const group = grouped.get(cmd.category) || [];
    group.push(cmd);
    grouped.set(cmd.category, group);
  }

  let flatIndex = 0;

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor="#FF3B30"
      paddingX={1}
      paddingTop={1}
      paddingBottom={1}
      width="100%"
    >
      <Box paddingBottom={1}>
        <Text color="#85858D">
          {query || 'Search commands...'}
        </Text>
        <Text color="#FF3B30">█</Text>
      </Box>

      {[...grouped.entries()].map(([category, commands]) => (
        <Box key={category} flexDirection="column" paddingBottom={1}>
          <Text color="#85858D" bold>
            {category}
          </Text>
          {commands.map((cmd) => {
            const idx = flatIndex++;
            const isSelected = idx === selectedIndex;
            return (
              <Box key={cmd.label} gap={1}>
                <Text color={isSelected ? '#FF3B30' : '#85858D'}>
                  {isSelected ? '❯' : ' '}
                </Text>
                <Text color={isSelected ? '#F5F5F5' : '#C7C7CC'}>
                  {cmd.label}
                </Text>
                <Text color="#85858D">
                  {cmd.description}
                </Text>
              </Box>
            );
          })}
        </Box>
      ))}

      {filtered.length === 0 && (
        <Text color="#85858D">
          No matching commands
        </Text>
      )}
    </Box>
  );
}

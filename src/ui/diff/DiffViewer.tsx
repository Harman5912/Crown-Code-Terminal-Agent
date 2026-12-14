/**
 * Diff viewer component for Crown Code
 * Renders unified diffs with syntax-aware colors
 */

import React, { useState } from 'react';
import { Box, Text } from 'ink';
import { theme } from '../theme/index.js';
import { diffLines as computeDiffLines, type Change } from 'diff';

const T = theme;

interface DiffLine {
  type: 'add' | 'remove' | 'context' | 'header';
  content: string;
  oldLineNum?: number;
  newLineNum?: number;
}

interface DiffViewerProps {
  filePath: string;
  oldContent: string;
  newContent: string;
  collapsible?: boolean;
}

export function DiffViewer({ filePath, oldContent, newContent, collapsible = true }: DiffViewerProps) {
  const [expanded, setExpanded] = useState(!collapsible);
  const terminalWidth = process.stdout.columns || 80;

  const changes = computeDiffLines(oldContent, newContent);
  const diffResult = buildDiffLines(changes);

  if (diffResult.length === 0) {
    return (
      <Box paddingX={1}>
        <Text color={T.text.muted}>No changes</Text>
      </Box>
    );
  }

  const addedCount = diffResult.filter((l) => l.type === 'add').length;
  const removedCount = diffResult.filter((l) => l.type === 'remove').length;
  const maxContentWidth = terminalWidth - 12;

  return (
    <Box flexDirection="column" paddingTop={0} paddingLeft={1}>
      <Box gap={1} paddingBottom={collapsible ? 0 : 1}>
        <Text color={T.text.muted}>{expanded ? '▼' : '▶'}</Text>
        <Text color={T.text.primary} bold>{filePath}</Text>
        <Text color={T.status.success}>+{addedCount}</Text>
        <Text color={T.status.error}>-{removedCount}</Text>
        {collapsible && (
          <Text color={T.text.muted}>{expanded ? '' : '[press Enter to expand]'}</Text>
        )}
      </Box>
      {expanded && (
        <Box flexDirection="column">
          {diffResult.map((line, i) => {
            const lineNum = line.type === 'remove' ? line.oldLineNum : line.newLineNum;
            const numStr = lineNum != null ? String(lineNum).padStart(4) : '    ';
            const content = line.content.slice(0, maxContentWidth);
            const padContent = content.padEnd(maxContentWidth);

            return (
              <Text key={i}>
                <Text color={T.text.muted}>{numStr} │</Text>
                <Text color={getDiffLineColor(line.type)}>{getDiffLinePrefix(line.type)}{padContent}</Text>
              </Text>
            );
          })}
        </Box>
      )}
    </Box>
  );
}

function getDiffLineColor(type: DiffLine['type']): string {
  switch (type) {
    case 'add': return T.diff.added;
    case 'remove': return T.diff.removed;
    case 'header': return T.status.info;
    default: return T.text.secondary;
  }
}

function getDiffLinePrefix(type: DiffLine['type']): string {
  switch (type) {
    case 'add': return '+ ';
    case 'remove': return '- ';
    case 'header': return '  ';
    default: return '  ';
  }
}

function buildDiffLines(changes: Change[]): DiffLine[] {
  const result: DiffLine[] = [];
  let oldLine = 1;
  let newLine = 1;

  for (const change of changes) {
    const lines = change.value.split('\n');
    // diff may produce a trailing empty string from split
    if (lines[lines.length - 1] === '') lines.pop();

    for (const line of lines) {
      if (change.added) {
        result.push({
          type: 'add',
          content: line,
          newLineNum: newLine++,
        });
      } else if (change.removed) {
        result.push({
          type: 'remove',
          content: line,
          oldLineNum: oldLine++,
        });
      } else {
        result.push({
          type: 'context',
          content: line,
          oldLineNum: oldLine++,
          newLineNum: newLine++,
        });
      }
    }
  }

  return result;
}

/**
 * Standalone diff display for showing raw diff text
 */
export function DiffTextView({ diff, title }: { diff: string; title?: string }) {
  const lines = diff.split('\n');
  const terminalWidth = process.stdout.columns || 80;
  const maxContentWidth = terminalWidth - 12;

  return (
    <Box flexDirection="column" paddingTop={0} paddingLeft={1}>
      {title && (
        <Box paddingBottom={1}>
          <Text color={T.text.primary} bold>{title}</Text>
        </Box>
      )}
      {lines.map((line, i) => {
        const content = line.slice(0, maxContentWidth);
        let color = T.text.secondary;
        if (line.startsWith('+')) color = T.diff.added;
        else if (line.startsWith('-')) color = T.diff.removed;
        else if (line.startsWith('@@')) color = T.status.info;
        else if (line.startsWith('diff') || line.startsWith('index')) color = T.text.muted;

        return (
          <Text key={i} color={color}>
            {content}
          </Text>
        );
      })}
    </Box>
  );
}

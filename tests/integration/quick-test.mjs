/**
 * Quick test: verify Ollama + qwen3-coder:30b works
 * Simple test first, then website creation
 */

const OLLAMA_URL = 'http://localhost:11434';
const MODEL = 'qwen3-coder:30b';

console.log('● Testing Ollama connection...');

try {
  const resp = await fetch(`${OLLAMA_URL}/api/version`);
  const data = await resp.json();
  console.log(`✓ Ollama ${data.version} running`);
} catch (e) {
  console.error('✕ Ollama not running:', e.message);
  process.exit(1);
}

console.log('● Testing model with a simple request...');

const startTime = Date.now();
let responseText = '';
let toolCalls = [];

try {
  const resp = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        {
          role: 'system',
          content: 'You are a helpful coding assistant. When asked to create a file, respond with a JSON tool call: {"tool":"write_file","path":"<path>","content":"<content>"}',
        },
        {
          role: 'user',
          content: 'Create a file called test-site/index.html with a simple HTML page that says "Hello from Crown Code" with a red heading.',
        },
      ],
      tools: [
        {
          type: 'function',
          function: {
            name: 'write_file',
            description: 'Write content to a file',
            parameters: {
              type: 'object',
              properties: {
                path: { type: 'string' },
                content: { type: 'string' },
              },
              required: ['path', 'content'],
            },
          },
        },
      ],
      stream: true,
    }),
  });

  if (!resp.ok) {
    console.error(`✕ API error: ${resp.status}`);
    const body = await resp.text();
    console.error(body);
    process.exit(1);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const data = JSON.parse(line);

        if (data.message?.content) {
          responseText += data.message.content;
          process.stdout.write(data.message.content);
        }

        if (data.message?.tool_calls) {
          for (const tc of data.message.tool_calls) {
            toolCalls.push({
              name: tc.function?.name || '',
              input: tc.function?.arguments || {},
            });
          }
        }
      } catch { /* skip */ }
    }
  }

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`\n\n✓ Model responded in ${elapsed}s`);
  console.log(`✓ Tool calls received: ${toolCalls.length}`);

  if (toolCalls.length > 0) {
    console.log('\n● Executing tool calls...');

    const { writeFileSync, mkdirSync, existsSync } = await import('node:fs');
    const { join } = await import('node:path');
    const cwd = process.cwd();

    for (const tc of toolCalls) {
      if (tc.name === 'write_file') {
        const filePath = join(cwd, tc.input.path);
        const dir = filePath.substring(0, filePath.lastIndexOf('/'));
        if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
        writeFileSync(filePath, tc.input.content || '');
        console.log(`✓ Created ${tc.input.path}`);
      }
    }

    // Launch the website
    const indexFile = join(cwd, 'test-site', 'index.html');
    if (existsSync(indexFile)) {
      console.log('\n● Launching website...');

      const { spawn } = await import('node:child_process');
      const server = spawn('node', ['-e', `
        const http = require('http');
        const fs = require('fs');
        const path = require('path');
        const server = http.createServer((req, res) => {
          const content = fs.readFileSync(path.join('${cwd.replace(/\\/g, '\\\\')}', 'test-site', 'index.html'), 'utf-8');
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(content);
        });
        server.listen(3000, () => console.log('Website live at http://localhost:3000'));
      `], { stdio: 'pipe' });

      server.stdout?.on('data', (d) => console.log(`✓ ${d.toString().trim()}`));
      server.stderr?.on('data', (d) => console.log(`✗ ${d.toString().trim()}`));

      await new Promise(r => setTimeout(r, 1500));

      const { execSync } = await import('node:child_process');
      try {
        execSync('start http://localhost:3000', { stdio: 'ignore' });
        console.log('✓ Opened http://localhost:3000 in browser');
      } catch {
        console.log('○ Open http://localhost:3000 manually');
      }

      console.log('\n═══════════════════════════════════════');
      console.log('  ✓ CROWN CODE E2E TEST PASSED');
      console.log('  ✓ Website live at http://localhost:3000');
      console.log('═══════════════════════════════════════');
    }
  } else {
    console.log('\n○ Model did not use tool calls');
    console.log('○ Response was:', responseText.slice(0, 200));
  }

} catch (e) {
  console.error(`\n✕ Error: ${e.message}`);
  process.exit(1);
}

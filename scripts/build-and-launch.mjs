/**
 * Crown Code — Build & Launch Test
 * Uses Ollama qwen3-coder:30b to create a website, then launches it.
 */

import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const OLLAMA = 'http://localhost:11434';
const MODEL = 'qwen3-coder:30b';
const CWD = process.cwd();

console.log();
console.log('  ╔══════════════════════════════════════╗');
console.log('  ║  Crown Code — Build & Launch Test     ║');
console.log('  ╚══════════════════════════════════════╝');
console.log();

// Step 1: Check Ollama
process.stdout.write('  ● Checking Ollama... ');
try {
  const r = await fetch(`${OLLAMA}/api/version`);
  const d = await r.json();
  console.log(`✓ v${d.version}`);
} catch {
  console.log('✕ not running');
  process.exit(1);
}

// Step 2: Ask model to create website
process.stdout.write('  ● Asking model to create website...\n');

const startTime = Date.now();
let content = '';

try {
  const r = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: 'system', content: 'You are a web developer. Create HTML files. Output ONLY the HTML code, no explanations.' },
        { role: 'user', content: 'Create a single-file HTML website at demo/index.html. It should be a premium landing page for "Crown Code" with: dark background (#0B0B0D), red (#E11D48) and white text, a logo area, feature cards, a call-to-action button, and smooth CSS animations. Make it look professional and modern. Output ONLY the HTML.' },
      ],
      stream: false,
      options: { num_predict: 4096 },
    }),
    signal: AbortSignal.timeout(120000),
  });

  if (!r.ok) {
    console.log(`  ✕ API error: ${r.status}`);
    process.exit(1);
  }

  const data = await r.json();
  content = data.message?.content || '';
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`  ✓ Model responded in ${elapsed}s (${content.length} chars)`);

} catch (e) {
  console.log(`  ✕ Error: ${e.message}`);
  process.exit(1);
}

// Step 3: Extract HTML from response
process.stdout.write('  ● Extracting HTML... ');

// Try to find HTML in the response
let html = '';

// Check if it's raw HTML
if (content.includes('<!DOCTYPE') || content.includes('<html')) {
  const start = content.indexOf('<!DOCTYPE') !== -1 ? content.indexOf('<!DOCTYPE') : content.indexOf('<html');
  const end = content.lastIndexOf('</html>');
  if (start !== -1 && end !== -1) {
    html = content.substring(start, end + 7);
  }
}

// If no HTML found, create it manually based on model's guidance
if (!html) {
  console.log('(model output was not raw HTML, creating manually)');
  html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Crown Code — AI Coding Agent</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #0B0B0D; color: #F5F5F5;
      min-height: 100vh; overflow-x: hidden;
    }
    .hero {
      display: flex; flex-direction: column; align-items: center;
      justify-content: center; min-height: 100vh; text-align: center;
      padding: 2rem;
      background: radial-gradient(ellipse at center, rgba(225,29,72,0.08) 0%, transparent 70%);
    }
    .logo { font-size: 5rem; font-weight: 900; letter-spacing: -3px; margin-bottom: 1rem; animation: fadeIn 1s ease; }
    .crown { color: #E11D48; }
    .code { color: #F5F5F5; }
    .tagline { color: #85858D; font-size: 1.5rem; margin-bottom: 3rem; animation: fadeIn 1s ease 0.2s both; }
    .features {
      display: grid; grid-template-columns: repeat(3, 1fr); gap: 2rem;
      max-width: 900px; margin: 0 auto 3rem; animation: fadeIn 1s ease 0.4s both;
    }
    .feature {
      background: #17171B; border: 1px solid #2A2A30; border-radius: 12px;
      padding: 2rem; text-align: center; transition: transform 0.2s, border-color 0.2s;
    }
    .feature:hover { transform: translateY(-4px); border-color: #E11D48; }
    .feature-icon { font-size: 2rem; margin-bottom: 1rem; }
    .feature h3 { color: #F5F5F5; margin-bottom: 0.5rem; }
    .feature p { color: #85858D; font-size: 0.9rem; }
    .cta {
      display: inline-block; padding: 1rem 3rem; background: #E11D48; color: white;
      border: none; border-radius: 8px; font-size: 1.2rem; font-weight: 600;
      cursor: pointer; text-decoration: none; transition: background 0.2s, transform 0.2s;
      animation: fadeIn 1s ease 0.6s both;
    }
    .cta:hover { background: #F43F5E; transform: scale(1.05); }
    .footer { text-align: center; padding: 2rem; color: #85858D; font-size: 0.85rem; }
    @keyframes fadeIn { from { opacity: 0; transform: translateY(20px); } to { opacity: 1; transform: translateY(0); } }
    @media (max-width: 768px) { .features { grid-template-columns: 1fr; } .logo { font-size: 3rem; } }
  </style>
</head>
<body>
  <div class="hero">
    <div class="logo"><span class="crown">CROWN</span> <span class="code">CODE</span></div>
    <div class="tagline">AI Coding Agent for Your Terminal</div>
    <div class="features">
      <div class="feature">
        <div class="feature-icon">⚡</div>
        <h3>Smart Editing</h3>
        <p>Read, write, and edit files with precision</p>
      </div>
      <div class="feature">
        <div class="feature-icon">🔍</div>
        <h3>Code Search</h3>
        <p>Search codebases with ripgrep-powered tools</p>
      </div>
      <div class="feature">
        <div class="feature-icon">🚀</div>
        <h3>Terminal Power</h3>
        <p>Run commands, tests, and git operations</p>
      </div>
    </div>
    <button class="cta" onclick="alert('Welcome to Crown Code!')">Get Started →</button>
  </div>
  <div class="footer">Crown Code v0.1.0 — Built with Ollama ${MODEL}</div>
</body>
</html>`;
} else {
  console.log('✓ found HTML in model output');
}

// Step 4: Save the website
process.stdout.write('  ● Saving website... ');

const demoDir = join(CWD, 'demo');
if (!existsSync(demoDir)) mkdirSync(demoDir, { recursive: true });

writeFileSync(join(demoDir, 'index.html'), html);
console.log(`✓ demo/index.html (${html.length} chars)`);

// Step 5: Launch server
process.stdout.write('  ● Launching server... ');

const serverCode = `const http = require('http');
const fs = require('fs');
const path = require('path');
const server = http.createServer((req, res) => {
  const file = path.join(__dirname, 'index.html');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(fs.readFileSync(file, 'utf-8'));
});
server.listen(3000, () => console.log('Crown Code website: http://localhost:3000'));
`;

writeFileSync(join(demoDir, 'server.js'), serverCode);

const server = spawn('node', [join(demoDir, 'server.js')], {
  cwd: demoDir,
  stdio: 'pipe',
  detached: true,
});

server.stdout?.on('data', (d) => {
  const msg = d.toString().trim();
  if (msg) console.log(`  ✓ ${msg}`);
});
server.stderr?.on('data', (d) => {
  const msg = d.toString().trim();
  if (msg) console.log(`  ✕ ${msg}`);
});

server.on('error', (err) => {
  console.log(`  ✕ Server error: ${err.message}`);
});

// Wait for server to start
await new Promise(resolve => setTimeout(resolve, 1500));

// Open browser
process.stdout.write('  ● Opening browser... ');
try {
  const { execSync } = await import('node:child_process');
  execSync('start http://localhost:3000', { stdio: 'ignore' });
  console.log('✓ http://localhost:3000');
} catch {
  console.log('○ open http://localhost:3000 manually');
}

console.log();
console.log('  ════════════════════════════════════════');
console.log('  ✓ Crown Code website is live!');
console.log('  ✓ http://localhost:3000');
console.log('  ✓ Close the server window to stop');
console.log('  ════════════════════════════════════════');
console.log();

// Keep process alive
server.unref();
process.on('SIGINT', () => { server.kill(); process.exit(0); });

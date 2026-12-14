# Crown Code

A premium terminal coding agent with Claude Code-level UX.

```
██████╗ ███████╗██████╗
██╔══██╗██╔════╝██╔══██╗
██████╔╝█████╗  ██║  ██║
██╔══██╗██╔══╝  ██║  ██║
██║  ██║███████╗██████╔╝
╚═╝  ╚═╝╚══════╝╚═════╝
         CODE
```

## Features

- **AI-Powered Coding** — Understands your codebase, makes multi-file changes, runs tests
- **Tool System** — Read/write/edit files, execute commands, search code, git integration
- **Permission Safety** — Dangerous operations require explicit confirmation
- **Diff Viewer** — See exactly what changed with syntax-aware diffs
- **Command Palette** — Quick access to all features via `Ctrl+P`
- **Slash Commands** — `/help`, `/clear`, `/diff`, `/status`, `/context`, and more
- **Keyboard-First** — Full keyboard navigation with familiar terminal conventions
- **Responsive Layout** — Adapts to terminal width from 80 to 200+ columns
- **Multi-Provider** — Supports Anthropic Claude and OpenAI GPT models
- **Red & White Identity** — Premium visual design with intentional accent colors

## Installation

```bash
npm install -g crown-code
```

Or from source:

```bash
git clone <repo-url>
cd crown-code
npm install
npm run build
npm link
```

## Quick Start

```bash
# Start interactive mode
crown-code

# Start with a task
crown-code "fix the failing tests"

# Use a specific model
crown-code --model claude-3-opus
```

## Configuration

Set your API key:

```bash
# For Anthropic (Claude)
export ANTHROPIC_API_KEY=your-key-here

# For OpenAI (GPT)
export OPENAI_API_KEY=your-key-here
```

### Environment Variables

| Variable | Description |
|----------|-------------|
| `ANTHROPIC_API_KEY` | Anthropic API key |
| `OPENAI_API_KEY` | OpenAI API key |
| `CROWN_MODEL` | Override default model |
| `CROWN_PROVIDER` | Override provider (`anthropic` or `openai`) |

### CLI Options

```bash
crown-code                         # Start interactive mode
crown-code "fix the failing tests" # Start with a task
crown-code --model claude-3-opus   # Use specific model
crown-code --provider openai       # Use OpenAI
crown-code --readonly              # Read-only mode
crown-code --help                  # Show help
crown-code --version               # Show version
```

## Usage

### Interactive Mode

Simply run `crown-code` and start typing:

```
› Add a health-check endpoint to this API
```

### Slash Commands

| Command | Description |
|---------|-------------|
| `/help` | Show all available commands |
| `/clear` | Clear conversation history |
| `/compact` | Compress context window |
| `/status` | Show agent status |
| `/context` | Show context usage |
| `/diff` | Show current git changes |
| `/model` | Show/change model |
| `/config` | Show configuration |
| `/permissions` | View permission settings |
| `/doctor` | Run diagnostics |
| `/exit` | Exit Crown Code |

### Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `Enter` | Send message |
| `Escape` | Clear input / close menu |
| `Ctrl+C` | Interrupt / exit |
| `Ctrl+L` | Clear conversation |
| `Ctrl+P` | Open command palette |
| `↑` / `↓` | Navigate history |
| `/` | Show slash commands |

## Tools

The agent has access to these built-in tools:

- **read_file** — Read file contents with optional line ranges
- **write_file** — Create or overwrite files
- **edit_file** — Find and replace text in files
- **list_files** — Browse directory structure
- **delete_file** — Remove files (requires confirmation)
- **terminal** — Execute shell commands
- **search** — Search codebase with regex patterns
- **glob** — Find files by glob pattern
- **git_status** — View repository status
- **git_diff** — View file changes
- **git_log** — View commit history
- **git_branch** — List branches

## Architecture

```
src/
├── app/            # Application shell and state management
│   ├── App.tsx     # Root component
│   └── state/      # Zustand state store
├── ui/             # UI components
│   ├── components/ # Core UI components
│   ├── input/      # Input components
│   ├── panels/     # Command palette, etc.
│   ├── diff/       # Diff viewer
│   └── theme/      # Centralized theme system
├── agent/          # Agent loop and orchestration
├── tools/          # Tool implementations
│   ├── filesystem/ # File operations
│   ├── shell/      # Command execution
│   ├── git/        # Git integration
│   ├── search/     # Code search
│   └── registry/   # Tool registry
├── providers/      # Model provider abstraction
│   ├── anthropic/  # Anthropic Claude API
│   └── openai/     # OpenAI GPT API
├── config/         # Configuration system
└── utils/          # Shared utilities
```

## Design Principles

1. **Terminal First** — Works in any terminal, including SSH and tmux
2. **Information Hierarchy** — What matters most is most visible
3. **Keyboard-First** — Everything accessible without a mouse
4. **Red as Identity** — Red is accent and brand, not decoration
5. **State Over Decoration** — Every visual element answers a question

## License

MIT

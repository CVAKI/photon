# Glossary
- **Main process**: Electron's Node.js process; owns terminal, files, agent runtime, keys.
- **Renderer**: the React UI (sandboxed, no direct Node access).
- **PTY**: pseudo-terminal; real PowerShell session via node-pty.
- **Sentinel**: unique marker echoed after a command so Phot(γ)n knows it finished and its exit code.
- **Workspace**: per-session folder the agent may read/write freely.
- **Skill**: a folder with `SKILL.md` (front-matter + instructions) the agent can load.
- **Gateway**: internal layer that routes LLM requests, rotates keys, enforces limits.
- **Key pool**: ordered set of API keys for one provider with health state.
- **HITL**: human-in-the-loop approval for risky actions.
- **Work order (WO)**: a self-contained unit of build work with acceptance criteria.


- **Web view**: the agent-controlled browser pane that replaces the terminal in the left pane. Isolated profile, visible to the user.
- **Handoff**: the agent pauses and asks the user to do a step in the web view (bot check, login, payment).
- **Inspector**: console, elements, network and storage panels for the web view, used by the agent and the user.
- **Preview server**: loopback-only static server that shows a workspace folder in the web view.
- **WSL shell**: a Linux shell tab (Windows Subsystem for Linux), for example Ubuntu or Kali.

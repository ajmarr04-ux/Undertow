# Undertow starter kit

1. Make an empty GitHub repository and put these files in it, including the hidden `.claude` folder.
2. In the repository settings, set Pages to deploy from GitHub Actions.
3. Read section 13 of `docs/spec.md` and change anything you disagree with.
4. Open the repository in Claude Code. Choose Opus and auto mode.
5. Paste the Module 1 block from `docs/goals.md`.
6. When it stops at a `needs-me` session, play it. Write what you think in the chat, then start the next module.

| File | What it is |
| --- | --- |
| `docs/spec.md` | The game design and technical plan |
| `docs/modules/` | Eight modules, split into small sessions |
| `docs/goals.md` | The `/goal` prompt for each module |
| `.claude/agents/` | The two builder subagents |
| `CLAUDE.md` | Rules every agent reads |
| `prototype/undertow3d.html` | The approved prototype. Open it in a browser |

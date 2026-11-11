# github-butler

Agent SDK project (`@grok/agent-sdk`). This file is
for coding agents editing the project. The served agent's prompt is
`bot/instructions.md`.

## Loop

```bash
agent-sdk validate --dir .
agent-sdk info --dir . --json
agent-sdk run --dir . --message "..."
agent-sdk eval --dir .
npm run check
```

Run the CLI under Node, never Bun.

## Layout

- `bot/instructions.md` is the always-on prompt. Keep it short.
- `bot/tools/<name>.ts` is one tool per file. The filename is the tool name.
- `bot/lib/` is shared code. Never discovered.
- `evals/` is filesystem evals (`evals/evals.config.ts` required).
  Not `bot/evals/`. That path is ignored.

## Repo review

- `bot/tools/list_repos.ts` and `bot/tools/review_repo.ts` are read-only
  (`effect: "read"`). They gather evidence only; report-card wording lives
  in `bot/instructions.md`.
- Shared helpers (error classification, secret-path detection, excerpt
  redaction, byte caps) live in `bot/lib/github_review.ts`.
- Never fetch or return contents of secret-looking files; report paths only.
  Keep excerpts redacted and within the byte budget.
- Token needs fine-grained "Contents: Read-only" + "Metadata: Read-only"
  with Repository access = All repositories.
- Any GitHub write still goes through `create_draft` → `approve_draft`.
  Keep the `purpose === "eval"` gate in `approve_draft.ts`.

## Do not

- Grow host TypeScript for formatting, classification, or reply composition.
  That stays in instructions/skills. Host code owns auth, idempotency,
  evidence seeding, and side-effect gates.
- Add npm deps on a first cut. Stick to what `@grok/agent-sdk` already ships.
- Point `serve` at a parent folder during bring-up. It mounts every sibling.

## Pointers

- Package loop: `node_modules/@grok/agent-sdk/AGENTS.md`
- Skills: `node_modules/@grok/agent-sdk/skills/` (`create-agent`, `deploy`, `evals`, `hillclimb`, `debug`)
- Docs: `npx @grok/agent-sdk docs`
- LLM docs index: `node_modules/@grok/agent-sdk/dist/docs/llms.txt`

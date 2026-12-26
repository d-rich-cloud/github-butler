# github-butler

A self-hosted AI agent that reviews my GitHub repos and drafts issues for a human to approve before anything gets created.

> **Status:** early stage / personal learning project. The code is on the `main` branch.

## What it does

- **Scans** my open issues and PRs (`scan_user_items`)
- **Lists and reviews repos** (`list_repos`, `review_repo`) and flags hygiene gaps: missing LICENSE, topics, or `.gitignore`, README/tree mismatches, broken Pages sites
- **Drafts issues** for each finding (`create_draft`, `list_drafts`)
- **Human-in-the-loop:** nothing is posted to GitHub until I run `approve_draft`. `reject_draft` throws a draft away.

The first live run reviewed 16 of my 19 repos and turned up real fixes, including a broken GitHub Pages site.

## How it works

- Built on the Grok Agent SDK, served locally: `npx --yes "@grok/agent-sdk@0.6.0" serve`
- Bound to `127.0.0.1` only, so there's no public endpoint
- An eval gate in `approve_draft` makes sure test/eval runs never create real issues
- Runs as a macOS LaunchAgent so it starts at login

## Setup (outline)

1. Clone the repo (the default branch is `main`).
2. Create a fine-grained GitHub token with **Contents: Read**, **Metadata: Read**, **Issues: Read/Write**, and **Pull requests: Read**.
3. Store it in a secret store (I use the macOS Keychain) and expose it to the agent as `GITHUB_TOKEN`. Never commit it.
4. Start the server and open the playground on localhost.

## Why I built it

I'm learning how AI agents can support GRC and incident response work safely: least-privilege tokens, local-only hosting, eval gates, and a human approval step before any action.

Built by David Rich.

import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { newDraftId, writeDraft, type Draft } from "../lib/drafts.js";

export default defineTool({
  description: prompt`
    Store a proposed GitHub issue as a pending draft in host.kv.
    Never create the GitHub issue here — call approve_draft after the
    user confirms, or reject_draft to discard it.
  `,
  effect: "write",
  inputSchema: z.object({
    title: z.string().min(1).describe("Issue title"),
    body: z.string().describe("Issue body markdown"),
    owner: z.string().min(1).describe("GitHub repository owner"),
    repo: z.string().min(1).describe("GitHub repository name"),
    labels: z.array(z.string()).optional().describe("Optional labels"),
  }),
  async execute({ title, body, owner, repo, labels }, ctx) {
    const now = new Date().toISOString();
    const draft: Draft = {
      id: newDraftId(),
      title,
      body,
      owner,
      repo,
      labels: labels ?? [],
      status: "pending",
      createdAt: now,
      updatedAt: now,
    };
    await writeDraft(ctx.host.kv, draft);
    return {
      stored: true,
      draft: {
        id: draft.id,
        title: draft.title,
        owner: draft.owner,
        repo: draft.repo,
        status: draft.status,
      },
    };
  },
});

import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { readDraft, writeDraft } from "../lib/drafts.js";

export default defineTool({
  description: prompt`
    Approve a pending draft and create the GitHub issue via the
    authenticated GitHub token. Call only after the user confirms.
  `,
  effect: "write",
  inputSchema: z.object({
    draftId: z.string().min(1).describe("Draft id from create_draft / list_drafts"),
  }),
  dryRunResult: ({ draftId }) => ({
    created: false,
    reason: "dry-run",
    draftId,
  }),
  async execute({ draftId }, ctx) {
    if (ctx.session.purpose === "eval") {
      return { created: false, reason: "eval", draftId };
    }

    const draft = await readDraft(ctx.host.kv, draftId);
    if (!draft) {
      return { created: false, reason: "not_found", draftId };
    }
    if (draft.status === "approved" && draft.issueUrl) {
      return {
        created: false,
        reason: "already_approved",
        draftId,
        issueUrl: draft.issueUrl,
        issueNumber: draft.issueNumber,
      };
    }
    if (draft.status === "rejected") {
      return { created: false, reason: "rejected", draftId };
    }

    const octokit = await ctx.host.github.getOctokit();
    const { data: issue } = await octokit.rest.issues.create({
      owner: draft.owner,
      repo: draft.repo,
      title: draft.title,
      body: draft.body,
      labels: draft.labels.length > 0 ? draft.labels : undefined,
    });

    const updated = {
      ...draft,
      status: "approved" as const,
      updatedAt: new Date().toISOString(),
      issueUrl: issue.html_url,
      issueNumber: issue.number,
    };
    await writeDraft(ctx.host.kv, updated);

    return {
      created: true,
      draftId,
      issueUrl: issue.html_url,
      issueNumber: issue.number,
      owner: draft.owner,
      repo: draft.repo,
    };
  },
});

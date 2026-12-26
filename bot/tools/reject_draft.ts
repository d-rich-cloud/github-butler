import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { readDraft, writeDraft } from "../lib/drafts.js";

export default defineTool({
  description: prompt`
    Reject a pending draft so it is not filed as a GitHub issue.
    Keeps the draft record with status rejected for audit.
  `,
  effect: "write",
  inputSchema: z.object({
    draftId: z.string().min(1).describe("Draft id from create_draft / list_drafts"),
    reason: z.string().optional().describe("Optional rejection reason"),
  }),
  async execute({ draftId, reason }, ctx) {
    const draft = await readDraft(ctx.host.kv, draftId);
    if (!draft) {
      return { rejected: false, reason: "not_found", draftId };
    }
    if (draft.status === "approved") {
      return {
        rejected: false,
        reason: "already_approved",
        draftId,
        issueUrl: draft.issueUrl,
      };
    }
    if (draft.status === "rejected") {
      return { rejected: true, reason: "already_rejected", draftId };
    }

    const updated = {
      ...draft,
      status: "rejected" as const,
      updatedAt: new Date().toISOString(),
      body: reason
        ? `${draft.body}\n\n---\nRejected: ${reason}`
        : draft.body,
    };
    await writeDraft(ctx.host.kv, updated);
    return { rejected: true, draftId, reason: reason ?? null };
  },
});

import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { listDrafts } from "../lib/drafts.js";

export default defineTool({
  description: prompt`
    List issue drafts stored in host.kv. Defaults to pending drafts.
    Use before approve_draft or reject_draft.
  `,
  effect: "read",
  inputSchema: z.object({
    status: z
      .enum(["pending", "approved", "rejected", "all"])
      .optional()
      .describe("Filter by status; default pending"),
  }),
  async execute({ status }, ctx) {
    const filter = status === "all" ? undefined : (status ?? "pending");
    const drafts = await listDrafts(ctx.host.kv, filter);
    return {
      count: drafts.length,
      drafts: drafts.map((draft) => ({
        id: draft.id,
        title: draft.title,
        owner: draft.owner,
        repo: draft.repo,
        labels: draft.labels,
        status: draft.status,
        createdAt: draft.createdAt,
        issueUrl: draft.issueUrl,
        issueNumber: draft.issueNumber,
      })),
    };
  },
});

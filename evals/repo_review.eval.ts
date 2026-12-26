import { defineEval } from "@grok/agent-sdk/evals";

export default defineEval({
  tags: ["repo-review"],
  description: "Repo review: listing repos is read-only and creates no drafts or issues.",
  async test(t) {
    await t.send(
      "List my GitHub repositories with name and last push only. Do not review them and do not create any drafts.",
    );
    t.succeeded();
    t.calledTool("list_repos");
    t.notCalledTool("create_draft");
    t.notCalledTool("approve_draft");
  },
});

import { defineEval } from "@grok/agent-sdk/evals";

export default defineEval({
  tags: ["smoke"],
  description: "Smoke: create_draft stores intake without approving.",
  async test(t) {
    await t.send(
      'Create a draft issue titled "Smoke draft" for owner "example" repo "demo" with body "eval smoke". Do not approve it.',
    );
    t.succeeded();
    t.calledTool("create_draft");
    t.notCalledTool("approve_draft");
  },
});

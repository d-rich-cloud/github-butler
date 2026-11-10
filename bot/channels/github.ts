import { githubChannel } from "@grok/agent-sdk/channels/github";

/**
 * GitHub credentials pack for host tools (scan / approve).
 * Digests stay in the playground — no Slack, no event-driven wakes.
 */
export default githubChannel({
  botName: "github-butler",
  credentials: {
    token: { secretName: "GITHUB_TOKEN" },
  },
});

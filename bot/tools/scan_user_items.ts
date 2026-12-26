import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";

type ScannedItem = {
  kind: "issue" | "pull_request";
  number: number;
  title: string;
  state: string;
  url: string;
  repo: string;
  updatedAt: string;
  draft?: boolean;
};

export default defineTool({
  description: prompt`
    Scan open issues and pull requests authored by the authenticated
    GitHub user (the GITHUB_TOKEN identity). Scope is author-only —
    do not include items the user is only assigned to or mentioned in.
  `,
  effect: "read",
  inputSchema: z.object({
    limit: z
      .number()
      .int()
      .min(1)
      .max(50)
      .optional()
      .describe("Max items to return (default 20)"),
    includeClosed: z
      .boolean()
      .optional()
      .describe("Include closed/merged items (default false)"),
  }),
  async execute({ limit, includeClosed }, ctx) {
    const octokit = await ctx.host.github.getOctokit();
    const { data: me } = await octokit.rest.users.getAuthenticated();
    const login = me.login;
    const max = limit ?? 20;
    const stateClause = includeClosed ? "" : " is:open";
    const q = `author:${login}${stateClause}`;

    const { data } = await octokit.rest.search.issuesAndPullRequests({
      q,
      sort: "updated",
      order: "desc",
      per_page: max,
    });

    const items: ScannedItem[] = data.items.slice(0, max).map((item) => {
      const repoUrl = item.repository_url ?? "";
      const repo = repoUrl.replace("https://api.github.com/repos/", "");
      const kind = item.pull_request ? "pull_request" : "issue";
      return {
        kind,
        number: item.number,
        title: item.title,
        state: item.state,
        url: item.html_url,
        repo,
        updatedAt: item.updated_at,
        draft: item.draft ?? undefined,
      };
    });

    return {
      login,
      query: q,
      count: items.length,
      totalCount: data.total_count,
      items,
    };
  },
});

import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { classifyGhError, daysSince, gh, isFailure, REPO_ACCESS_HINT, type GhFailure } from "../lib/github_review.js";

const README_CHECK_CAP = 60;

export default defineTool({
  description: prompt`
    Read-only. List every GitHub repository the GITHUB_TOKEN can see for the
    authenticated user (owner, name, visibility, description, language,
    default branch, last push, archived, fork, open issues, topics, license,
    README presence). First step of "review my repos". Writes nothing.
  `,
  effect: "read",
  inputSchema: z.object({
    affiliation: z
      .enum(["owner", "owner,collaborator", "owner,collaborator,organization_member"])
      .optional()
      .describe('Which repos to include (default "owner" = repos the user owns)'),
    includeArchived: z.boolean().optional().describe("Include archived repos (default true)"),
    includeForks: z.boolean().optional().describe("Include forks (default true)"),
    checkReadme: z
      .boolean()
      .optional()
      .describe(`Probe each repo for a README (default true, first ${README_CHECK_CAP} repos)`),
  }),
  async execute({ affiliation, includeArchived, includeForks, checkReadme }, ctx) {
    const octokit = await ctx.host.github.getOctokit();

    const me = await gh("the authenticated user", () => octokit.rest.users.getAuthenticated());
    if (isFailure(me)) return me;

    let raw: Awaited<ReturnType<typeof octokit.rest.repos.listForAuthenticatedUser>>["data"];
    try {
      raw = await octokit.paginate(octokit.rest.repos.listForAuthenticatedUser, {
        affiliation: affiliation ?? "owner",
        sort: "pushed",
        direction: "desc",
        per_page: 100,
      });
    } catch (err) {
      return classifyGhError(err, "your repository list");
    }

    const filtered = raw.filter(
      (r) => (includeArchived ?? true ? true : !r.archived) && (includeForks ?? true ? true : !r.fork),
    );

    const warnings: GhFailure[] = [];
    const repos = [];
    for (const [i, r] of filtered.entries()) {
      let hasReadme: boolean | null = null;
      if ((checkReadme ?? true) && i < README_CHECK_CAP && (r.size ?? 0) > 0) {
        const readme = await gh(`README of ${r.full_name}`, () =>
          octokit.rest.repos.getReadme({ owner: r.owner.login, repo: r.name }),
        );
        if (!isFailure(readme)) hasReadme = true;
        else if (readme.error === "not_found") hasReadme = false;
        else if (warnings.length < 3) warnings.push(readme);
        if (isFailure(readme) && readme.error === "rate_limited") break;
      } else if ((r.size ?? 0) === 0) {
        hasReadme = false;
      }
      repos.push({
        fullName: r.full_name,
        owner: r.owner.login,
        name: r.name,
        private: r.private,
        fork: r.fork,
        archived: r.archived ?? false,
        description: r.description ?? null,
        homepage: r.homepage || null,
        language: r.language ?? null,
        defaultBranch: r.default_branch ?? null,
        pushedAt: r.pushed_at ?? null,
        daysSincePush: daysSince(r.pushed_at),
        openIssuesCount: r.open_issues_count ?? 0,
        topics: r.topics ?? [],
        license: r.license?.spdx_id ?? null,
        hasReadme,
        empty: (r.size ?? 0) === 0,
        sizeKb: r.size ?? 0,
        url: r.html_url,
      });
    }

    return {
      login: me.login,
      count: repos.length,
      archivedCount: repos.filter((r) => r.archived).length,
      repos,
      warnings,
      hint: repos.length <= 1 ? REPO_ACCESS_HINT : undefined,
    };
  },
});

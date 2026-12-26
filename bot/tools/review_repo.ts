import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import {
  CONTENTS_PERMISSION_HINT,
  daysSince,
  gh,
  isFailure,
  isManifest,
  isSecretLookingPath,
  isSourceCandidate,
  redactSecrets,
  sourceScore,
  type GhFailure,
} from "../lib/github_review.js";

const PER_FILE_CAP = { readme: 8_000, gitignore: 2_000, manifest: 4_000, workflow: 2_500, source: 6_000 };
const MAX_WORKFLOWS = 3;
const LARGE_FILE_BYTES = 5 * 1024 * 1024;

type Excerpt = { path: string; kind: string; bytes: number; truncated: boolean; content: string };

export default defineTool({
  description: prompt`
    Read-only. Gather review evidence for ONE repository: metadata, README,
    LICENSE, .gitignore, package manifests, top-level tree, CI workflows,
    recent commits, a small capped sample of source files, and file paths
    that look like committed secrets (paths only — values are never read or
    returned; any secret-looking value inside excerpts is redacted). Use the
    result to write a report card. Writes nothing to GitHub.
  `,
  effect: "read",
  inputSchema: z.object({
    owner: z.string().min(1).describe("Repository owner"),
    repo: z.string().min(1).describe("Repository name"),
    maxSourceFiles: z.number().int().min(0).max(12).optional().describe("Source files to sample (default 5)"),
    maxBytes: z
      .number()
      .int()
      .min(5_000)
      .max(80_000)
      .optional()
      .describe("Total excerpt byte budget across all files (default 35000)"),
  }),
  async execute({ owner, repo, maxSourceFiles, maxBytes }, ctx) {
    const octokit = await ctx.host.github.getOctokit();
    const full = `${owner}/${repo}`;
    const warnings: GhFailure[] = [];

    const meta = await gh(full, () => octokit.rest.repos.get({ owner, repo }));
    if (isFailure(meta)) return { repo: full, ...meta };

    const metadata = {
      fullName: meta.full_name,
      url: meta.html_url,
      private: meta.private,
      fork: meta.fork,
      archived: meta.archived,
      description: meta.description ?? null,
      homepage: meta.homepage || null,
      topics: meta.topics ?? [],
      language: meta.language ?? null,
      defaultBranch: meta.default_branch,
      license: meta.license?.spdx_id ?? null,
      createdAt: meta.created_at,
      pushedAt: meta.pushed_at,
      daysSincePush: daysSince(meta.pushed_at),
      openIssuesCount: meta.open_issues_count,
      stars: meta.stargazers_count,
      sizeKb: meta.size,
      hasIssues: meta.has_issues,
      hasPages: meta.has_pages,
    };

    const languages = await gh(`languages of ${full}`, () => octokit.rest.repos.listLanguages({ owner, repo }));

    // Full file tree (paths + sizes only, no contents).
    const tree = await gh(`file tree of ${full}`, () =>
      octokit.rest.git.getTree({ owner, repo, tree_sha: meta.default_branch, recursive: "1" }),
    );
    if (isFailure(tree)) {
      if (tree.error === "empty_repo" || (tree.error === "not_found" && meta.size === 0)) {
        return {
          repo: full,
          empty: true,
          metadata,
          note: "Repository has no commits. Suggest adding a README, LICENSE and .gitignore — or archiving/deleting it.",
        };
      }
      return {
        repo: full,
        metadata,
        contentsReadable: false,
        ...tree,
        hint: tree.error === "rate_limited" ? tree.hint : CONTENTS_PERMISSION_HINT,
      };
    }

    const blobs = tree.tree.filter((e) => e.type === "blob" && typeof e.path === "string") as {
      path: string;
      size?: number;
    }[];
    const paths = blobs.map((b) => b.path);
    const topLevel = tree.tree
      .filter((e) => e.path && !e.path.includes("/"))
      .map((e) => (e.type === "tree" ? `${e.path}/` : e.path!))
      .sort();

    const findPath = (re: RegExp) => paths.find((p) => re.test(p));
    const readmePath = findPath(/^readme(\.[a-z]+)?$/i) ?? findPath(/^(docs|\.github)\/readme(\.[a-z]+)?$/i);
    const licensePath = findPath(/^(licen[cs]e|copying)(\.[a-z]+)?$/i);
    const gitignorePath = paths.includes(".gitignore") ? ".gitignore" : undefined;
    const manifests = paths.filter(isManifest);
    const workflows = paths.filter((p) => /^\.github\/workflows\/[^/]+\.ya?ml$/i.test(p));
    const secretLookingPaths = paths.filter(isSecretLookingPath);

    const hygiene = {
      committedNodeModules: paths.some((p) => p.startsWith("node_modules/") || p.includes("/node_modules/")),
      committedDsStore: paths.filter((p) => /(^|\/)\.DS_Store$/.test(p)).length,
      committedBuildDirs: [...new Set(paths.map((p) => p.match(/^(dist|build|out|target|__pycache__)\//)?.[1]).filter(Boolean))],
      largeFiles: blobs
        .filter((b) => (b.size ?? 0) > LARGE_FILE_BYTES)
        .map((b) => ({ path: b.path, mb: Math.round(((b.size ?? 0) / 1048576) * 10) / 10 })),
      hasTests: paths.some((p) => /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$/i.test(p)),
      hasContributing: paths.some((p) => /(^|\/)contributing(\.[a-z]+)?$/i.test(p)),
      hasSecurityPolicy: paths.some((p) => /(^|\/)security(\.[a-z]+)?$/i.test(p)),
      hasDependabot: paths.some((p) => /^\.github\/dependabot\.ya?ml$/i.test(p)),
      hasEnvExample: paths.some((p) => /(^|\/)\.env\.(example|sample|template)$/i.test(p)),
    };

    // Capped, redacted excerpts.
    let budget = maxBytes ?? 35_000;
    let redactions = 0;
    const excerpts: Excerpt[] = [];
    const sizeOf = new Map(blobs.map((b) => [b.path, b.size ?? 0]));

    const fetchText = async (path: string, kind: string, cap: number) => {
      if (budget <= 0 || isSecretLookingPath(path)) return;
      const data = await gh(`${full}/${path}`, () =>
        octokit.rest.repos.getContent({ owner, repo, path, ref: meta.default_branch }),
      );
      if (isFailure(data)) {
        if (warnings.length < 5) warnings.push(data);
        return;
      }
      if (Array.isArray(data) || data.type !== "file" || typeof data.content !== "string") return;
      const decoded = Buffer.from(data.content, "base64").toString("utf8");
      if (decoded.includes("\u0000")) return; // binary
      const limit = Math.min(cap, budget);
      const slice = decoded.slice(0, limit);
      const red = redactSecrets(slice);
      redactions += red.redactions;
      budget -= slice.length;
      excerpts.push({ path, kind, bytes: decoded.length, truncated: decoded.length > limit, content: red.text });
    };

    if (readmePath) await fetchText(readmePath, "readme", PER_FILE_CAP.readme);
    if (gitignorePath) await fetchText(gitignorePath, "gitignore", PER_FILE_CAP.gitignore);
    for (const m of manifests.slice(0, 4)) await fetchText(m, "manifest", PER_FILE_CAP.manifest);
    for (const w of workflows.slice(0, MAX_WORKFLOWS)) await fetchText(w, "workflow", PER_FILE_CAP.workflow);

    const sources = blobs
      .filter((b) => isSourceCandidate(b.path, b.size) && !manifests.includes(b.path))
      .sort((a, b) => sourceScore(a.path) - sourceScore(b.path))
      .slice(0, maxSourceFiles ?? 5);
    for (const s of sources) await fetchText(s.path, "source", PER_FILE_CAP.source);

    const commits = await gh(`commits of ${full}`, () =>
      octokit.rest.repos.listCommits({ owner, repo, sha: meta.default_branch, per_page: 10 }),
    );
    const recentCommits = isFailure(commits)
      ? []
      : commits.map((c) => ({
          sha: c.sha.slice(0, 7),
          date: c.commit.author?.date ?? c.commit.committer?.date ?? null,
          author: c.author?.login ?? c.commit.author?.name ?? null,
          message: (c.commit.message.split("\n")[0] ?? "").slice(0, 120),
        }));
    if (isFailure(commits) && warnings.length < 5) warnings.push(commits);

    return {
      repo: full,
      contentsReadable: true,
      metadata,
      languages: isFailure(languages) ? null : languages,
      checks: {
        hasDescription: Boolean(metadata.description?.trim()),
        hasTopics: metadata.topics.length > 0,
        hasReadme: Boolean(readmePath),
        readmeBytes: readmePath ? sizeOf.get(readmePath) ?? 0 : 0,
        hasLicense: Boolean(licensePath || metadata.license),
        hasGitignore: Boolean(gitignorePath),
        hasWorkflows: workflows.length > 0,
        stale: (metadata.daysSincePush ?? 0) > 180,
      },
      tree: {
        fileCount: paths.length,
        truncated: tree.truncated,
        topLevel: topLevel.slice(0, 60),
        readmePath: readmePath ?? null,
        licensePath: licensePath ?? null,
        manifests,
        workflows,
      },
      securitySmells: {
        // Paths only. Values were never fetched.
        secretLookingPaths: secretLookingPaths.slice(0, 25),
        redactedValuesInExcerpts: redactions,
      },
      hygiene,
      recentCommits,
      excerpts,
      excerptBytesUsed: (maxBytes ?? 35_000) - Math.max(budget, 0),
      warnings,
    };
  },
});

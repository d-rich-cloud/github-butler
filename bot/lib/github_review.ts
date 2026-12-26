// Shared, read-only helpers for list_repos / review_repo.
// Host code here only gathers evidence (facts, file paths, capped excerpts);
// the review wording stays in bot/instructions.md.

export const CONTENTS_PERMISSION_HINT =
  "The GitHub token cannot read this repository's contents. In GitHub → Settings → Developer settings → " +
  "Fine-grained tokens, edit the butler token: Repository access = All repositories, and add " +
  'Repository permissions → "Contents: Read-only" (Metadata: Read-only stays on). Then restart the butler.';

export const REPO_ACCESS_HINT =
  "Fine-grained tokens only see the repositories they are scoped to. To review everything, set the token's " +
  "Repository access to All repositories.";

export type GhFailure = {
  error: "permission" | "not_found" | "rate_limited" | "empty_repo" | "github_error";
  status?: number;
  message: string;
  hint?: string;
  rateLimitResetAt?: string;
};

type ErrorLike = {
  status?: number;
  message?: string;
  response?: { headers?: Record<string, string | number | undefined> };
};

/** Classify an Octokit error into a structured, token-free failure. */
export function classifyGhError(err: unknown, what: string): GhFailure {
  const e = (err ?? {}) as ErrorLike;
  const status = typeof e.status === "number" ? e.status : undefined;
  const headers = e.response?.headers ?? {};
  const remaining = headers["x-ratelimit-remaining"];
  const reset = headers["x-ratelimit-reset"];
  const msg = String(e.message ?? "unknown error").slice(0, 200);

  if (status === 429 || (status === 403 && String(remaining) === "0") || /rate limit/i.test(msg)) {
    const resetAt = reset ? new Date(Number(reset) * 1000).toISOString() : undefined;
    return {
      error: "rate_limited",
      status,
      message: `GitHub rate limit hit while reading ${what}.`,
      hint: resetAt ? `Try again after ${resetAt}.` : "Wait a few minutes and try again.",
      rateLimitResetAt: resetAt,
    };
  }
  if (status === 409 && /empty/i.test(msg)) {
    return { error: "empty_repo", status, message: `${what} has no commits yet.` };
  }
  if (status === 401) {
    return {
      error: "permission",
      status,
      message: "GitHub rejected the token (invalid or expired).",
      hint: "Create a new fine-grained token and store it with: ~/bin/start-butler.sh --setup, then restart the butler.",
    };
  }
  if (status === 403) {
    return { error: "permission", status, message: `No permission to read ${what}.`, hint: CONTENTS_PERMISSION_HINT };
  }
  if (status === 404) {
    return {
      error: "not_found",
      status,
      message: `${what} was not found or the token cannot see it.`,
      hint: `${REPO_ACCESS_HINT} If the repo is visible but files are missing, also add "Contents: Read-only".`,
    };
  }
  return { error: "github_error", status, message: `GitHub error reading ${what}: ${msg}` };
}

export function isFailure(v: unknown): v is GhFailure {
  return typeof v === "object" && v !== null && "error" in v && typeof (v as GhFailure).message === "string";
}

/** Run a GitHub call; return the data or a classified failure (never throws). */
export async function gh<T>(what: string, fn: () => Promise<{ data: T }>): Promise<T | GhFailure> {
  try {
    return (await fn()).data;
  } catch (err) {
    return classifyGhError(err, what);
  }
}

// ---------------------------------------------------------------------------
// Path classification
// ---------------------------------------------------------------------------

const SECRET_PATH_PATTERNS: RegExp[] = [
  /(^|\/)\.env$/i,
  /(^|\/)\.env\.(?!example$|sample$|template$|dist$|defaults$)[^/]+$/i,
  /\.(pem|key|p12|pfx|jks|keystore|ppk|asc|gpg)$/i,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/i,
  /(^|\/)credentials(\.json)?$/i,
  /(^|\/)(client_secret|service[-_]?account)[^/]*\.json$/i,
  /(^|\/)secrets?\.(json|ya?ml|toml|txt|env)$/i,
  /(^|\/)\.npmrc$/i,
  /(^|\/)\.pypirc$/i,
  /(^|\/)\.netrc$/i,
  /(^|\/)\.htpasswd$/i,
  /(^|\/)\.aws\/credentials$/i,
  /\.tfstate(\.backup)?$/i,
  /\.tfvars$/i,
  /(^|\/)\.git-credentials$/i,
];

export function isSecretLookingPath(path: string): boolean {
  return SECRET_PATH_PATTERNS.some((re) => re.test(path));
}

const MANIFEST_NAMES = new Set([
  "package.json",
  "requirements.txt",
  "pyproject.toml",
  "setup.py",
  "Pipfile",
  "go.mod",
  "Cargo.toml",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "Gemfile",
  "composer.json",
  "Dockerfile",
  "docker-compose.yml",
  "docker-compose.yaml",
  "tsconfig.json",
  "CMakeLists.txt",
  "Makefile",
]);

export function isManifest(path: string): boolean {
  return !path.includes("/") && MANIFEST_NAMES.has(path);
}

const SOURCE_EXT =
  /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|rb|php|cs|c|h|cpp|hpp|swift|sh|ps1|html|css|scss|vue|svelte|tf|ya?ml)$/i;
const SKIP_DIR =
  /(^|\/)(node_modules|vendor|dist|build|out|target|coverage|\.next|\.venv|venv|__pycache__|\.git|third_party|assets\/vendor)\//i;
const SKIP_FILE = /(\.min\.(js|css)$|\.map$|-lock\.(json|ya?ml)$|\.lock$|package-lock\.json$|yarn\.lock$)/i;

export function isSourceCandidate(path: string, size: number | undefined): boolean {
  if (!SOURCE_EXT.test(path) || SKIP_DIR.test(path) || SKIP_FILE.test(path)) return false;
  if (path.startsWith(".github/")) return false;
  if (isSecretLookingPath(path)) return false;
  return size === undefined || (size > 0 && size <= 60_000);
}

/** Prefer shallow, entry-point-like files. Lower score = picked first. */
export function sourceScore(path: string): number {
  const depth = path.split("/").length - 1;
  const base = path.split("/").pop() ?? path;
  const entry = /^(index|main|app|server|cli|bot|agent|handler|lambda_function|__init__)\./i.test(base) ? -3 : 0;
  const test = /(test|spec)/i.test(path) ? 2 : 0;
  const config = /(^|[./-])(config|conf|rc)\.|^\.|\.ya?ml$/i.test(base) ? 4 : 0;
  return depth * 2 + entry + test + config;
}

// ---------------------------------------------------------------------------
// Content redaction — excerpts must never carry secret values to the model.
// ---------------------------------------------------------------------------

const SECRET_VALUE_PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\b(AKIA|ASIA)[A-Z0-9]{16}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\b(eyJ[A-Za-z0-9_-]{10,}\.){2}[A-Za-z0-9_-]{10,}\b/g,
];
const ASSIGNMENT_PATTERN =
  /((?:[REDACTED]|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret)["']?\s*[:=]\s*)(["']?)([^\s"'`,;]{8,})\2/gi;

export function redactSecrets(text: string): { text: string; redactions: number } {
  let redactions = 0;
  let out = text;
  for (const re of SECRET_VALUE_PATTERNS) {
    out = out.replace(re, () => {
      redactions++;
      return "[REDACTED_SECRET]";
    });
  }
  out = out.replace(ASSIGNMENT_PATTERN, (_m, prefix: string, quote: string, value: string) => {
    // Skip obvious placeholders / env lookups.
    if (/^(\$|process\.env|os\.environ|<|\{\{|xxx|changeme|your[_-]|example|placeholder)/i.test(value)) {
      return `${prefix}${quote}${value}${quote}`;
    }
    redactions++;
    return `${prefix}${quote}[REDACTED_SECRET]${quote}`;
  });
  return { text: out, redactions };
}

export function daysSince(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : Math.floor((Date.now() - t) / 86_400_000);
}

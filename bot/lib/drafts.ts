import { supportsKvCas } from "@grok/agent-sdk";
import type { HostKvApi, JsonValue } from "@grok/agent-sdk";

export type DraftStatus = "pending" | "approved" | "rejected";

export type Draft = {
  id: string;
  title: string;
  body: string;
  owner: string;
  repo: string;
  labels: string[];
  status: DraftStatus;
  createdAt: string;
  updatedAt: string;
  issueUrl?: string;
  issueNumber?: number;
};

const INDEX_KEY = "drafts:index";
const DRAFT_PREFIX = "draft:";

export function draftKey(id: string): string {
  return `${DRAFT_PREFIX}${id}`;
}

function asStringArray(value: JsonValue | undefined): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((entry): entry is string => typeof entry === "string");
}

function asDraft(value: JsonValue | undefined): Draft | undefined {
  if (value === undefined || value === null || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, JsonValue>;
  if (
    typeof record.id !== "string" ||
    typeof record.title !== "string" ||
    typeof record.body !== "string" ||
    typeof record.owner !== "string" ||
    typeof record.repo !== "string" ||
    typeof record.status !== "string" ||
    typeof record.createdAt !== "string" ||
    typeof record.updatedAt !== "string"
  ) {
    return undefined;
  }
  return {
    id: record.id,
    title: record.title,
    body: record.body,
    owner: record.owner,
    repo: record.repo,
    labels: asStringArray(record.labels),
    status: record.status as DraftStatus,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    issueUrl: typeof record.issueUrl === "string" ? record.issueUrl : undefined,
    issueNumber: typeof record.issueNumber === "number" ? record.issueNumber : undefined,
  };
}

export async function readDraft(kv: HostKvApi, id: string): Promise<Draft | undefined> {
  return asDraft(await kv.get(draftKey(id)));
}

export async function writeDraft(kv: HostKvApi, draft: Draft): Promise<void> {
  await kv.put(draftKey(draft.id), draft);
  const ids = asStringArray(await kv.get(INDEX_KEY));
  if (!ids.includes(draft.id)) {
    ids.push(draft.id);
    await kv.put(INDEX_KEY, ids);
  }
}

export async function removeDraftFromIndex(kv: HostKvApi, id: string): Promise<void> {
  const ids = asStringArray(await kv.get(INDEX_KEY)).filter((entry) => entry !== id);
  await kv.put(INDEX_KEY, ids);
}

export async function listDraftIds(kv: HostKvApi): Promise<string[]> {
  if (supportsKvCas(kv)) {
    const keys = await kv.listKeys(DRAFT_PREFIX);
    const fromPrefix = keys
      .filter((key) => key.startsWith(DRAFT_PREFIX))
      .map((key) => key.slice(DRAFT_PREFIX.length));
    if (fromPrefix.length > 0) {
      return fromPrefix;
    }
  }
  return asStringArray(await kv.get(INDEX_KEY));
}

export async function listDrafts(
  kv: HostKvApi,
  status?: DraftStatus,
): Promise<Draft[]> {
  const ids = await listDraftIds(kv);
  const drafts: Draft[] = [];
  for (const id of ids) {
    const draft = await readDraft(kv, id);
    if (!draft) {
      continue;
    }
    if (status !== undefined && draft.status !== status) {
      continue;
    }
    drafts.push(draft);
  }
  drafts.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return drafts;
}

export function newDraftId(): string {
  return `d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

import { isDbAvailable, query } from "../../infra/db.js";

type MessageRow = {
  id: number;
  role: string;
  content: unknown;
  raw: string;
  created_at: string;
};

export type SessionTranscriptCompactResult = {
  compacted: boolean;
  kept: number;
  removed: number;
};

function resolveCreatedAtIso(createdAtMs?: number): string {
  const now = createdAtMs ?? Date.now();
  return new Date(now).toISOString();
}

function resolveMessageRole(message: Record<string, unknown>): string {
  const role = message.role;
  if (typeof role === "string" && role.trim()) {
    return role;
  }
  return "assistant";
}

function parseRawRecord(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object") {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function resolveTimestampMs(value: string | undefined, fallbackMs: number): number {
  if (!value) {
    return fallbackMs;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : fallbackMs;
}

function toTranscriptMessageFromRow(row: MessageRow): unknown {
  const parsed = parseRawRecord(row.raw);
  if (parsed?.message && typeof parsed.message === "object") {
    return parsed.message;
  }
  if (parsed?.type === "compaction") {
    const ts =
      typeof parsed.timestamp === "string"
        ? resolveTimestampMs(parsed.timestamp, resolveTimestampMs(row.created_at, Date.now()))
        : resolveTimestampMs(row.created_at, Date.now());
    return {
      role: "system",
      content: [{ type: "text", text: "Compaction" }],
      timestamp: ts,
      __openclaw: {
        kind: "compaction",
        id: typeof parsed.id === "string" ? parsed.id : undefined,
      },
    };
  }

  const fallbackTimestamp = resolveTimestampMs(row.created_at, Date.now());
  const fallbackContent =
    typeof row.content === "string" || Array.isArray(row.content)
      ? row.content
      : [{ type: "text", text: "" }];
  return {
    role: row.role || "assistant",
    content: fallbackContent,
    timestamp: fallbackTimestamp,
  };
}

async function readTranscriptRowsFromDb(params: {
  sessionId: string;
  storePath: string;
  descending?: boolean;
  limit?: number;
}): Promise<MessageRow[]> {
  if (!isDbAvailable()) {
    return [];
  }
  const sortDirection = params.descending ? "DESC" : "ASC";
  const limitClause =
    typeof params.limit === "number" && Number.isFinite(params.limit)
      ? `LIMIT ${Math.max(1, Math.floor(params.limit))}`
      : "";
  const result = await query<MessageRow>(
    `SELECT id, role, content, raw, created_at
     FROM messages
     WHERE session_id = $1 AND store_path = $2
     ORDER BY created_at ${sortDirection}, id ${sortDirection}
     ${limitClause}`,
    [params.sessionId, params.storePath],
  );
  return result.rows;
}

export async function appendSessionTranscriptMessageToDb(params: {
  sessionId: string;
  storePath: string;
  message: Record<string, unknown>;
  createdAtMs?: number;
}): Promise<{ ok: true; rowId: number } | { ok: false; error: string }> {
  if (!isDbAvailable()) {
    return { ok: false, error: "database unavailable" };
  }
  try {
    const role = resolveMessageRole(params.message);
    const content = params.message.content ?? [];
    const raw = JSON.stringify({ message: params.message });
    const createdAt = resolveCreatedAtIso(params.createdAtMs);
    const result = await query<{ id: number }>(
      `INSERT INTO messages (session_id, store_path, role, content, raw, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [params.sessionId, params.storePath, role, JSON.stringify(content), raw, createdAt],
    );
    const rowId = result.rows[0]?.id;
    if (typeof rowId !== "number") {
      return { ok: false, error: "insert did not return row id" };
    }
    return { ok: true, rowId };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function readSessionTranscriptMessagesFromDb(params: {
  sessionId: string;
  storePath: string;
  limit?: number;
}): Promise<unknown[]> {
  try {
    const rows = await readTranscriptRowsFromDb({
      sessionId: params.sessionId,
      storePath: params.storePath,
      limit: params.limit,
    });
    const messages: unknown[] = [];
    for (const row of rows) {
      const message = toTranscriptMessageFromRow(row);
      if (message) {
        messages.push(message);
      }
    }
    return messages;
  } catch {
    return [];
  }
}

export async function hasSessionTranscriptIdempotencyKeyInDb(params: {
  sessionId: string;
  storePath: string;
  idempotencyKey: string;
}): Promise<boolean> {
  if (!isDbAvailable()) {
    return false;
  }
  const key = params.idempotencyKey.trim();
  if (!key) {
    return false;
  }

  try {
    const result = await query<{ found: number }>(
      `SELECT 1 AS found
       FROM messages
       WHERE session_id = $1
         AND store_path = $2
         AND raw <> ''
         AND (raw::jsonb -> 'message' ->> 'idempotencyKey') = $3
       LIMIT 1`,
      [params.sessionId, params.storePath, key],
    );
    return result.rows.length > 0;
  } catch {
    const fallback = await readTranscriptRowsFromDb({
      sessionId: params.sessionId,
      storePath: params.storePath,
      descending: true,
      limit: 2048,
    }).catch(() => []);
    for (const row of fallback) {
      const parsed = parseRawRecord(row.raw);
      const message = parsed?.message;
      if (!message || typeof message !== "object") {
        continue;
      }
      if ((message as { idempotencyKey?: unknown }).idempotencyKey === key) {
        return true;
      }
    }
    return false;
  }
}

export async function deleteSessionTranscriptMessagesFromDb(params: {
  sessionId: string;
  storePath: string;
}): Promise<number> {
  if (!isDbAvailable()) {
    return 0;
  }
  try {
    const result = await query<{ id: number }>(
      `DELETE FROM messages
       WHERE session_id = $1 AND store_path = $2
       RETURNING id`,
      [params.sessionId, params.storePath],
    );
    return result.rows.length;
  } catch {
    return 0;
  }
}

export async function compactSessionTranscriptMessagesInDb(params: {
  sessionId: string;
  storePath: string;
  maxMessages: number;
}): Promise<SessionTranscriptCompactResult> {
  if (!isDbAvailable()) {
    return { compacted: false, kept: 0, removed: 0 };
  }
  const maxMessages = Math.max(1, Math.floor(params.maxMessages));
  try {
    const countRes = await query<{ count: string }>(
      `SELECT count(*)::text AS count
       FROM messages
       WHERE session_id = $1 AND store_path = $2`,
      [params.sessionId, params.storePath],
    );
    const total = Number.parseInt(countRes.rows[0]?.count ?? "0", 10);
    if (!Number.isFinite(total) || total <= maxMessages) {
      return { compacted: false, kept: Math.max(0, total), removed: 0 };
    }

    const removeRes = await query<{ id: number }>(
      `DELETE FROM messages
       WHERE id IN (
         SELECT id
         FROM messages
         WHERE session_id = $1 AND store_path = $2
         ORDER BY created_at DESC, id DESC
         OFFSET $3
       )
       RETURNING id`,
      [params.sessionId, params.storePath, maxMessages],
    );
    const removed = removeRes.rows.length;
    return { compacted: removed > 0, kept: total - removed, removed };
  } catch {
    return { compacted: false, kept: 0, removed: 0 };
  }
}

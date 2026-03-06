import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => ({
  isDbAvailable: vi.fn(() => true),
  query: vi.fn(),
}));

vi.mock("../../infra/db.js", () => ({
  isDbAvailable: dbMock.isDbAvailable,
  query: dbMock.query,
}));

const {
  appendSessionTranscriptMessageToDb,
  compactSessionTranscriptMessagesInDb,
  deleteSessionTranscriptMessagesFromDb,
  hasSessionTranscriptIdempotencyKeyInDb,
  readSessionTranscriptMessagesFromDb,
} = await import("./transcript-db.js");

describe("transcript-db", () => {
  beforeEach(() => {
    dbMock.isDbAvailable.mockReturnValue(true);
    dbMock.query.mockReset();
  });

  it("appends transcript messages into messages table", async () => {
    dbMock.query.mockResolvedValueOnce({ rows: [{ id: 42 }] });

    const result = await appendSessionTranscriptMessageToDb({
      sessionId: "sess-main",
      storePath: "/tmp/agents/main/sessions/sessions.json",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "hello" }],
        stopReason: "stop",
      },
      createdAtMs: 1_700_000_000_000,
    });

    expect(result).toEqual({ ok: true, rowId: 42 });
    expect(dbMock.query).toHaveBeenCalledTimes(1);
    const [sql, params] = dbMock.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("INSERT INTO messages");
    expect(params[0]).toBe("sess-main");
    expect(params[1]).toBe("/tmp/agents/main/sessions/sessions.json");
    expect(params[2]).toBe("assistant");
    expect(typeof params[4]).toBe("string");
  });

  it("reads messages and synthesizes compaction markers", async () => {
    dbMock.query.mockResolvedValueOnce({
      rows: [
        {
          id: 1,
          role: "assistant",
          content: [{ type: "text", text: "hi" }],
          raw: JSON.stringify({ message: { role: "assistant", content: "hi" } }),
          created_at: "2026-03-06T00:00:00.000Z",
        },
        {
          id: 2,
          role: "compaction",
          content: null,
          raw: JSON.stringify({
            type: "compaction",
            id: "cmp-1",
            timestamp: "2026-03-06T01:00:00.000Z",
          }),
          created_at: "2026-03-06T01:00:00.000Z",
        },
      ],
    });

    const messages = await readSessionTranscriptMessagesFromDb({
      sessionId: "sess-main",
      storePath: "/tmp/agents/main/sessions/sessions.json",
    });

    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({ role: "assistant", content: "hi" });
    expect(messages[1]).toMatchObject({
      role: "system",
      __openclaw: { kind: "compaction", id: "cmp-1" },
    });
  });

  it("checks idempotency keys from stored raw message payloads", async () => {
    dbMock.query.mockResolvedValueOnce({ rows: [{ found: 1 }] });

    const exists = await hasSessionTranscriptIdempotencyKeyInDb({
      sessionId: "sess-main",
      storePath: "/tmp/agents/main/sessions/sessions.json",
      idempotencyKey: "run-1:assistant",
    });

    expect(exists).toBe(true);
    expect(dbMock.query).toHaveBeenCalledTimes(1);
    const [sql, params] = dbMock.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("idempotencyKey");
    expect(params[2]).toBe("run-1:assistant");
  });

  it("deletes transcript rows for a session", async () => {
    dbMock.query.mockResolvedValueOnce({ rows: [{ id: 1 }, { id: 2 }, { id: 3 }] });

    const deleted = await deleteSessionTranscriptMessagesFromDb({
      sessionId: "sess-main",
      storePath: "/tmp/agents/main/sessions/sessions.json",
    });

    expect(deleted).toBe(3);
    expect(dbMock.query).toHaveBeenCalledTimes(1);
    const [sql] = dbMock.query.mock.calls[0] as [string];
    expect(sql).toContain("DELETE FROM messages");
  });

  it("compacts transcript rows by removing oldest rows beyond max", async () => {
    dbMock.query
      .mockResolvedValueOnce({ rows: [{ count: "5" }] })
      .mockResolvedValueOnce({ rows: [{ id: 11 }, { id: 12 }] });

    const compacted = await compactSessionTranscriptMessagesInDb({
      sessionId: "sess-main",
      storePath: "/tmp/agents/main/sessions/sessions.json",
      maxMessages: 3,
    });

    expect(compacted).toEqual({ compacted: true, kept: 3, removed: 2 });
    expect(dbMock.query).toHaveBeenCalledTimes(2);
    const [deleteSql] = dbMock.query.mock.calls[1] as [string];
    expect(deleteSql).toContain("OFFSET $3");
  });

  it("returns non-compacted status when count is already below max", async () => {
    dbMock.query.mockResolvedValueOnce({ rows: [{ count: "2" }] });

    const compacted = await compactSessionTranscriptMessagesInDb({
      sessionId: "sess-main",
      storePath: "/tmp/agents/main/sessions/sessions.json",
      maxMessages: 5,
    });

    expect(compacted).toEqual({ compacted: false, kept: 2, removed: 0 });
    expect(dbMock.query).toHaveBeenCalledTimes(1);
  });
});

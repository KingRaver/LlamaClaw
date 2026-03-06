import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => ({
  isDbAvailable: vi.fn(() => true),
}));

const transcriptDbMock = vi.hoisted(() => ({
  readSessionTranscriptMessagesFromDb: vi.fn(),
}));

vi.mock("../infra/db.js", () => ({
  isDbAvailable: dbMock.isDbAvailable,
}));

vi.mock("../config/sessions/transcript-db.js", () => ({
  readSessionTranscriptMessagesFromDb: transcriptDbMock.readSessionTranscriptMessagesFromDb,
}));

const {
  readSessionMessagesRuntime,
  readSessionPreviewItemsFromTranscriptRuntime,
  readSessionTitleFieldsFromTranscriptRuntime,
} = await import("./session-utils.fs.js");

describe("session-utils DB runtime reads", () => {
  beforeEach(() => {
    dbMock.isDbAvailable.mockReturnValue(true);
    transcriptDbMock.readSessionTranscriptMessagesFromDb.mockReset();
  });

  it("loads chat history messages from DB in runtime mode", async () => {
    transcriptDbMock.readSessionTranscriptMessagesFromDb.mockResolvedValueOnce([
      { role: "user", content: "hello" },
      { role: "assistant", content: "world" },
    ]);

    const messages = await readSessionMessagesRuntime(
      "sess-main",
      "/tmp/agents/main/sessions/sessions.json",
      "db:session:sess-main",
    );

    expect(messages).toEqual([
      { role: "user", content: "hello" },
      { role: "assistant", content: "world" },
    ]);
    expect(transcriptDbMock.readSessionTranscriptMessagesFromDb).toHaveBeenCalledWith({
      sessionId: "sess-main",
      storePath: "/tmp/agents/main/sessions/sessions.json",
    });
  });

  it("derives first-user and last-message title fields from DB messages", async () => {
    transcriptDbMock.readSessionTranscriptMessagesFromDb.mockResolvedValueOnce([
      { role: "system", content: "ignored" },
      { role: "user", content: "first question" },
      { role: "assistant", content: [{ type: "text", text: "final answer" }] },
    ]);

    const fields = await readSessionTitleFieldsFromTranscriptRuntime(
      "sess-main",
      "/tmp/agents/main/sessions/sessions.json",
      "db:session:sess-main",
      "main",
    );

    expect(fields).toEqual({
      firstUserMessage: "first question",
      lastMessagePreview: "final answer",
    });
  });

  it("builds session preview items from DB transcript messages", async () => {
    transcriptDbMock.readSessionTranscriptMessagesFromDb.mockResolvedValueOnce([
      { role: "user", content: "user one" },
      {
        role: "assistant",
        content: [{ type: "tool_use", name: "weather" }],
      },
      { role: "assistant", content: "assistant two" },
    ]);

    const items = await readSessionPreviewItemsFromTranscriptRuntime(
      "sess-main",
      "/tmp/agents/main/sessions/sessions.json",
      "db:session:sess-main",
      "main",
      3,
      200,
    );

    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ role: "user", text: "user one" });
    expect(items[1]?.role).toBe("tool");
    expect(items[1]?.text).toContain("weather");
    expect(items[2]).toMatchObject({ role: "assistant", text: "assistant two" });
  });
});

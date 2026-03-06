import { describe, expect, it } from "vitest";
import {
  createDbTranscriptRef,
  isDbTranscriptRef,
  parseDbTranscriptRef,
} from "./transcript-ref.js";

describe("transcript-ref", () => {
  it("creates and parses canonical DB transcript refs", () => {
    const ref = createDbTranscriptRef("sess-main");
    expect(ref).toBe("db:session:sess-main");
    expect(parseDbTranscriptRef(ref)).toEqual({ sessionId: "sess-main" });
    expect(isDbTranscriptRef(ref)).toBe(true);
  });

  it("rejects invalid transcript refs", () => {
    expect(parseDbTranscriptRef("db:sess-main")).toBeNull();
    expect(parseDbTranscriptRef("db:session:../../etc/passwd")).toBeNull();
    expect(isDbTranscriptRef("")).toBe(false);
  });
});

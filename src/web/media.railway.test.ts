import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureEnv } from "../test-utils/env.js";

describe("loadWebMedia railway in-memory paths", () => {
  let envSnapshot: ReturnType<typeof captureEnv>;

  beforeEach(() => {
    envSnapshot = captureEnv(["DATABASE_URL"]);
    process.env.DATABASE_URL = "postgres://railway.example/openclaw";
  });

  afterEach(() => {
    envSnapshot.restore();
    vi.resetModules();
  });

  it("loads media:// paths from in-memory media cache", async () => {
    const store = await import("../media/store.js");
    const { loadWebMedia } = await import("./media.js");
    const saved = await store.saveMediaBuffer(Buffer.from("hello"), "text/plain", "");

    const loaded = await loadWebMedia(saved.path, 1024);
    expect(loaded.buffer.toString("utf8")).toBe("hello");
    expect(loaded.contentType).toBe("text/plain");
  });
});

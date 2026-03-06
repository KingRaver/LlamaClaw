import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureEnv } from "../test-utils/env.js";

describe("media store railway in-memory cache", () => {
  let envSnapshot: ReturnType<typeof captureEnv>;

  beforeEach(() => {
    envSnapshot = captureEnv(["DATABASE_URL", "LLAMACLAW_STATE_DIR"]);
    process.env.DATABASE_URL = "postgres://railway.example/openclaw";
  });

  afterEach(() => {
    envSnapshot.restore();
    vi.resetModules();
  });

  it("stores buffers in memory and returns media:// paths", async () => {
    const store = await import("./store.js");

    const saved = await store.saveMediaBuffer(Buffer.from("hello"), "text/plain", "inbound");

    expect(saved.path.startsWith("media://")).toBe(true);
    expect(await store.ensureMediaDir()).toBe("media://");

    const lookup = store.lookupInMemoryMediaByPath(saved.path);
    expect(lookup.status).toBe("ok");
    if (lookup.status === "ok") {
      expect(lookup.entry.buffer.toString("utf8")).toBe("hello");
      expect(lookup.entry.contentType).toBe("text/plain");
    }
  });

  it("evicts expired entries using cleanOldMedia ttl", async () => {
    const store = await import("./store.js");
    const saved = await store.saveMediaBuffer(Buffer.from("stale"), "text/plain", "");

    await new Promise((resolve) => setTimeout(resolve, 10));
    await store.cleanOldMedia(1);

    expect(store.lookupInMemoryMediaByPath(saved.path).status).toBe("missing");
  });

  it("stores local file sources in memory in Railway mode", async () => {
    const store = await import("./store.js");
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "openclaw-media-railway-"));
    const sourceFile = path.join(tmpDir, "sample.txt");
    await fs.writeFile(sourceFile, "sample");

    try {
      const saved = await store.saveMediaSource(sourceFile);
      expect(saved.path.startsWith("media://")).toBe(true);
      const lookup = store.lookupInMemoryMediaByPath(saved.path);
      expect(lookup.status).toBe("ok");
      if (lookup.status === "ok") {
        expect(lookup.entry.buffer.toString("utf8")).toBe("sample");
      }
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

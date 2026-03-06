import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getLogger,
  getResolvedLoggerSettings,
  resetLogger,
  setLoggerOverride,
} from "../logging.js";
import { captureEnv } from "../test-utils/env.js";

describe("logger railway mode", () => {
  let envSnapshot: ReturnType<typeof captureEnv>;
  let logPath = "";

  beforeEach(() => {
    envSnapshot = captureEnv(["DATABASE_URL"]);
    process.env.DATABASE_URL = "postgres://railway.example/openclaw";
    logPath = path.join(os.tmpdir(), "openclaw-railway-logger-test.log");
    resetLogger();
    setLoggerOverride(null);
  });

  afterEach(() => {
    envSnapshot.restore();
    resetLogger();
    setLoggerOverride(null);
    vi.restoreAllMocks();
    try {
      fs.rmSync(logPath, { force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  it("uses stdout-only transport and ignores file settings", () => {
    const stdoutSpy = vi
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true as unknown as ReturnType<typeof process.stdout.write>);

    setLoggerOverride({ level: "info", file: logPath, maxFileBytes: 1 });
    const logger = getLogger();
    logger.info("railway-stdout-only");

    const settings = getResolvedLoggerSettings();
    expect(settings.transport).toBe("stdout");
    expect(settings.file).toBeUndefined();
    expect(settings.maxFileBytes).toBeUndefined();
    expect(stdoutSpy).toHaveBeenCalled();
    expect(
      stdoutSpy.mock.calls.some(([line]) => String(line).includes("railway-stdout-only")),
    ).toBe(true);
    expect(fs.existsSync(logPath)).toBe(false);
  });
});

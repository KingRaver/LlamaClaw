import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  resolveCredentialsDir,
  resolveDefaultConfigCandidates,
  resolveConfigPathCandidate,
  resolveConfigPath,
  resolveOAuthDir,
  resolveOAuthPath,
  resolveStateDir,
} from "./paths.js";

describe("oauth paths", () => {
  it("prefers LLAMACLAW_OAUTH_DIR over LLAMACLAW_STATE_DIR", () => {
    const env = {
      LLAMACLAW_OAUTH_DIR: "/custom/oauth",
      LLAMACLAW_STATE_DIR: "/custom/state",
    } as NodeJS.ProcessEnv;

    expect(resolveOAuthDir(env, "/custom/state")).toBe(path.resolve("/custom/oauth"));
    expect(resolveOAuthPath(env, "/custom/state")).toBe(
      path.join(path.resolve("/custom/oauth"), "oauth.json"),
    );
  });

  it("derives oauth path from LLAMACLAW_STATE_DIR when unset", () => {
    const env = {
      LLAMACLAW_STATE_DIR: "/custom/state",
    } as NodeJS.ProcessEnv;

    expect(resolveOAuthDir(env, "/custom/state")).toBe(path.join("/custom/state", "credentials"));
    expect(resolveOAuthPath(env, "/custom/state")).toBe(
      path.join("/custom/state", "credentials", "oauth.json"),
    );
  });
});

describe("Railway path guardrails", () => {
  it("uses only LLAMACLAW_STATE_DIR override in Railway mode", () => {
    const env = {
      DATABASE_URL: "postgres://example/db",
      LLAMACLAW_STATE_DIR: "/railway/state",
      OPENCLAW_STATE_DIR: "/legacy/state",
      CLAWDBOT_STATE_DIR: "/legacy/clawdbot",
      LLAMACLAW_HOME: "/ignored/home",
    } as NodeJS.ProcessEnv;

    expect(resolveStateDir(env, () => "/home/test")).toBe(path.resolve("/railway/state"));
  });

  it("falls back to /data/llamaclaw in Railway mode when LLAMACLAW_STATE_DIR is unset", () => {
    const env = {
      DATABASE_URL: "postgres://example/db",
      OPENCLAW_STATE_DIR: "/legacy/state",
      CLAWDBOT_STATE_DIR: "/legacy/clawdbot",
    } as NodeJS.ProcessEnv;

    expect(resolveStateDir(env, () => "/home/test")).toBe("/data/llamaclaw");
  });

  it("ignores LLAMACLAW_CONFIG_PATH and LLAMACLAW_HOME for Railway config candidates", () => {
    const env = {
      DATABASE_URL: "postgres://example/db",
      LLAMACLAW_STATE_DIR: "/railway/state",
      LLAMACLAW_CONFIG_PATH: "/tmp/custom.json",
      LLAMACLAW_HOME: "/ignored/home",
    } as NodeJS.ProcessEnv;

    expect(resolveConfigPathCandidate(env, () => "/home/test")).toBe(
      path.join(path.resolve("/railway/state"), "llamaclaw.json"),
    );
  });

  it("throws when resolving config path in Railway mode", () => {
    const env = {
      DATABASE_URL: "postgres://example/db",
      LLAMACLAW_CONFIG_PATH: "/tmp/custom.json",
      LLAMACLAW_HOME: "/ignored/home",
    } as NodeJS.ProcessEnv;

    expect(() => resolveConfigPath(env)).toThrow(/Railway mode/i);
  });

  it("throws when resolving oauth dir in Railway mode and keeps credentials under state dir", () => {
    const env = {
      DATABASE_URL: "postgres://example/db",
      LLAMACLAW_STATE_DIR: "/railway/state",
      LLAMACLAW_OAUTH_DIR: "/tmp/oauth-override",
    } as NodeJS.ProcessEnv;
    const stateDir = resolveStateDir(env, () => "/home/test");

    expect(() => resolveOAuthDir(env, stateDir)).toThrow(/Railway mode/i);
    expect(resolveCredentialsDir(env, stateDir)).toBe(path.join(stateDir, "credentials"));
  });
});

describe("state + config path candidates", () => {
  async function withTempRoot(prefix: string, run: (root: string) => Promise<void>): Promise<void> {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
    try {
      await run(root);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  }

  function expectOpenClawHomeDefaults(env: NodeJS.ProcessEnv): void {
    const configuredHome = env.LLAMACLAW_HOME;
    if (!configuredHome) {
      throw new Error("LLAMACLAW_HOME must be set for this assertion helper");
    }
    const resolvedHome = path.resolve(configuredHome);
    expect(resolveStateDir(env)).toBe(path.join(resolvedHome, ".llamaclaw"));

    const candidates = resolveDefaultConfigCandidates(env);
    expect(candidates[0]).toBe(path.join(resolvedHome, ".llamaclaw", "llamaclaw.json"));
  }

  it("uses LLAMACLAW_STATE_DIR when set", () => {
    const env = {
      LLAMACLAW_STATE_DIR: "/new/state",
    } as NodeJS.ProcessEnv;

    expect(resolveStateDir(env, () => "/home/test")).toBe(path.resolve("/new/state"));
  });

  it("uses LLAMACLAW_HOME for default state/config locations", () => {
    const env = {
      LLAMACLAW_HOME: "/srv/llamaclaw-home",
    } as NodeJS.ProcessEnv;
    expectOpenClawHomeDefaults(env);
  });

  it("prefers LLAMACLAW_HOME over HOME for default state/config locations", () => {
    const env = {
      LLAMACLAW_HOME: "/srv/llamaclaw-home",
      HOME: "/home/other",
    } as NodeJS.ProcessEnv;
    expectOpenClawHomeDefaults(env);
  });

  it("orders default config candidates in a stable order", () => {
    const home = "/home/test";
    const resolvedHome = path.resolve(home);
    const candidates = resolveDefaultConfigCandidates({} as NodeJS.ProcessEnv, () => home);
    // 5 state dirs × 5 config filenames = 25 candidates
    // State dirs: .llamaclaw (new), .openclaw, .clawdbot, .moldbot, .moltbot (legacy)
    // Config files: llamaclaw.json (new), openclaw.json, clawdbot.json, moldbot.json, moltbot.json (legacy)
    const expected = [
      path.join(resolvedHome, ".llamaclaw", "llamaclaw.json"),
      path.join(resolvedHome, ".llamaclaw", "openclaw.json"),
      path.join(resolvedHome, ".llamaclaw", "clawdbot.json"),
      path.join(resolvedHome, ".llamaclaw", "moldbot.json"),
      path.join(resolvedHome, ".llamaclaw", "moltbot.json"),
      path.join(resolvedHome, ".openclaw", "llamaclaw.json"),
      path.join(resolvedHome, ".openclaw", "openclaw.json"),
      path.join(resolvedHome, ".openclaw", "clawdbot.json"),
      path.join(resolvedHome, ".openclaw", "moldbot.json"),
      path.join(resolvedHome, ".openclaw", "moltbot.json"),
      path.join(resolvedHome, ".clawdbot", "llamaclaw.json"),
      path.join(resolvedHome, ".clawdbot", "openclaw.json"),
      path.join(resolvedHome, ".clawdbot", "clawdbot.json"),
      path.join(resolvedHome, ".clawdbot", "moldbot.json"),
      path.join(resolvedHome, ".clawdbot", "moltbot.json"),
      path.join(resolvedHome, ".moldbot", "llamaclaw.json"),
      path.join(resolvedHome, ".moldbot", "openclaw.json"),
      path.join(resolvedHome, ".moldbot", "clawdbot.json"),
      path.join(resolvedHome, ".moldbot", "moldbot.json"),
      path.join(resolvedHome, ".moldbot", "moltbot.json"),
      path.join(resolvedHome, ".moltbot", "llamaclaw.json"),
      path.join(resolvedHome, ".moltbot", "openclaw.json"),
      path.join(resolvedHome, ".moltbot", "clawdbot.json"),
      path.join(resolvedHome, ".moltbot", "moldbot.json"),
      path.join(resolvedHome, ".moltbot", "moltbot.json"),
    ];
    expect(candidates).toEqual(expected);
  });

  it("prefers ~/.llamaclaw when it exists", async () => {
    await withTempRoot("llamaclaw-state-", async (root) => {
      const newDir = path.join(root, ".llamaclaw");
      await fs.mkdir(newDir, { recursive: true });
      const resolved = resolveStateDir({} as NodeJS.ProcessEnv, () => root);
      expect(resolved).toBe(newDir);
    });
  });

  it("falls back to ~/.openclaw when ~/.llamaclaw is missing and .openclaw exists", async () => {
    await withTempRoot("llamaclaw-state-legacy-openclaw-", async (root) => {
      const legacyDir = path.join(root, ".openclaw");
      await fs.mkdir(legacyDir, { recursive: true });
      const resolved = resolveStateDir({} as NodeJS.ProcessEnv, () => root);
      expect(resolved).toBe(legacyDir);
    });
  });

  it("falls back to existing legacy state dir when ~/.llamaclaw is missing", async () => {
    await withTempRoot("llamaclaw-state-legacy-", async (root) => {
      const legacyDir = path.join(root, ".clawdbot");
      await fs.mkdir(legacyDir, { recursive: true });
      const resolved = resolveStateDir({} as NodeJS.ProcessEnv, () => root);
      expect(resolved).toBe(legacyDir);
    });
  });

  it("CONFIG_PATH prefers existing config when present", async () => {
    await withTempRoot("llamaclaw-config-", async (root) => {
      const legacyDir = path.join(root, ".openclaw");
      await fs.mkdir(legacyDir, { recursive: true });
      const legacyPath = path.join(legacyDir, "openclaw.json");
      await fs.writeFile(legacyPath, "{}", "utf-8");

      const resolved = resolveConfigPathCandidate({} as NodeJS.ProcessEnv, () => root);
      expect(resolved).toBe(legacyPath);
    });
  });

  it("respects state dir overrides when config is missing", async () => {
    await withTempRoot("llamaclaw-config-override-", async (root) => {
      const legacyDir = path.join(root, ".openclaw");
      await fs.mkdir(legacyDir, { recursive: true });
      const legacyConfig = path.join(legacyDir, "openclaw.json");
      await fs.writeFile(legacyConfig, "{}", "utf-8");

      const overrideDir = path.join(root, "override");
      const env = { LLAMACLAW_STATE_DIR: overrideDir } as NodeJS.ProcessEnv;
      const resolved = resolveConfigPath(env, overrideDir, () => root);
      expect(resolved).toBe(path.join(overrideDir, "llamaclaw.json"));
    });
  });
});

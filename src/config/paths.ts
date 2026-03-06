import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expandHomePrefix, resolveRequiredHomeDir } from "../infra/home-dir.js";
import type { OpenClawConfig } from "./types.js";

/**
 * Nix mode detection: When LLAMACLAW_NIX_MODE=1 (or legacy OPENCLAW_NIX_MODE=1), the gateway is
 * running under Nix. In this mode:
 * - No auto-install flows should be attempted
 * - Missing dependencies should produce actionable Nix-specific error messages
 * - Config is managed externally (read-only from Nix perspective)
 */
export function resolveIsNixMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.LLAMACLAW_NIX_MODE === "1" || env.OPENCLAW_NIX_MODE === "1";
}

export const isNixMode = resolveIsNixMode();

// Support historical (and occasionally misspelled) legacy state dirs.
const LEGACY_STATE_DIRNAMES = [".openclaw", ".clawdbot", ".moldbot", ".moltbot"] as const;
const NEW_STATE_DIRNAME = ".llamaclaw";
const CONFIG_FILENAME = "llamaclaw.json";
const LEGACY_CONFIG_FILENAMES = [
  "openclaw.json",
  "clawdbot.json",
  "moldbot.json",
  "moltbot.json",
] as const;

function resolveDefaultHomeDir(): string {
  return resolveRequiredHomeDir(process.env, os.homedir);
}

/** Build a homedir thunk that respects LLAMACLAW_HOME (or legacy OPENCLAW_HOME) for the given env. */
function envHomedir(env: NodeJS.ProcessEnv): () => string {
  return () => resolveRequiredHomeDir(env, os.homedir);
}

function legacyStateDirs(homedir: () => string = resolveDefaultHomeDir): string[] {
  return LEGACY_STATE_DIRNAMES.map((dir) => path.join(homedir(), dir));
}

function newStateDir(homedir: () => string = resolveDefaultHomeDir): string {
  return path.join(homedir(), NEW_STATE_DIRNAME);
}

export function resolveLegacyStateDir(homedir: () => string = resolveDefaultHomeDir): string {
  return legacyStateDirs(homedir)[0] ?? newStateDir(homedir);
}

export function resolveLegacyStateDirs(homedir: () => string = resolveDefaultHomeDir): string[] {
  return legacyStateDirs(homedir);
}

export function resolveNewStateDir(homedir: () => string = resolveDefaultHomeDir): string {
  return newStateDir(homedir);
}

/**
 * Returns true when running in Railway (cloud) mode.
 * Detected by the presence of DATABASE_URL — required for all cloud deployments.
 * In Railway mode, filesystem-based config/OAuth paths are not used;
 * config is loaded from env vars + PostgreSQL, and state is on a mounted Volume.
 */
export function isRailwayMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.DATABASE_URL?.trim());
}

/**
 * State directory for mutable data (sessions, logs, caches).
 * Can be overridden via LLAMACLAW_STATE_DIR (or legacy OPENCLAW_STATE_DIR).
 * Default: ~/.llamaclaw
 *
 * In Railway mode: returns LLAMACLAW_STATE_DIR (required — should point to a Railway Volume)
 * or falls back to "/data/llamaclaw". No home dir scan is performed.
 */
export function resolveStateDir(
  env: NodeJS.ProcessEnv = process.env,
  homedir: () => string = envHomedir(env),
): string {
  // Railway mode is cloud-only. Only LLAMACLAW_STATE_DIR is honored there.
  if (isRailwayMode(env)) {
    const railwayOverride = env.LLAMACLAW_STATE_DIR?.trim();
    return railwayOverride ? path.resolve(railwayOverride) : "/data/llamaclaw";
  }

  const effectiveHomedir = () => resolveRequiredHomeDir(env, homedir);
  const override =
    env.LLAMACLAW_STATE_DIR?.trim() ||
    env.OPENCLAW_STATE_DIR?.trim() ||
    env.CLAWDBOT_STATE_DIR?.trim();

  if (override) {
    return resolveUserPath(override, env, effectiveHomedir);
  }
  const newDir = newStateDir(effectiveHomedir);
  const legacyDirs = legacyStateDirs(effectiveHomedir);
  const hasNew = fs.existsSync(newDir);
  if (hasNew) {
    return newDir;
  }
  const existingLegacy = legacyDirs.find((dir) => {
    try {
      return fs.existsSync(dir);
    } catch {
      return false;
    }
  });
  if (existingLegacy) {
    return existingLegacy;
  }
  return newDir;
}

function resolveUserPath(
  input: string,
  env: NodeJS.ProcessEnv = process.env,
  homedir: () => string = envHomedir(env),
): string {
  const trimmed = input.trim();
  if (!trimmed) {
    return trimmed;
  }
  if (trimmed.startsWith("~")) {
    const expanded = expandHomePrefix(trimmed, {
      home: resolveRequiredHomeDir(env, homedir),
      env,
      homedir,
    });
    return path.resolve(expanded);
  }
  return path.resolve(trimmed);
}

export const STATE_DIR = resolveStateDir();

/**
 * Config file path (JSON5).
 * Can be overridden via LLAMACLAW_CONFIG_PATH (or legacy OPENCLAW_CONFIG_PATH).
 * Default: ~/.llamaclaw/llamaclaw.json (or $LLAMACLAW_STATE_DIR/llamaclaw.json)
 */
export function resolveCanonicalConfigPath(
  env: NodeJS.ProcessEnv = process.env,
  stateDir: string = resolveStateDir(env, envHomedir(env)),
): string {
  if (isRailwayMode(env)) {
    return path.join(stateDir, CONFIG_FILENAME);
  }

  const override =
    env.LLAMACLAW_CONFIG_PATH?.trim() ||
    env.OPENCLAW_CONFIG_PATH?.trim() ||
    env.CLAWDBOT_CONFIG_PATH?.trim();
  if (override) {
    return resolveUserPath(override, env, envHomedir(env));
  }
  return path.join(stateDir, CONFIG_FILENAME);
}

/**
 * Resolve the active config path by preferring existing config candidates
 * before falling back to the canonical path.
 *
 * In Railway mode, skip the filesystem scan — config is loaded from DB/env vars.
 */
export function resolveConfigPathCandidate(
  env: NodeJS.ProcessEnv = process.env,
  homedir: () => string = envHomedir(env),
): string {
  if (isRailwayMode(env)) {
    return resolveCanonicalConfigPath(env, resolveStateDir(env, homedir));
  }
  const candidates = resolveDefaultConfigCandidates(env, homedir);
  const existing = candidates.find((candidate) => {
    try {
      return fs.existsSync(candidate);
    } catch {
      return false;
    }
  });
  if (existing) {
    return existing;
  }
  return resolveCanonicalConfigPath(env, resolveStateDir(env, homedir));
}

/**
 * Active config path (prefers existing config files).
 */
export function resolveConfigPath(
  env: NodeJS.ProcessEnv = process.env,
  stateDir: string = resolveStateDir(env, envHomedir(env)),
  homedir: () => string = envHomedir(env),
): string {
  if (isRailwayMode(env)) {
    throw new Error(
      "resolveConfigPath() is unavailable in Railway mode. Config is loaded from runtime snapshot/DB.",
    );
  }

  const override = env.LLAMACLAW_CONFIG_PATH?.trim() || env.OPENCLAW_CONFIG_PATH?.trim();
  if (override) {
    return resolveUserPath(override, env, homedir);
  }
  const stateOverride = env.LLAMACLAW_STATE_DIR?.trim() || env.OPENCLAW_STATE_DIR?.trim();
  const candidates = [
    path.join(stateDir, CONFIG_FILENAME),
    ...LEGACY_CONFIG_FILENAMES.map((name) => path.join(stateDir, name)),
  ];
  const existing = candidates.find((candidate) => {
    try {
      return fs.existsSync(candidate);
    } catch {
      return false;
    }
  });
  if (existing) {
    return existing;
  }
  if (stateOverride) {
    return path.join(stateDir, CONFIG_FILENAME);
  }
  const defaultStateDir = resolveStateDir(env, homedir);
  if (path.resolve(stateDir) === path.resolve(defaultStateDir)) {
    return resolveConfigPathCandidate(env, homedir);
  }
  return path.join(stateDir, CONFIG_FILENAME);
}

export const CONFIG_PATH = resolveConfigPathCandidate();

/**
 * Resolve default config path candidates across default locations.
 * Order: explicit config path → state-dir-derived paths → new default.
 */
export function resolveDefaultConfigCandidates(
  env: NodeJS.ProcessEnv = process.env,
  homedir: () => string = envHomedir(env),
): string[] {
  if (isRailwayMode(env)) {
    return [path.join(resolveStateDir(env, homedir), CONFIG_FILENAME)];
  }

  const effectiveHomedir = () => resolveRequiredHomeDir(env, homedir);
  const explicit =
    env.LLAMACLAW_CONFIG_PATH?.trim() ||
    env.OPENCLAW_CONFIG_PATH?.trim() ||
    env.CLAWDBOT_CONFIG_PATH?.trim();
  if (explicit) {
    return [resolveUserPath(explicit, env, effectiveHomedir)];
  }

  const candidates: string[] = [];
  const openclawStateDir =
    env.LLAMACLAW_STATE_DIR?.trim() ||
    env.OPENCLAW_STATE_DIR?.trim() ||
    env.CLAWDBOT_STATE_DIR?.trim();
  if (openclawStateDir) {
    const resolved = resolveUserPath(openclawStateDir, env, effectiveHomedir);
    candidates.push(path.join(resolved, CONFIG_FILENAME));
    candidates.push(...LEGACY_CONFIG_FILENAMES.map((name) => path.join(resolved, name)));
  }

  const defaultDirs = [newStateDir(effectiveHomedir), ...legacyStateDirs(effectiveHomedir)];
  for (const dir of defaultDirs) {
    candidates.push(path.join(dir, CONFIG_FILENAME));
    candidates.push(...LEGACY_CONFIG_FILENAMES.map((name) => path.join(dir, name)));
  }
  return candidates;
}

export const DEFAULT_GATEWAY_PORT = 18789;

/**
 * Gateway lock directory (ephemeral).
 * Default: os.tmpdir()/llamaclaw-<uid> (uid suffix when available).
 */
export function resolveGatewayLockDir(tmpdir: () => string = os.tmpdir): string {
  const base = tmpdir();
  const uid = typeof process.getuid === "function" ? process.getuid() : undefined;
  const suffix = uid != null ? `llamaclaw-${uid}` : "llamaclaw";
  return path.join(base, suffix);
}

const OAUTH_FILENAME = "oauth.json";

/**
 * Filesystem credentials directory for channels/session auth artifacts.
 *
 * In Railway mode this intentionally ignores LLAMACLAW_OAUTH_DIR and derives from
 * LLAMACLAW_STATE_DIR so WhatsApp auth/session artifacts stay on the mounted volume.
 */
export function resolveCredentialsDir(
  env: NodeJS.ProcessEnv = process.env,
  stateDir: string = resolveStateDir(env, envHomedir(env)),
): string {
  if (isRailwayMode(env)) {
    return path.join(stateDir, "credentials");
  }
  const override = env.LLAMACLAW_OAUTH_DIR?.trim() || env.OPENCLAW_OAUTH_DIR?.trim();
  if (override) {
    return resolveUserPath(override, env, envHomedir(env));
  }
  return path.join(stateDir, "credentials");
}

/**
 * OAuth credentials storage directory.
 *
 * Precedence:
 * - `LLAMACLAW_OAUTH_DIR` (explicit override; legacy: `OPENCLAW_OAUTH_DIR`)
 * - `$*_STATE_DIR/credentials` (canonical server/default)
 */
export function resolveOAuthDir(
  env: NodeJS.ProcessEnv = process.env,
  stateDir: string = resolveStateDir(env, envHomedir(env)),
): string {
  if (isRailwayMode(env)) {
    throw new Error(
      "resolveOAuthDir() is unavailable in Railway mode. OAuth/auth profiles are stored in PostgreSQL.",
    );
  }
  return resolveCredentialsDir(env, stateDir);
}

export function resolveOAuthPath(
  env: NodeJS.ProcessEnv = process.env,
  stateDir: string = resolveStateDir(env, envHomedir(env)),
): string {
  return path.join(resolveOAuthDir(env, stateDir), OAUTH_FILENAME);
}

export function resolveGatewayPort(
  cfg?: OpenClawConfig,
  env: NodeJS.ProcessEnv = process.env,
): number {
  const envRaw =
    env.LLAMACLAW_GATEWAY_PORT?.trim() ||
    env.OPENCLAW_GATEWAY_PORT?.trim() ||
    env.CLAWDBOT_GATEWAY_PORT?.trim();
  if (envRaw) {
    const parsed = Number.parseInt(envRaw, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  const configPort = cfg?.gateway?.port;
  if (typeof configPort === "number" && Number.isFinite(configPort)) {
    if (configPort > 0) {
      return configPort;
    }
  }
  return DEFAULT_GATEWAY_PORT;
}

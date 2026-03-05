import fs from "node:fs";
import json5 from "json5";
import { isRailwayMode, resolveConfigPath } from "../config/paths.js";
import type { OpenClawConfig } from "../config/types.js";

type LoggingConfig = OpenClawConfig["logging"];

export function readLoggingConfig(): LoggingConfig | undefined {
  // In Railway mode there is no config file; logging config comes from env vars only.
  if (isRailwayMode()) {
    return undefined;
  }
  try {
    const configPath = resolveConfigPath();
    if (!fs.existsSync(configPath)) {
      return undefined;
    }
    const raw = fs.readFileSync(configPath, "utf-8");
    const parsed = json5.parse(raw);
    const logging = parsed?.logging;
    if (!logging || typeof logging !== "object" || Array.isArray(logging)) {
      return undefined;
    }
    return logging as LoggingConfig;
  } catch {
    return undefined;
  }
}

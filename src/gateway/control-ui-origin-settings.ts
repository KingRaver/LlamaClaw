import type { OpenClawConfig } from "../config/config.js";

function canonicalizeOrigin(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed === "*") {
    return "*";
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.origin && parsed.origin !== "null") {
      return parsed.origin.toLowerCase();
    }
  } catch {
    // Keep the original string when it's not a valid URL origin.
  }
  return trimmed.toLowerCase();
}

function normalizeOrigins(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const canonical = canonicalizeOrigin(value);
    if (!canonical) {
      continue;
    }
    const key = canonical.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(canonical);
  }
  return out;
}

export function readControlUiOriginsFromEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const values = [env.LLAMACLAW_CONTROL_UI_ORIGINS, env.OPENCLAW_CONTROL_UI_ORIGINS].filter(
    (value): value is string => typeof value === "string" && value.trim().length > 0,
  );
  if (values.length === 0) {
    return [];
  }
  return normalizeOrigins(values.flatMap((value) => value.split(",")));
}

export function resolveControlUiAllowedOrigins(params: {
  config?: OpenClawConfig;
  env?: NodeJS.ProcessEnv;
}): string[] {
  const configOrigins = (params.config?.gateway?.controlUi?.allowedOrigins ?? []).filter(
    (value): value is string => typeof value === "string",
  );
  const envOrigins = readControlUiOriginsFromEnv(params.env);
  return normalizeOrigins([...configOrigins, ...envOrigins]);
}

export function resolveControlUiHostHeaderOriginFallback(params: {
  config?: OpenClawConfig;
  env?: NodeJS.ProcessEnv;
}): boolean {
  return (
    params.config?.gateway?.controlUi?.dangerouslyAllowHostHeaderOriginFallback === true ||
    params.env?.OPENCLAW_DANGEROUSLY_ALLOW_HOST_HEADER_ORIGIN === "1" ||
    params.env?.LLAMACLAW_DANGEROUSLY_ALLOW_HOST_HEADER_ORIGIN === "1"
  );
}

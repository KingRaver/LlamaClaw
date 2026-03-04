import { describe, expect, it } from "vitest";
import type { OpenClawConfig } from "../config/config.js";
import {
  readControlUiOriginsFromEnv,
  resolveControlUiAllowedOrigins,
  resolveControlUiHostHeaderOriginFallback,
} from "./control-ui-origin-settings.js";

describe("control-ui-origin-settings", () => {
  it("reads comma-separated LLAMACLAW_CONTROL_UI_ORIGINS values", () => {
    const env = {
      LLAMACLAW_CONTROL_UI_ORIGINS:
        " https://control-ui.example.com,https://control.example.com ,,https://CONTROL.example.com ",
    } as NodeJS.ProcessEnv;
    expect(readControlUiOriginsFromEnv(env)).toEqual([
      "https://control-ui.example.com",
      "https://control.example.com",
    ]);
  });

  it("also reads OPENCLAW_CONTROL_UI_ORIGINS values", () => {
    const env = {
      OPENCLAW_CONTROL_UI_ORIGINS: " https://railway.up.railway.app,https://control.example.com ",
    } as NodeJS.ProcessEnv;
    expect(readControlUiOriginsFromEnv(env)).toEqual([
      "https://railway.up.railway.app",
      "https://control.example.com",
    ]);
  });

  it("merges config + env origins with case-insensitive dedupe", () => {
    const config = {
      gateway: {
        controlUi: {
          allowedOrigins: ["https://control.example.com", "https://control-ui.example.com"],
        },
      },
    } as OpenClawConfig;
    const env = {
      LLAMACLAW_CONTROL_UI_ORIGINS: "https://CONTROL-UI.EXAMPLE.COM,https://preview.example.com",
    } as NodeJS.ProcessEnv;
    expect(resolveControlUiAllowedOrigins({ config, env })).toEqual([
      "https://control.example.com",
      "https://control-ui.example.com",
      "https://preview.example.com",
    ]);
  });

  it("canonicalizes trailing slash and path segments to origin", () => {
    const env = {
      LLAMACLAW_CONTROL_UI_ORIGINS:
        "https://llamaclaw.vercel.app/,https://llamaclaw.vercel.app/setup,HTTPS://LLAMACLAW.VERCEL.APP",
    } as NodeJS.ProcessEnv;
    expect(readControlUiOriginsFromEnv(env)).toEqual(["https://llamaclaw.vercel.app"]);
  });

  it("canonicalizes config origins before merging", () => {
    const config = {
      gateway: {
        controlUi: {
          allowedOrigins: ["https://control.example.com/"],
        },
      },
    } as OpenClawConfig;
    const env = {
      LLAMACLAW_CONTROL_UI_ORIGINS: "https://control.example.com/path,https://preview.example.com",
    } as NodeJS.ProcessEnv;
    expect(resolveControlUiAllowedOrigins({ config, env })).toEqual([
      "https://control.example.com",
      "https://preview.example.com",
    ]);
  });

  it("enables host-header origin fallback from env", () => {
    const env = {
      LLAMACLAW_DANGEROUSLY_ALLOW_HOST_HEADER_ORIGIN: "1",
    } as NodeJS.ProcessEnv;
    expect(resolveControlUiHostHeaderOriginFallback({ env })).toBe(true);
  });

  it("accepts OPENCLAW host-header fallback env alias", () => {
    const env = {
      OPENCLAW_DANGEROUSLY_ALLOW_HOST_HEADER_ORIGIN: "1",
    } as NodeJS.ProcessEnv;
    expect(resolveControlUiHostHeaderOriginFallback({ env })).toBe(true);
  });
});

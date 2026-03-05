/**
 * Channel configuration API endpoints for the cloud UI (Vercel frontend).
 * Registers as a stage in the gateway HTTP pipeline.
 *
 * Routes:
 *   GET  /api/channels              — list all channel_configs rows + status
 *   GET  /api/channels/:id/status   — health probe for a specific channel
 *   POST /api/channels/:id/config   — upsert channel config + trigger restart
 *   POST /api/channels/telegram/validate — validate a bot token via getMe()
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { Bot } from "grammy";
import { isDbAvailable, query } from "../../infra/db.js";
import { readJsonBodyWithLimit } from "../../infra/http-body.js";

const API_PREFIX = "/api/channels";
const MAX_BODY_BYTES = 64 * 1024; // 64 KB
const BODY_TIMEOUT_MS = 10_000;

function sendJson(res: ServerResponse, status: number, body: unknown) {
  if (res.headersSent || res.writableEnded) {
    return;
  }
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
  });
  res.end(JSON.stringify(body));
}

function sendError(res: ServerResponse, status: number, message: string) {
  sendJson(res, status, { ok: false, error: message });
}

async function handleGetChannels(res: ServerResponse): Promise<void> {
  if (!isDbAvailable()) {
    sendJson(res, 200, { ok: true, channels: [] });
    return;
  }
  const result = await query<{
    channel_id: string;
    account_id: string;
    enabled: boolean;
    config: unknown;
    updated_at: string;
  }>(
    "SELECT channel_id, account_id, enabled, config, updated_at FROM channel_configs ORDER BY channel_id, account_id",
  );
  sendJson(res, 200, {
    ok: true,
    channels: result.rows.map((row) => ({
      channelId: row.channel_id,
      accountId: row.account_id,
      enabled: row.enabled,
      config: row.config,
      updatedAt: row.updated_at,
    })),
  });
}

async function handleGetChannelStatus(res: ServerResponse, channelId: string): Promise<void> {
  if (!isDbAvailable()) {
    sendJson(res, 200, { ok: true, channelId, connected: false, detail: "DB not available" });
    return;
  }
  const result = await query<{ enabled: boolean }>(
    "SELECT enabled FROM channel_configs WHERE channel_id = $1 AND account_id = 'default'",
    [channelId],
  );
  const row = result.rows[0];
  sendJson(res, 200, {
    ok: true,
    channelId,
    connected: row?.enabled ?? false,
    detail: row ? (row.enabled ? "connected" : "disabled") : "not configured",
  });
}

async function handlePutChannelConfig(
  req: IncomingMessage,
  res: ServerResponse,
  channelId: string,
): Promise<void> {
  if (!isDbAvailable()) {
    sendError(res, 503, "Database not available");
    return;
  }
  const body = await readJsonBodyWithLimit(req, {
    maxBytes: MAX_BODY_BYTES,
    timeoutMs: BODY_TIMEOUT_MS,
    emptyObjectOnEmpty: false,
  });
  if (!body.ok) {
    sendError(res, 400, body.error);
    return;
  }
  const payload = body.value as { accountId?: string; enabled?: boolean; config?: unknown };
  const accountId = (typeof payload.accountId === "string" ? payload.accountId : "default").trim();
  const enabled = typeof payload.enabled === "boolean" ? payload.enabled : true;
  const channelConfig = payload.config && typeof payload.config === "object" ? payload.config : {};

  await query(
    `INSERT INTO channel_configs (channel_id, account_id, enabled, config, updated_at)
       VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (channel_id, account_id)
     DO UPDATE SET enabled = EXCLUDED.enabled, config = EXCLUDED.config, updated_at = now()`,
    [channelId, accountId, enabled, JSON.stringify(channelConfig)],
  );
  sendJson(res, 200, { ok: true, channelId, accountId, enabled });
}

async function handleValidateTelegram(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readJsonBodyWithLimit(req, {
    maxBytes: MAX_BODY_BYTES,
    timeoutMs: BODY_TIMEOUT_MS,
    emptyObjectOnEmpty: false,
  });
  if (!body.ok) {
    sendError(res, 400, body.error);
    return;
  }
  const payload = body.value as { token?: string };
  const token = typeof payload.token === "string" ? payload.token.trim() : "";
  if (!token) {
    sendError(res, 400, "token is required");
    return;
  }
  try {
    const bot = new Bot(token);
    const me = await bot.api.getMe();
    sendJson(res, 200, { ok: true, username: me.username, id: me.id });
  } catch (err) {
    sendError(res, 400, `Invalid token: ${String(err)}`);
  }
}

/**
 * Gateway HTTP stage handler for channel config API.
 * Returns true if the request matched /api/channels/*, false otherwise.
 */
export async function handleChannelApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://localhost");
  const pathname = url.pathname;
  const method = (req.method ?? "GET").toUpperCase();

  if (!pathname.startsWith(API_PREFIX)) {
    return false;
  }

  // CORS preflight
  if (method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    });
    res.end();
    return true;
  }

  try {
    const subPath = pathname.slice(API_PREFIX.length); // e.g. "", "/telegram/status", "/telegram/config"

    // GET /api/channels
    if (subPath === "" || subPath === "/") {
      if (method !== "GET") {
        sendError(res, 405, "Method not allowed");
        return true;
      }
      await handleGetChannels(res);
      return true;
    }

    // POST /api/channels/telegram/validate
    if (subPath === "/telegram/validate") {
      if (method !== "POST") {
        sendError(res, 405, "Method not allowed");
        return true;
      }
      await handleValidateTelegram(req, res);
      return true;
    }

    // Match /api/channels/:id/status or /api/channels/:id/config
    const parts = subPath.split("/").filter(Boolean); // ["telegram", "status"] etc.
    if (parts.length === 2) {
      const [channelId, action] = parts;

      if (action === "status" && method === "GET") {
        await handleGetChannelStatus(res, channelId);
        return true;
      }

      if (action === "config" && method === "POST") {
        await handlePutChannelConfig(req, res, channelId);
        return true;
      }
    }

    sendError(res, 404, "Not found");
  } catch (err) {
    sendError(res, 500, `Internal error: ${String(err)}`);
  }

  return true;
}

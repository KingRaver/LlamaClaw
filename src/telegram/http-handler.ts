/**
 * Telegram webhook handler for the main gateway HTTP server (Railway mode).
 *
 * Registers as a stage in the gateway HTTP pipeline (src/gateway/server-http.ts),
 * following the same pattern as handleSlackHttpRequest.
 *
 * The standalone webhook server (src/telegram/webhook.ts) is used in local mode;
 * this handler is used when the gateway is deployed to Railway and receives
 * inbound webhook updates at POST /webhooks/telegram on the main gateway port.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { Bot } from "grammy";
import { webhookCallback } from "grammy";
import { formatErrorMessage } from "../infra/errors.js";
import { readJsonBodyWithLimit } from "../infra/http-body.js";

const WEBHOOK_PATH = "/webhooks/telegram";
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB
const BODY_TIMEOUT_MS = 30_000;
const CALLBACK_TIMEOUT_MS = 10_000;

// Module-level registry — the Telegram channel plugin registers its bot instance
// here on startup so the HTTP handler can forward updates to it.
let _activeBot: Bot | null = null;

/** Called by the Telegram channel plugin after bot initialization (Railway mode). */
export function setActiveTelegramBotForWebhook(bot: Bot): void {
  _activeBot = bot;
}

/** Called on channel shutdown to deregister the bot. */
export function clearActiveTelegramBotForWebhook(): void {
  _activeBot = null;
}

export function getActiveTelegramBotForWebhook(): Bot | null {
  return _activeBot;
}

function sendText(res: ServerResponse, status: number, text = "") {
  if (res.headersSent || res.writableEnded) {
    return;
  }
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(text);
}

/**
 * Gateway HTTP stage handler for Telegram webhook updates.
 * Returns true if the request was handled (path matches), false otherwise.
 */
export async function handleTelegramWebhookRequest(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname !== WEBHOOK_PATH || (req.method ?? "GET").toUpperCase() !== "POST") {
    return false;
  }

  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim() ?? "";
  const bot = _activeBot;
  if (!bot) {
    sendText(res, 503, "Telegram bot not initialized");
    return true;
  }

  const body = await readJsonBodyWithLimit(req, {
    maxBytes: MAX_BODY_BYTES,
    timeoutMs: BODY_TIMEOUT_MS,
    emptyObjectOnEmpty: false,
  });

  if (!body.ok) {
    if (body.code === "PAYLOAD_TOO_LARGE") {
      sendText(res, 413, body.error);
    } else if (body.code === "REQUEST_BODY_TIMEOUT") {
      sendText(res, 408, body.error);
    } else {
      sendText(res, 400, body.error);
    }
    return true;
  }

  const handler = webhookCallback(bot, "callback", {
    secretToken: secret || undefined,
    onTimeout: "return",
    timeoutMilliseconds: CALLBACK_TIMEOUT_MS,
  });

  let replied = false;
  const reply = async (json: string) => {
    if (replied) {
      return;
    }
    replied = true;
    if (res.headersSent || res.writableEnded) {
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(json);
  };
  const unauthorized = async () => {
    if (replied) {
      return;
    }
    replied = true;
    sendText(res, 403, "Forbidden");
  };

  const secretHeader = req.headers["x-telegram-bot-api-secret-token"];
  const secretHeaderValue = Array.isArray(secretHeader) ? secretHeader[0] : secretHeader;

  try {
    await handler(body.value, reply, secretHeaderValue, unauthorized);
    if (!replied) {
      sendText(res, 200);
    }
  } catch (err) {
    process.stderr.write(`[telegram-webhook] handler error: ${formatErrorMessage(err)}\n`);
    sendText(res, 500, "Internal Server Error");
  }

  return true;
}

/**
 * WhatsApp QR pairing flow API for the cloud UI (Vercel frontend).
 * Uses Baileys' `createWaSocket()` which reads/writes auth state to the
 * Railway Volume mounted at `$LLAMACLAW_STATE_DIR` (e.g. /data/llamaclaw).
 *
 * Routes:
 *   POST /api/channels/whatsapp/connect      — start QR pairing flow
 *   GET  /api/channels/whatsapp/qr-stream    — SSE stream of QR codes + events
 *   POST /api/channels/whatsapp/disconnect   — logout + delete session
 *   GET  /api/channels/whatsapp/status       — pairing status
 */

import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { DisconnectReason } from "@whiskeysockets/baileys";
import qrcode from "qrcode";
import { isDbAvailable, query } from "../../infra/db.js";
import { createWaSocket, WA_WEB_AUTH_DIR } from "../../web/session.js";

const API_PREFIX = "/api/channels/whatsapp";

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

// Module-level state for the active QR session (single socket at a time)
type ActiveQrSession = {
  abortController: AbortController;
  sseClients: Set<ServerResponse>;
};

let activeQrSession: ActiveQrSession | null = null;

function broadcastSseEvent(event: string, data: string) {
  if (!activeQrSession) {
    return;
  }
  const payload = `event: ${event}\ndata: ${data}\n\n`;
  for (const client of activeQrSession.sseClients) {
    if (!client.writableEnded) {
      client.write(payload);
    }
  }
  if (event === "paired" || event === "error") {
    // Close all SSE connections after terminal events
    for (const client of activeQrSession.sseClients) {
      if (!client.writableEnded) {
        client.end();
      }
    }
    activeQrSession.sseClients.clear();
  }
}

async function markChannelConnected(phone: string): Promise<void> {
  if (!isDbAvailable()) {
    return;
  }
  await query(
    `INSERT INTO channel_configs (channel_id, account_id, enabled, config, updated_at)
       VALUES ('whatsapp', 'default', true, $1, now())
     ON CONFLICT (channel_id, account_id)
     DO UPDATE SET enabled = true, config = $1, updated_at = now()`,
    [JSON.stringify({ phone })],
  );
}

async function markChannelDisconnected(): Promise<void> {
  if (!isDbAvailable()) {
    return;
  }
  await query(
    `UPDATE channel_configs SET enabled = false, updated_at = now()
     WHERE channel_id = 'whatsapp' AND account_id = 'default'`,
  );
}

async function handleConnect(res: ServerResponse): Promise<void> {
  // Abort any existing QR session before starting a new one
  if (activeQrSession) {
    activeQrSession.abortController.abort();
    activeQrSession = null;
  }

  const abortController = new AbortController();
  const session: ActiveQrSession = {
    abortController,
    sseClients: new Set(),
  };
  activeQrSession = session;

  // Start Baileys socket in background — QR events broadcast via SSE
  void (async () => {
    try {
      const sock = await createWaSocket(false, false, {
        onQr: (qr) => {
          // Convert raw QR string to PNG data URL so the UI can render <img src>
          void qrcode.toDataURL(qr).then((dataUrl) => {
            broadcastSseEvent("qr", dataUrl);
          });
        },
      });

      sock.ev.on("connection.update", async (update) => {
        const { connection, lastDisconnect } = update;
        if (connection === "open") {
          const jid = sock.user?.id ?? "";
          // Extract phone number from JID (e.g. "15551234567:0@s.whatsapp.net")
          const phone = jid.split(":")[0] ?? "";
          await markChannelConnected(phone);
          broadcastSseEvent("paired", JSON.stringify({ phone }));
          activeQrSession = null;
        } else if (connection === "close") {
          const status = (lastDisconnect?.error as { output?: { statusCode?: number } })?.output
            ?.statusCode;
          if (status === DisconnectReason.loggedOut) {
            await markChannelDisconnected();
            broadcastSseEvent(
              "error",
              JSON.stringify({ error: "WhatsApp logged out. Re-scan QR to reconnect." }),
            );
            activeQrSession = null;
          }
        }
      });

      // Wait until aborted (e.g. a new connect request or disconnect call)
      await new Promise<void>((resolve) => {
        abortController.signal.addEventListener(
          "abort",
          () => {
            resolve();
          },
          { once: true },
        );
      });

      if (!sock.ws.isClosed) {
        sock.end(undefined);
      }
    } catch (err) {
      broadcastSseEvent("error", JSON.stringify({ error: String(err) }));
      activeQrSession = null;
    }
  })();

  sendJson(res, 200, {
    ok: true,
    message: "QR session started. Connect to /api/channels/whatsapp/qr-stream",
  });
}

function handleQrStream(req: IncomingMessage, res: ServerResponse): void {
  if (!activeQrSession) {
    sendError(res, 409, "No active QR session. POST /api/channels/whatsapp/connect first.");
    return;
  }

  // SSE headers
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "Access-Control-Allow-Origin": "*",
  });
  res.write(": connected\n\n");

  activeQrSession.sseClients.add(res);

  req.on("close", () => {
    activeQrSession?.sseClients.delete(res);
  });
}

async function handleDisconnect(res: ServerResponse): Promise<void> {
  if (activeQrSession) {
    activeQrSession.abortController.abort();
    activeQrSession = null;
  }

  // Delete session files from auth dir
  const authDir = WA_WEB_AUTH_DIR;
  try {
    if (fs.existsSync(authDir)) {
      fs.rmSync(authDir, { recursive: true, force: true });
    }
  } catch (err) {
    // Log but don't fail the response — DB update is more important
    process.stderr.write(`[whatsapp] failed to delete session files: ${String(err)}\n`);
  }

  await markChannelDisconnected();
  sendJson(res, 200, {
    ok: true,
    message: "WhatsApp session disconnected and session files removed",
  });
}

async function handleStatus(res: ServerResponse): Promise<void> {
  if (!isDbAvailable()) {
    sendJson(res, 200, { ok: true, connected: false, detail: "DB not available" });
    return;
  }
  const result = await query<{ enabled: boolean; config: { phone?: string } }>(
    "SELECT enabled, config FROM channel_configs WHERE channel_id = 'whatsapp' AND account_id = 'default'",
  );
  const row = result.rows[0];
  sendJson(res, 200, {
    ok: true,
    connected: row?.enabled ?? false,
    phone: row?.config?.phone ?? null,
    pairingInProgress: activeQrSession !== null,
  });
}

/**
 * Gateway HTTP stage handler for WhatsApp API.
 * Returns true if the request matched /api/channels/whatsapp/*, false otherwise.
 */
export async function handleWhatsAppApiRequest(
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
      "Access-Control-Allow-Headers": "Content-Type",
    });
    res.end();
    return true;
  }

  try {
    const subPath = pathname.slice(API_PREFIX.length); // e.g. "/connect", "/qr-stream"

    if (subPath === "/connect" && method === "POST") {
      await handleConnect(res);
      return true;
    }

    if (subPath === "/qr-stream" && method === "GET") {
      handleQrStream(req, res);
      return true;
    }

    if (subPath === "/disconnect" && method === "POST") {
      await handleDisconnect(res);
      return true;
    }

    if (subPath === "/status" && method === "GET") {
      await handleStatus(res);
      return true;
    }

    sendError(res, 404, "Not found");
  } catch (err) {
    sendError(res, 500, `Internal error: ${String(err)}`);
  }

  return true;
}

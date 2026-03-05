import { ChannelsStatusSnapshot } from "../types.ts";
import type { ChannelsState } from "./channels.types.ts";

export type { ChannelsState };

/** Build Authorization header value from the state's httpAuthHeader field. */
function buildAuthHeaders(state: ChannelsState): Record<string, string> {
  return state.httpAuthHeader ? { Authorization: state.httpAuthHeader } : {};
}

/** Parse a single SSE event block into { type, data }. */
function parseSseBlock(block: string): { type: string; data: string } | null {
  let type = "message";
  let data = "";
  for (const line of block.split("\n")) {
    if (line.startsWith("event: ")) {
      type = line.slice(7).trim();
    } else if (line.startsWith("data: ")) {
      data = line.slice(6);
    }
  }
  return data ? { type, data } : null;
}

export async function validateTelegramToken(state: ChannelsState, token: string): Promise<void> {
  if (state.telegramValidating || !token.trim()) {
    return;
  }
  state.telegramValidating = true;
  state.telegramValidateResult = null;
  try {
    const res = await fetch("/api/channels/telegram/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...buildAuthHeaders(state) },
      body: JSON.stringify({ token: token.trim() }),
    });
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      username?: string;
      error?: string;
    } | null;
    if (!res.ok || !json) {
      state.telegramValidateResult = {
        ok: false,
        error: json?.error ?? `Validation failed (${res.status})`,
      };
    } else {
      state.telegramValidateResult = {
        ok: json.ok !== false,
        username: json.username,
        error: json.ok === false ? (json.error ?? "Unknown error") : undefined,
      };
    }
  } catch (err) {
    state.telegramValidateResult = { ok: false, error: String(err) };
  } finally {
    state.telegramValidating = false;
  }
}

export async function connectWhatsAppHttp(state: ChannelsState): Promise<void> {
  if (state.whatsappBusy || state.whatsappHttpSseActive) {
    return;
  }
  state.whatsappBusy = true;
  state.whatsappHttpSseError = null;
  state.whatsappLoginQrDataUrl = null;
  state.whatsappLoginMessage = null;
  state.whatsappLoginConnected = null;

  // POST /api/channels/whatsapp/connect to init the Baileys socket
  try {
    const res = await fetch("/api/channels/whatsapp/connect", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...buildAuthHeaders(state) },
    });
    if (!res.ok) {
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      state.whatsappLoginMessage = json?.error ?? `Connect failed (${res.status})`;
      state.whatsappBusy = false;
      return;
    }
  } catch (err) {
    state.whatsappLoginMessage = String(err);
    state.whatsappBusy = false;
    return;
  }

  // Open SSE stream to receive QR / paired / error events
  const abort = new AbortController();
  state.whatsappHttpAbortController = abort;
  state.whatsappHttpSseActive = true;
  state.whatsappBusy = false;

  let buffer = "";
  const timeout = window.setTimeout(() => {
    if (!state.whatsappLoginQrDataUrl && !state.whatsappLoginConnected) {
      state.whatsappHttpSseError = "Timed out waiting for QR code. Try again.";
      abort.abort();
    }
  }, 30_000);

  try {
    const res = await fetch("/api/channels/whatsapp/qr-stream", {
      headers: { Accept: "text/event-stream", ...buildAuthHeaders(state) },
      signal: abort.signal,
    });
    if (!res.ok || !res.body) {
      state.whatsappHttpSseError = `QR stream failed (${res.status})`;
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        if (!block.trim()) {
          continue;
        }
        const event = parseSseBlock(block);
        if (!event) {
          continue;
        }
        if (event.type === "qr") {
          state.whatsappLoginQrDataUrl = event.data;
          state.whatsappLoginMessage = "Scan the QR code with WhatsApp.";
          clearTimeout(timeout);
        } else if (event.type === "paired") {
          let phone: string | undefined;
          try {
            phone = (JSON.parse(event.data) as { phone?: string }).phone;
          } catch {
            // ignore parse error
          }
          state.whatsappLoginConnected = true;
          state.whatsappLoginQrDataUrl = null;
          state.whatsappLoginMessage = phone ? `Connected — ${phone}` : "Connected";
          abort.abort();
        } else if (event.type === "error") {
          let msg: string | undefined;
          try {
            msg = (JSON.parse(event.data) as { error?: string }).error;
          } catch {
            // ignore parse error
          }
          state.whatsappHttpSseError = msg ?? "WhatsApp connection error";
          abort.abort();
        }
      }
    }
  } catch (err) {
    if (!(err instanceof Error && err.name === "AbortError")) {
      state.whatsappHttpSseError = String(err);
    }
  } finally {
    clearTimeout(timeout);
    state.whatsappHttpSseActive = false;
    state.whatsappHttpAbortController = null;
  }
}

export async function disconnectWhatsAppHttp(state: ChannelsState): Promise<void> {
  // Abort any active SSE stream first
  state.whatsappHttpAbortController?.abort();
  state.whatsappHttpAbortController = null;
  state.whatsappHttpSseActive = false;
  state.whatsappBusy = true;
  state.whatsappLoginMessage = null;
  state.whatsappLoginQrDataUrl = null;
  state.whatsappLoginConnected = null;
  try {
    await fetch("/api/channels/whatsapp/disconnect", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...buildAuthHeaders(state) },
    });
    state.whatsappLoginMessage = "Disconnected.";
  } catch (err) {
    state.whatsappLoginMessage = String(err);
  } finally {
    state.whatsappBusy = false;
  }
}

export async function loadChannels(state: ChannelsState, probe: boolean) {
  if (!state.client || !state.connected) {
    return;
  }
  if (state.channelsLoading) {
    return;
  }
  state.channelsLoading = true;
  state.channelsError = null;
  try {
    const res = await state.client.request<ChannelsStatusSnapshot | null>("channels.status", {
      probe,
      timeoutMs: 8000,
    });
    state.channelsSnapshot = res;
    state.channelsLastSuccess = Date.now();
  } catch (err) {
    state.channelsError = String(err);
  } finally {
    state.channelsLoading = false;
  }
}

export async function startWhatsAppLogin(state: ChannelsState, force: boolean) {
  if (!state.client || !state.connected || state.whatsappBusy) {
    return;
  }
  state.whatsappBusy = true;
  try {
    const res = await state.client.request<{ message?: string; qrDataUrl?: string }>(
      "web.login.start",
      {
        force,
        timeoutMs: 30000,
      },
    );
    state.whatsappLoginMessage = res.message ?? null;
    state.whatsappLoginQrDataUrl = res.qrDataUrl ?? null;
    state.whatsappLoginConnected = null;
  } catch (err) {
    state.whatsappLoginMessage = String(err);
    state.whatsappLoginQrDataUrl = null;
    state.whatsappLoginConnected = null;
  } finally {
    state.whatsappBusy = false;
  }
}

export async function waitWhatsAppLogin(state: ChannelsState) {
  if (!state.client || !state.connected || state.whatsappBusy) {
    return;
  }
  state.whatsappBusy = true;
  try {
    const res = await state.client.request<{ message?: string; connected?: boolean }>(
      "web.login.wait",
      {
        timeoutMs: 120000,
      },
    );
    state.whatsappLoginMessage = res.message ?? null;
    state.whatsappLoginConnected = res.connected ?? null;
    if (res.connected) {
      state.whatsappLoginQrDataUrl = null;
    }
  } catch (err) {
    state.whatsappLoginMessage = String(err);
    state.whatsappLoginConnected = null;
  } finally {
    state.whatsappBusy = false;
  }
}

export async function logoutWhatsApp(state: ChannelsState) {
  if (!state.client || !state.connected || state.whatsappBusy) {
    return;
  }
  state.whatsappBusy = true;
  try {
    await state.client.request("channels.logout", { channel: "whatsapp" });
    state.whatsappLoginMessage = "Logged out.";
    state.whatsappLoginQrDataUrl = null;
    state.whatsappLoginConnected = null;
  } catch (err) {
    state.whatsappLoginMessage = String(err);
  } finally {
    state.whatsappBusy = false;
  }
}

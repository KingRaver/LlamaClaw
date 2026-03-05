import type { GatewayBrowserClient } from "../gateway.ts";
import type { ChannelsStatusSnapshot } from "../types.ts";

export type ChannelsState = {
  client: GatewayBrowserClient | null;
  connected: boolean;
  channelsLoading: boolean;
  channelsSnapshot: ChannelsStatusSnapshot | null;
  channelsError: string | null;
  channelsLastSuccess: number | null;
  // WhatsApp WebSocket flow
  whatsappLoginMessage: string | null;
  whatsappLoginQrDataUrl: string | null;
  whatsappLoginConnected: boolean | null;
  whatsappBusy: boolean;
  // WhatsApp HTTP SSE flow (cloud/Railway mode)
  whatsappHttpSseActive: boolean;
  whatsappHttpSseError: string | null;
  whatsappHttpAbortController: AbortController | null;
  // Telegram validate
  telegramValidating: boolean;
  telegramValidateResult: { ok: boolean; username?: string; error?: string } | null;
  // HTTP auth header for direct gateway API calls
  httpAuthHeader: string | null;
};

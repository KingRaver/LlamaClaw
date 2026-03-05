import { html, nothing } from "lit";
import { formatRelativeTimestamp, formatDurationHuman } from "../format.ts";
import type { WhatsAppStatus } from "../types.ts";
import { renderChannelConfigSection } from "./channels.config.ts";
import type { ChannelsProps } from "./channels.types.ts";

export function renderWhatsAppCard(params: {
  props: ChannelsProps;
  whatsapp?: WhatsAppStatus;
  accountCountLabel: unknown;
}) {
  const { props, whatsapp, accountCountLabel } = params;

  // Show "Reconnect" banner when status is disconnected and no active session
  const showReconnectPrompt =
    whatsapp?.configured &&
    !whatsapp?.connected &&
    !props.whatsappBusy &&
    !props.whatsappHttpSseActive &&
    !props.whatsappQrDataUrl &&
    !props.whatsappLoginConnected;

  return html`
    <div class="card">
      <div class="card-title">WhatsApp</div>
      <div class="card-sub">Link WhatsApp Web and monitor connection health.</div>
      ${accountCountLabel}

      <div class="status-list" style="margin-top: 16px;">
        <div>
          <span class="label">Configured</span>
          <span>${whatsapp?.configured ? "Yes" : "No"}</span>
        </div>
        <div>
          <span class="label">Linked</span>
          <span>${whatsapp?.linked ? "Yes" : "No"}</span>
        </div>
        <div>
          <span class="label">Running</span>
          <span>${whatsapp?.running ? "Yes" : "No"}</span>
        </div>
        <div>
          <span class="label">Connected</span>
          <span>${whatsapp?.connected ? "Yes" : "No"}</span>
        </div>
        <div>
          <span class="label">Last connect</span>
          <span>
            ${whatsapp?.lastConnectedAt ? formatRelativeTimestamp(whatsapp.lastConnectedAt) : "n/a"}
          </span>
        </div>
        <div>
          <span class="label">Last message</span>
          <span>
            ${whatsapp?.lastMessageAt ? formatRelativeTimestamp(whatsapp.lastMessageAt) : "n/a"}
          </span>
        </div>
        <div>
          <span class="label">Auth age</span>
          <span>
            ${whatsapp?.authAgeMs != null ? formatDurationHuman(whatsapp.authAgeMs) : "n/a"}
          </span>
        </div>
      </div>

      ${
        whatsapp?.lastError
          ? html`<div class="callout danger" style="margin-top: 12px;">
            ${whatsapp.lastError}
          </div>`
          : nothing
      }

      ${
        showReconnectPrompt
          ? html`<div class="callout danger" style="margin-top: 12px;">
              WhatsApp disconnected.
              <button
                class="btn btn-inline"
                @click=${() => props.onWhatsAppConnectHttp()}
              >Reconnect</button>
            </div>`
          : nothing
      }

      ${
        props.whatsappHttpSseError
          ? html`<div class="callout danger" style="margin-top: 12px;">
            ${props.whatsappHttpSseError}
          </div>`
          : nothing
      }

      ${
        props.whatsappMessage
          ? html`<div class="callout" style="margin-top: 12px;">
            ${props.whatsappMessage}
          </div>`
          : nothing
      }

      ${
        props.whatsappQrDataUrl
          ? html`<div class="qr-wrap">
            <img src=${props.whatsappQrDataUrl} alt="WhatsApp QR" />
          </div>`
          : nothing
      }

      ${
        props.whatsappLoginConnected
          ? html`<div class="callout" style="margin-top: 12px; color: var(--color-success, green);">
            ${props.whatsappMessage ?? "Connected"}
            <button
              class="btn danger"
              style="margin-left: 12px;"
              ?disabled=${props.whatsappBusy}
              @click=${() => props.onWhatsAppDisconnectHttp()}
            >Unlink</button>
          </div>`
          : nothing
      }

      <!-- HTTP SSE connect flow (cloud/Railway mode) -->
      <div class="row" style="margin-top: 14px; flex-wrap: wrap;">
        <button
          class="btn primary"
          ?disabled=${props.whatsappBusy || props.whatsappHttpSseActive}
          @click=${() => props.onWhatsAppConnectHttp()}
        >
          ${props.whatsappHttpSseActive ? "Connecting…" : "Connect"}
        </button>

        <!-- Legacy WebSocket flow buttons (for local gateway) -->
        <button
          class="btn"
          ?disabled=${props.whatsappBusy || props.whatsappHttpSseActive}
          @click=${() => props.onWhatsAppStart(false)}
        >
          ${props.whatsappBusy ? "Working…" : "Show QR (local)"}
        </button>
        <button
          class="btn"
          ?disabled=${props.whatsappBusy || props.whatsappHttpSseActive}
          @click=${() => props.onWhatsAppStart(true)}
        >
          Relink
        </button>
        <button
          class="btn"
          ?disabled=${props.whatsappBusy || props.whatsappHttpSseActive}
          @click=${() => props.onWhatsAppWait()}
        >
          Wait for scan
        </button>
        <button
          class="btn danger"
          ?disabled=${props.whatsappBusy || props.whatsappHttpSseActive}
          @click=${() => props.onWhatsAppLogout()}
        >
          Logout
        </button>
        <button class="btn" @click=${() => props.onRefresh(true)}>
          Refresh
        </button>
      </div>

      ${renderChannelConfigSection({ channelId: "whatsapp", props })}
    </div>
  `;
}

import { html, nothing } from "lit";
import { formatRelativeTimestamp } from "../format.ts";
import type { ChannelAccountSnapshot, TelegramStatus } from "../types.ts";
import { resolveChannelConfigValue } from "./channel-config-extras.ts";
import { renderChannelConfigSection } from "./channels.config.ts";
import type { ChannelsProps } from "./channels.types.ts";

export function renderTelegramCard(params: {
  props: ChannelsProps;
  telegram?: TelegramStatus;
  telegramAccounts: ChannelAccountSnapshot[];
  accountCountLabel: unknown;
}) {
  const { props, telegram, telegramAccounts, accountCountLabel } = params;
  const hasMultipleAccounts = telegramAccounts.length > 1;

  // Derive connection status label from probe data or account info
  const botUsername = (() => {
    if (telegramAccounts.length === 1) {
      const probe = telegramAccounts[0]?.probe as { bot?: { username?: string } } | undefined;
      return probe?.bot?.username;
    }
    const probe = telegram?.probe as { bot?: { username?: string } } | undefined;
    return probe?.bot?.username;
  })();
  const isConnected = telegram?.running && telegram?.configured;
  const statusLabel = isConnected
    ? botUsername
      ? `Connected (as @${botUsername})`
      : "Connected"
    : telegram?.configured
      ? "Configured, not running"
      : "Not configured";

  // Get current bot token from the config form for inline validation
  const channelConfig = resolveChannelConfigValue(props.configForm, "telegram");
  const currentToken =
    typeof channelConfig?.botToken === "string" ? channelConfig.botToken.trim() : "";

  const renderAccountCard = (account: ChannelAccountSnapshot) => {
    const probe = account.probe as { bot?: { username?: string } } | undefined;
    const acctUsername = probe?.bot?.username;
    const label = account.name || account.accountId;
    return html`
      <div class="account-card">
        <div class="account-card-header">
          <div class="account-card-title">
            ${acctUsername ? `@${acctUsername}` : label}
          </div>
          <div class="account-card-id">${account.accountId}</div>
        </div>
        <div class="status-list account-card-status">
          <div>
            <span class="label">Running</span>
            <span>${account.running ? "Yes" : "No"}</span>
          </div>
          <div>
            <span class="label">Configured</span>
            <span>${account.configured ? "Yes" : "No"}</span>
          </div>
          <div>
            <span class="label">Last inbound</span>
            <span>${account.lastInboundAt ? formatRelativeTimestamp(account.lastInboundAt) : "n/a"}</span>
          </div>
          ${
            account.lastError
              ? html`
                <div class="account-card-error">
                  ${account.lastError}
                </div>
              `
              : nothing
          }
        </div>
      </div>
    `;
  };

  const validateResult = props.telegramValidateResult;

  return html`
    <div class="card">
      <div class="card-title">Telegram</div>
      <div class="card-sub">Bot status and channel configuration.</div>
      ${accountCountLabel}

      <!-- Status indicator -->
      <div class="status-list" style="margin-top: 16px;">
        <div>
          <span class="label">Status</span>
          <span class=${isConnected ? "text-success" : ""}>${statusLabel}</span>
        </div>
      </div>

      ${
        hasMultipleAccounts
          ? html`
            <div class="account-card-list">
              ${telegramAccounts.map((account) => renderAccountCard(account))}
            </div>
          `
          : html`
            <div class="status-list" style="margin-top: 8px;">
              <div>
                <span class="label">Configured</span>
                <span>${telegram?.configured ? "Yes" : "No"}</span>
              </div>
              <div>
                <span class="label">Running</span>
                <span>${telegram?.running ? "Yes" : "No"}</span>
              </div>
              <div>
                <span class="label">Mode</span>
                <span>${telegram?.mode ?? "n/a"}</span>
              </div>
              <div>
                <span class="label">Last start</span>
                <span>${telegram?.lastStartAt ? formatRelativeTimestamp(telegram.lastStartAt) : "n/a"}</span>
              </div>
              <div>
                <span class="label">Last probe</span>
                <span>${telegram?.lastProbeAt ? formatRelativeTimestamp(telegram.lastProbeAt) : "n/a"}</span>
              </div>
            </div>
          `
      }

      ${
        telegram?.lastError
          ? html`<div class="callout danger" style="margin-top: 12px;">
            ${telegram.lastError}
          </div>`
          : nothing
      }

      ${
        telegram?.probe
          ? html`<div class="callout" style="margin-top: 12px;">
            Probe ${telegram.probe.ok ? "ok" : "failed"} ·
            ${telegram.probe.status ?? ""} ${telegram.probe.error ?? ""}
          </div>`
          : nothing
      }

      ${renderChannelConfigSection({ channelId: "telegram", props })}

      <!-- Validate button: check the current token without saving -->
      ${
        currentToken
          ? html`
            <div class="row" style="margin-top: 12px; align-items: center; gap: 8px;">
              <button
                class="btn"
                ?disabled=${props.telegramValidating}
                @click=${() => props.onTelegramValidate(currentToken)}
              >
                ${props.telegramValidating ? "Validating…" : "Validate Token"}
              </button>
              ${
                validateResult
                  ? validateResult.ok
                    ? html`<span class="text-success">
                        ✓ ${validateResult.username ? `@${validateResult.username}` : "Token valid"}
                      </span>`
                    : html`<span class="text-danger">
                        ✗ ${validateResult.error ?? "Invalid token"}
                      </span>`
                  : nothing
              }
            </div>
          `
          : nothing
      }

      <div class="row" style="margin-top: 12px;">
        <button class="btn" @click=${() => props.onRefresh(true)}>
          Probe
        </button>
      </div>
    </div>
  `;
}

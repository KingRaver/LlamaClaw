#!/bin/sh
set -e
# Fix /data volume permissions so the node user can write to it.
# Railway and other PaaS platforms mount volumes as root by default.
mkdir -p /data
if ! chown node:node /data 2>/dev/null; then
  echo "docker-entrypoint: warning: unable to chown /data; continuing with existing ownership" >&2
fi
# Emit an early startup line so platform logs always show runtime boot.
echo "docker-entrypoint: starting gateway on PORT=${PORT:-18789}" >&2

# Bootstrap Ollama provider config from Railway env vars.
# When NODRAMALLAMA_URL is set, writes an explicit model list into the gateway
# config before startup so discovery against localhost:11434 is skipped entirely.
if [ -n "${NODRAMALLAMA_URL:-}" ]; then
  STATE_DIR="${LLAMACLAW_STATE_DIR:-/data/llamaclaw}"
  CFG_PATH="${LLAMACLAW_CONFIG_PATH:-${STATE_DIR}/llamaclaw.json}"
  mkdir -p "$(dirname "$CFG_PATH")"
  chown node:node "$(dirname "$CFG_PATH")" 2>/dev/null || true
  cat > /tmp/_ollama_bootstrap.js << 'NODESCRIPT'
const fs = require('fs');
const cfgPath = process.env._BOOTSTRAP_CFG_PATH;
let cfg = {};
try { cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch {}
cfg.models = cfg.models || {};
cfg.models.providers = cfg.models.providers || {};
const primary = process.env.OLLAMA_PRIMARY_MODEL || 'qwen2.5-coder:14b-instruct-q4_K_M';
const fallback = process.env.OLLAMA_FALLBACK_MODEL || 'llama3.1:8b-instruct-q4_K_M';
const models = [{ id: primary, name: primary, input: ['text'] }];
if (fallback && fallback !== primary) {
  models.push({ id: fallback, name: fallback, input: ['text'] });
}
cfg.models.providers.ollama = {
  baseUrl: process.env.NODRAMALLAMA_URL,
  apiKey: process.env.OLLAMA_API_KEY || process.env.INTERNAL_LLM_KEY || 'ollama-local',
  models,
};
fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
NODESCRIPT
  _BOOTSTRAP_CFG_PATH="$CFG_PATH" runuser -u node -- node /tmp/_ollama_bootstrap.js
  rm -f /tmp/_ollama_bootstrap.js
  echo "docker-entrypoint: Ollama provider configured from NODRAMALLAMA_URL=${NODRAMALLAMA_URL}" >&2
fi

# Drop to node user and execute the container command.
if command -v runuser >/dev/null 2>&1; then
  exec runuser -u node -- "$@"
fi
echo "docker-entrypoint: warning: runuser not found; running as current user" >&2
exec "$@"

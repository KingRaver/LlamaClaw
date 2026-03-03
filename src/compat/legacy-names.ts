export const PROJECT_NAME = "llamaclaw" as const;

export const LEGACY_PROJECT_NAMES = ["openclaw"] as const;

export const MANIFEST_KEY = PROJECT_NAME;

export const LEGACY_MANIFEST_KEYS = LEGACY_PROJECT_NAMES;

export const LEGACY_PLUGIN_MANIFEST_FILENAMES = ["openclaw.plugin.json"] as const;

export const LEGACY_CANVAS_HANDLER_NAMES = [] as const;

export const STATE_DIRNAME = ".llamaclaw" as const;

export const LEGACY_STATE_DIRNAMES = [".openclaw", ".clawdbot", ".moldbot", ".moltbot"] as const;

export const CONFIG_FILENAME = "llamaclaw.json" as const;

export const LEGACY_CONFIG_FILENAMES = [
  "openclaw.json",
  "clawdbot.json",
  "moldbot.json",
  "moltbot.json",
] as const;

export const MACOS_APP_SOURCES_DIR = "apps/macos/Sources/LlamaClaw" as const;

export const LEGACY_MACOS_APP_SOURCES_DIRS = ["apps/macos/Sources/OpenClaw"] as const;

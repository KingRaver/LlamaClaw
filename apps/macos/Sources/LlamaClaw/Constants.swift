import Foundation

// Stable identifier used for both the macOS LaunchAgent label and Nix-managed defaults suite.
// nix-openclaw writes app defaults into this suite to survive app bundle identifier churn.
let launchdLabel = "ai.llamaclaw.mac"
let gatewayLaunchdLabel = "ai.llamaclaw.gateway"
let onboardingVersionKey = "llamaclaw.onboardingVersion"
let onboardingSeenKey = "llamaclaw.onboardingSeen"
let currentOnboardingVersion = 7
let pauseDefaultsKey = "llamaclaw.pauseEnabled"
let iconAnimationsEnabledKey = "llamaclaw.iconAnimationsEnabled"
let swabbleEnabledKey = "llamaclaw.swabbleEnabled"
let swabbleTriggersKey = "llamaclaw.swabbleTriggers"
let voiceWakeTriggerChimeKey = "llamaclaw.voiceWakeTriggerChime"
let voiceWakeSendChimeKey = "llamaclaw.voiceWakeSendChime"
let showDockIconKey = "llamaclaw.showDockIcon"
let defaultVoiceWakeTriggers = ["llamaclaw"]
let voiceWakeMaxWords = 32
let voiceWakeMaxWordLength = 64
let voiceWakeMicKey = "llamaclaw.voiceWakeMicID"
let voiceWakeMicNameKey = "llamaclaw.voiceWakeMicName"
let voiceWakeLocaleKey = "llamaclaw.voiceWakeLocaleID"
let voiceWakeAdditionalLocalesKey = "llamaclaw.voiceWakeAdditionalLocaleIDs"
let voicePushToTalkEnabledKey = "llamaclaw.voicePushToTalkEnabled"
let talkEnabledKey = "llamaclaw.talkEnabled"
let iconOverrideKey = "llamaclaw.iconOverride"
let connectionModeKey = "llamaclaw.connectionMode"
let remoteTargetKey = "llamaclaw.remoteTarget"
let remoteIdentityKey = "llamaclaw.remoteIdentity"
let remoteProjectRootKey = "llamaclaw.remoteProjectRoot"
let remoteCliPathKey = "llamaclaw.remoteCliPath"
let canvasEnabledKey = "llamaclaw.canvasEnabled"
let cameraEnabledKey = "llamaclaw.cameraEnabled"
let systemRunPolicyKey = "llamaclaw.systemRunPolicy"
let systemRunAllowlistKey = "llamaclaw.systemRunAllowlist"
let systemRunEnabledKey = "llamaclaw.systemRunEnabled"
let locationModeKey = "llamaclaw.locationMode"
let locationPreciseKey = "llamaclaw.locationPreciseEnabled"
let peekabooBridgeEnabledKey = "llamaclaw.peekabooBridgeEnabled"
let deepLinkKeyKey = "llamaclaw.deepLinkKey"
let modelCatalogPathKey = "llamaclaw.modelCatalogPath"
let modelCatalogReloadKey = "llamaclaw.modelCatalogReload"
let cliInstallPromptedVersionKey = "llamaclaw.cliInstallPromptedVersion"
let heartbeatsEnabledKey = "llamaclaw.heartbeatsEnabled"
let debugPaneEnabledKey = "llamaclaw.debugPaneEnabled"
let debugFileLogEnabledKey = "llamaclaw.debug.fileLogEnabled"
let appLogLevelKey = "llamaclaw.debug.appLogLevel"
let voiceWakeSupported: Bool = ProcessInfo.processInfo.operatingSystemVersion.majorVersion >= 26

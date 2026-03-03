// swift-tools-version: 6.2
// Package manifest for the LlamaClaw macOS companion (menu bar app + IPC library).

import PackageDescription

let package = Package(
    name: "LlamaClaw",
    platforms: [
        .macOS(.v15),
    ],
    products: [
        .library(name: "LlamaClawIPC", targets: ["LlamaClawIPC"]),
        .library(name: "LlamaClawDiscovery", targets: ["LlamaClawDiscovery"]),
        .executable(name: "LlamaClaw", targets: ["LlamaClaw"]),
        .executable(name: "openclaw-mac", targets: ["LlamaClawMacCLI"]),
    ],
    dependencies: [
        .package(url: "https://github.com/orchetect/MenuBarExtraAccess", exact: "1.2.2"),
        .package(url: "https://github.com/swiftlang/swift-subprocess.git", from: "0.1.0"),
        .package(url: "https://github.com/apple/swift-log.git", from: "1.8.0"),
        .package(url: "https://github.com/sparkle-project/Sparkle", from: "2.8.1"),
        .package(url: "https://github.com/steipete/Peekaboo.git", branch: "main"),
        .package(path: "../shared/LlamaClawKit"),
        .package(path: "../../Swabble"),
    ],
    targets: [
        .target(
            name: "LlamaClawIPC",
            dependencies: [],
            swiftSettings: [
                .enableUpcomingFeature("StrictConcurrency"),
            ]),
        .target(
            name: "LlamaClawDiscovery",
            dependencies: [
                .product(name: "LlamaClawKit", package: "LlamaClawKit"),
            ],
            path: "Sources/LlamaClawDiscovery",
            swiftSettings: [
                .enableUpcomingFeature("StrictConcurrency"),
            ]),
        .executableTarget(
            name: "LlamaClaw",
            dependencies: [
                "LlamaClawIPC",
                "LlamaClawDiscovery",
                .product(name: "LlamaClawKit", package: "LlamaClawKit"),
                .product(name: "LlamaClawChatUI", package: "LlamaClawKit"),
                .product(name: "LlamaClawProtocol", package: "LlamaClawKit"),
                .product(name: "SwabbleKit", package: "swabble"),
                .product(name: "MenuBarExtraAccess", package: "MenuBarExtraAccess"),
                .product(name: "Subprocess", package: "swift-subprocess"),
                .product(name: "Logging", package: "swift-log"),
                .product(name: "Sparkle", package: "Sparkle"),
                .product(name: "PeekabooBridge", package: "Peekaboo"),
                .product(name: "PeekabooAutomationKit", package: "Peekaboo"),
            ],
            exclude: [
                "Resources/Info.plist",
            ],
            resources: [
                .copy("Resources/LlamaClaw.icns"),
                .copy("Resources/DeviceModels"),
            ],
            swiftSettings: [
                .enableUpcomingFeature("StrictConcurrency"),
            ]),
        .executableTarget(
            name: "LlamaClawMacCLI",
            dependencies: [
                "LlamaClawDiscovery",
                .product(name: "LlamaClawKit", package: "LlamaClawKit"),
                .product(name: "LlamaClawProtocol", package: "LlamaClawKit"),
            ],
            path: "Sources/LlamaClawMacCLI",
            swiftSettings: [
                .enableUpcomingFeature("StrictConcurrency"),
            ]),
        .testTarget(
            name: "LlamaClawIPCTests",
            dependencies: [
                "LlamaClawIPC",
                "LlamaClaw",
                "LlamaClawDiscovery",
                .product(name: "LlamaClawProtocol", package: "LlamaClawKit"),
                .product(name: "SwabbleKit", package: "swabble"),
            ],
            swiftSettings: [
                .enableUpcomingFeature("StrictConcurrency"),
                .enableExperimentalFeature("SwiftTesting"),
            ]),
    ])

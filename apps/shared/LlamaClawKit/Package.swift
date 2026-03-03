// swift-tools-version: 6.2

import PackageDescription

let package = Package(
    name: "LlamaClawKit",
    platforms: [
        .iOS(.v18),
        .macOS(.v15),
    ],
    products: [
        .library(name: "LlamaClawProtocol", targets: ["LlamaClawProtocol"]),
        .library(name: "LlamaClawKit", targets: ["LlamaClawKit"]),
        .library(name: "LlamaClawChatUI", targets: ["LlamaClawChatUI"]),
    ],
    dependencies: [
        .package(url: "https://github.com/steipete/ElevenLabsKit", exact: "0.1.0"),
        .package(url: "https://github.com/gonzalezreal/textual", exact: "0.3.1"),
    ],
    targets: [
        .target(
            name: "LlamaClawProtocol",
            path: "Sources/LlamaClawProtocol",
            swiftSettings: [
                .enableUpcomingFeature("StrictConcurrency"),
            ]),
        .target(
            name: "LlamaClawKit",
            dependencies: [
                "LlamaClawProtocol",
                .product(name: "ElevenLabsKit", package: "ElevenLabsKit"),
            ],
            path: "Sources/LlamaClawKit",
            resources: [
                .process("Resources"),
            ],
            swiftSettings: [
                .enableUpcomingFeature("StrictConcurrency"),
            ]),
        .target(
            name: "LlamaClawChatUI",
            dependencies: [
                "LlamaClawKit",
                .product(
                    name: "Textual",
                    package: "textual",
                    condition: .when(platforms: [.macOS, .iOS])),
            ],
            path: "Sources/LlamaClawChatUI",
            swiftSettings: [
                .enableUpcomingFeature("StrictConcurrency"),
            ]),
        .testTarget(
            name: "LlamaClawKitTests",
            dependencies: ["LlamaClawKit", "LlamaClawChatUI"],
            path: "Tests/LlamaClawKitTests",
            swiftSettings: [
                .enableUpcomingFeature("StrictConcurrency"),
                .enableExperimentalFeature("SwiftTesting"),
            ]),
    ])

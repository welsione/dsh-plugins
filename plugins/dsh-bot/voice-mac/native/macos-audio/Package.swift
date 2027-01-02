// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "macos-audio",
    platforms: [.macOS(.v13)],
    products: [
        .executable(name: "macos-audio", targets: ["macos-audio"]),
    ],
    targets: [
        .executableTarget(
            name: "macos-audio",
            path: "Sources/macos-audio"
        ),
    ]
)

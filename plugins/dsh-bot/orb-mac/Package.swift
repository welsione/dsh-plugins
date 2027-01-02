// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "DSHOrb",
    platforms: [.macOS(.v13)],
    products: [
        .executable(name: "DSHOrb", targets: ["DSHOrb"]),
    ],
    targets: [
        .executableTarget(
            name: "DSHOrb",
            path: "Sources/DSHOrb"
        ),
    ]
)

// swift-tools-version:5.10
import PackageDescription

let package = Package(
    name: "Ship",
    platforms: [.macOS(.v14)],
    targets: [
        .executableTarget(name: "Ship", path: "Sources/Ship"),
        .testTarget(name: "ShipTests", dependencies: ["Ship"], path: "Tests"),
    ]
)

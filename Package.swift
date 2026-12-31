// swift-tools-version: 5.9
// GBEngine's native iOS code. Capacitor treats GBEngine itself as an iOS plugin (package.json "capacitor"), so every game
// that lists it gets these classes without editing its Xcode project.
import PackageDescription

let package = Package(
    name: "GamebaseGbengine",
    platforms: [.iOS(.v16)],
    products: [
        .library(name: "GamebaseGbengine", targets: ["GBEngineNative"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor.git", from: "9.0.0")
    ],
    targets: [
        .target(
            name: "GBEngineNative",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor")
            ],
            path: "ios/Sources/GBEngineNative")
    ]
)

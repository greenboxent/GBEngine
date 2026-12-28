// swift-tools-version: 5.9
// GBEngine's native iOS code. Capacitor treats GBEngine itself as an iOS plugin (package.json "capacitor"), so every game
// that lists it gets these classes without editing its Xcode project.
import PackageDescription

let package = Package(
    name: "GamebaseGbengine",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "GamebaseGbengine", targets: ["GBEngineNative"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "8.0.0")
    ],
    targets: [
        .target(
            name: "GBEngineNative",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm")
            ],
            path: "ios/Sources/GBEngineNative")
    ]
)

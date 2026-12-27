// swift-tools-version: 6.0
import PackageDescription

// kira on a Mac: a window onto a workspace's own address, with the connector in the menu bar.
// Everything it decides is in KiraDesktop, where the tests reach it; Kira is the windows and menus.
let package = Package(
	name: "KiraDesktop",
	platforms: [.macOS(.v14)],
	targets: [
		.target(name: "KiraDesktop"),
		.executableTarget(name: "Kira", dependencies: ["KiraDesktop"]),
		.testTarget(
			name: "KiraDesktopTests",
			dependencies: ["KiraDesktop", "Kira"],
			resources: [.copy("sign-in.json")]
		),
	]
)

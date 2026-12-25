import AppKit

@main
enum Main {
	@MainActor static func main() {
		let app = NSApplication.shared
		let kira = App()
		app.delegate = kira
		app.setActivationPolicy(.regular)
		withExtendedLifetime(kira) { app.run() }
	}
}

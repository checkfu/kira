import AppKit
import KiraDesktop
import SwiftUI
import WebKit

@MainActor final class App: NSObject, NSApplicationDelegate, NSWindowDelegate, NSMenuDelegate {
	private let kept = Kept()
	private let notices = Notices()
	private let shortcut = Shortcut()
	private let running = Running()
	private var window: NSWindow!
	private var bar: NSStatusItem!
	private var pages: Pages?
	private var signingIn: SignIn?
	/// A page asked for before there was one to show it in.
	private var waiting: URL?

	func applicationDidFinishLaunching(_ note: Notification) {
		window = NSWindow(
			contentRect: NSRect(x: 0, y: 0, width: 1280, height: 820),
			styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
		window.title = "kira"
		window.isReleasedWhenClosed = false
		window.contentMinSize = NSSize(width: 480, height: 400)
		window.delegate = self
		window.center()
		window.setFrameAutosaveName(kept.frame)
		NSApp.mainMenu = mainMenu()
		bar = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
		let menu = NSMenu()
		menu.delegate = self
		bar.menu = menu
		running.changed = { [weak self] in self?.drawBar() }
		drawBar()
		if !kept.shortcutOff { shortcut.on { [weak self] in self?.newSession() } }
		window.makeKeyAndOrderFront(nil)
		NSApp.activate()
		Task { await begin() }
	}

	// MARK: the window

	private func show(_ view: some View) {
		window.contentView = NSHostingView(rootView: view)
	}

	private func begin() async {
		guard let address = kept.address else {
			show(AddressView { [weak self] chosen in self?.choose(chosen) })
			return
		}
		let pages = Pages(
			address: address, notices: notices, allowed: await notices.allowed(),
			saved: kept.saved, store: kept.pages)
		pages.signInAsked = { [weak self] wanted in
			self?.waiting = wanted
			self?.askSignIn(why: nil)
		}
		pages.unreachable = { [weak self] why, wanted in
			self?.waiting = wanted
			self?.showSaved(why: "Can't reach \(address.host). \(why)")
		}
		pages.arrived = { [weak self] in self?.showPages() }
		self.pages = pages
		window.contentView = pages.view
		pages.load(takeWaiting() ?? address.page("/")!)
	}

	private func takeWaiting() -> URL? {
		defer { waiting = nil }
		return waiting
	}

	private func showPages() {
		guard let pages, window.contentView !== pages.view else { return }
		window.contentView = pages.view
	}

	private func choose(_ address: Address) {
		kept.address = address
		Task { await begin() }
	}

	private func showSaved(why: String?) {
		show(
			SavedView(saved: kept.saved, why: why) { [weak self] in
				guard let self, let pages else { return }
				if why == nil { showPages() } else {
					pages.load(takeWaiting() ?? kept.address!.page("/")!)
				}
			})
	}

	func windowShouldClose(_ closing: NSWindow) -> Bool {
		// only out of sight: its page goes on, and so do its notices
		closing.orderOut(nil)
		return false
	}

	func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
		openWindow()
		return true
	}

	@objc private func openWindow() {
		window.makeKeyAndOrderFront(nil)
		NSApp.activate()
	}

	private func open(_ page: URL) {
		openWindow()
		if window.contentView is NSHostingView<SavedView> {
			waiting = nil
			showPages()
		}
		guard let pages, window.contentView === pages.view else {
			waiting = page
			return
		}
		pages.open(page)
	}

	@objc private func newSession() {
		if let page = kept.address?.page("/code") { open(page) } else { openWindow() }
	}

	// MARK: signing in

	private func askSignIn(why: String?) {
		guard let address = kept.address else { return }
		show(
			SignInView(host: address.host, waiting: signingIn != nil, why: why) { [weak self] in
				self?.startSignIn()
			})
	}

	private func startSignIn() {
		guard let address = kept.address else { return }
		let asked = signingIn ?? SignIn(to: address)
		signingIn = asked
		if let page = asked.page { NSWorkspace.shared.open(page) }
		askSignIn(why: nil)
	}

	func application(_ app: NSApplication, open links: [URL]) {
		for link in links {
			if let signingIn {
				switch signingIn.answer(in: link) {
				case .signedIn(let token):
					self.signingIn = nil
					Task { await signedIn(token, to: signingIn.address) }
					continue
				case .declined:
					self.signingIn = nil
					openWindow()
					askSignIn(why: "You said no in the browser.")
					continue
				case .notOurs: break
				}
			}
			if let page = kept.address?.opening(link) { open(page) }
		}
	}

	private func signedIn(_ token: String, to address: Address) async {
		openWindow()
		guard address == kept.address, let says = TokenSays(token), says.ends > .now,
			let cookie = HTTPCookie(properties: [
				.name: "CF_Authorization", .value: token, .domain: address.host, .path: "/",
				.secure: "TRUE", .expires: says.ends,
				HTTPCookiePropertyKey("HttpOnly"): "TRUE",
			])
		else {
			askSignIn(why: "That sign-in can't be used. Start again.")
			return
		}
		// someone else's sign-in finds nothing of the last person's
		if kept.person != says.email {
			await forget()
			kept.address = address
			kept.person = says.email
		}
		await kept.pages.httpCookieStore.setCookie(cookie)
		if pages == nil { await begin() } else { pages?.load(takeWaiting() ?? address.page("/")!) }
	}

	/// Takes the sign-in, the page's storage and every saved copy off this computer.
	private func forget() async {
		pages?.close()
		pages = nil
		window.contentView = nil
		notices.badge(0)
		try? kept.saved.forget()
		await kept.pages.removeData(
			ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)
		kept.person = nil
		kept.door = nil
		kept.address = nil
	}

	@objc private func signOut() {
		let alert = NSAlert()
		alert.messageText = "Sign out of kira on this Mac?"
		alert.informativeText =
			"The pages kept here to read are deleted, and the connector is stopped. Nothing in the workspace changes."
		alert.addButton(withTitle: "Sign Out")
		alert.addButton(withTitle: "Cancel")
		guard alert.runModal() == .alertFirstButtonReturn else { return }
		Task {
			await running.stop()
			await forget()
			signingIn = nil
			waiting = nil
			await begin()
		}
	}

	// MARK: the connector

	@objc private func startConnector() {
		Task {
			await running.start(
				folder: kept.folder, lookup: { await pages?.door() ?? .unreachable }, choose: connectorDoor)
		}
	}

	private func connectorDoor(_ found: Pages.Door) -> Address? {
		switch found {
		case .at(let door): return door
		case .unnamed:
			guard let door = kept.door ?? askDoor() else { return nil }
			kept.door = door
			return door
		case .unreachable:
			let alert = NSAlert()
			alert.messageText = "Open your workspace first"
			alert.informativeText = "The connector signs in to the workspace this window shows."
			openWindow()
			alert.runModal()
			return nil
		}
	}

	private func askDoor() -> Address? {
		let alert = NSAlert()
		alert.messageText = "Where is this workspace's door?"
		alert.informativeText =
			"The connector signs in there. Settings in kira shows its address, or ask whoever set the workspace up."
		let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 300, height: 24))
		field.placeholderString = "https://"
		field.setAccessibilityLabel("Door address")
		alert.accessoryView = field
		alert.addButton(withTitle: "Continue")
		alert.addButton(withTitle: "Cancel")
		alert.window.initialFirstResponder = field
		NSApp.activate()
		guard alert.runModal() == .alertFirstButtonReturn else { return nil }
		return Address(field.stringValue) ?? askDoor()
	}

	@objc private func changeDoor() {
		if let door = askDoor() { kept.door = door }
	}

	@objc private func stopConnector() { Task { await running.stop() } }

	@objc private func chooseFolder() {
		let panel = NSOpenPanel()
		panel.canChooseDirectories = true
		panel.canChooseFiles = false
		panel.directoryURL = kept.folder
		panel.message = "Sessions on this Mac start in this folder."
		panel.prompt = "Use This Folder"
		NSApp.activate()
		guard panel.runModal() == .OK, let folder = panel.url else { return }
		kept.folder = folder
		guard running.standing.isRunning else { return }
		Task {
			await running.stop()
			startConnector()
		}
	}

	@objc private func copyLog() {
		NSPasteboard.general.clearContents()
		NSPasteboard.general.setString(running.log.joined(separator: "\n"), forType: .string)
	}

	@objc private func turnShortcut() {
		if shortcut.isOn {
			shortcut.off()
			kept.shortcutOff = true
			return
		}
		shortcut.on { [weak self] in self?.newSession() }
		if shortcut.isOn {
			kept.shortcutOff = false
		} else {
			let alert = NSAlert()
			alert.messageText = "Couldn’t turn on \(Shortcut.words)"
			alert.informativeText = "Try again from the kira menu, or choose New Coding Session."
			alert.runModal()
		}
	}

	func applicationShouldTerminate(_ app: NSApplication) -> NSApplication.TerminateReply {
		guard running.isRunning else { return .terminateNow }
		Task {
			await running.stop()
			app.reply(toApplicationShouldTerminate: true)
		}
		return .terminateLater
	}

	// MARK: menus

	private func drawBar() {
		let name =
			switch running.standing {
			case .connected: "bolt.horizontal.circle.fill"
			case .retrying, .ended, .signedOut: "exclamationmark.circle"
			default: "bolt.horizontal.circle"
			}
		bar.button?.image = NSImage(
			systemSymbolName: name, accessibilityDescription: "kira. \(running.standing.words)")
		bar.button?.toolTip = "kira. \(running.standing.words)"
	}

	func menuNeedsUpdate(_ menu: NSMenu) {
		menu.removeAllItems()
		func add(_ title: String, _ does: Selector?) {
			let item = NSMenuItem(title: title, action: does, keyEquivalent: "")
			item.target = does == nil ? nil : self
			menu.addItem(item)
		}
		add(running.standing.words, nil)
		if let why = running.standing.why { add(String(why.prefix(90)), nil) }
		if running.standing.isRunning {
			add("Stop Connector", #selector(stopConnector))
		} else {
			add(
				running.standing == .signedOut ? "Connect Again…" : "Start Connector",
				#selector(startConnector))
		}
		if kept.door != nil, !running.standing.isRunning {
			add("Change Door Address…", #selector(changeDoor))
		}
		add("Sessions Start in \(kept.folder.lastPathComponent)…", #selector(chooseFolder))
		if !running.log.isEmpty { add("Copy Connector Log", #selector(copyLog)) }
		menu.addItem(.separator())
		add("New Coding Session", #selector(newSession))
		add("Open kira", #selector(openWindow))
		menu.addItem(.separator())
		menu.addItem(NSMenuItem(title: "Quit kira", action: #selector(NSApplication.terminate), keyEquivalent: ""))
	}

	@objc private func goHome() { if let page = kept.address?.page("/") { open(page) } }
	@objc private func reload() { pages?.view.reload() }
	@objc private func back() { pages?.view.goBack() }
	@objc private func forward() { pages?.view.goForward() }
	@objc private func larger() { zoom(by: 1.1) }
	@objc private func smaller() { zoom(by: 1 / 1.1) }
	@objc private func usualSize() { pages?.view.pageZoom = 1 }
	private func zoom(by much: Double) {
		if let view = pages?.view { view.pageZoom = min(3, max(0.5, view.pageZoom * much)) }
	}
	@objc private func savedPages() {
		openWindow()
		showSaved(why: nil)
	}

	func validateMenuItem(_ item: NSMenuItem) -> Bool {
		if item.action == #selector(turnShortcut) { item.state = shortcut.isOn ? .on : .off }
		if item.action == #selector(savedPages) {
			return pages != nil && window.contentView === pages?.view
		}
		if item.action == #selector(signOut) { return kept.address != nil }
		return true
	}

	private func mainMenu() -> NSMenu {
		let main = NSMenu()
		func menu(_ title: String, _ items: [NSMenuItem]) {
			let holder = NSMenuItem()
			let menu = NSMenu(title: title)
			for item in items { menu.addItem(item) }
			holder.submenu = menu
			main.addItem(holder)
		}
		func mine(_ title: String, _ does: Selector, _ key: String = "") -> NSMenuItem {
			let item = NSMenuItem(title: title, action: does, keyEquivalent: key)
			item.target = self
			return item
		}
		func usual(_ title: String, _ does: Selector, _ key: String) -> NSMenuItem {
			NSMenuItem(title: title, action: does, keyEquivalent: key)
		}
		menu("kira", [
			usual("About kira", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""),
			.separator(),
			mine("Start a Session from Anywhere with \(Shortcut.words)", #selector(turnShortcut)),
			mine("Sign Out…", #selector(signOut)),
			.separator(),
			usual("Hide kira", #selector(NSApplication.hide), "h"),
			usual("Quit kira", #selector(NSApplication.terminate), "q"),
		])
		menu("File", [
			mine("New Coding Session", #selector(newSession)),
			mine("Pages Kept on This Mac", #selector(savedPages)),
			usual("Close Window", #selector(NSWindow.performClose), "w"),
		])
		menu("Edit", [
			usual("Undo", Selector(("undo:")), "z"),
			usual("Redo", Selector(("redo:")), "Z"),
			.separator(),
			usual("Cut", #selector(NSText.cut), "x"),
			usual("Copy", #selector(NSText.copy), "c"),
			usual("Paste", #selector(NSText.paste), "v"),
			usual("Select All", #selector(NSText.selectAll), "a"),
		])
		menu("View", [
			mine("Home", #selector(goHome)),
			mine("Back", #selector(back), "["),
			mine("Forward", #selector(forward), "]"),
			mine("Reload", #selector(reload), "r"),
			.separator(),
			mine("Actual Size", #selector(usualSize), "0"),
			mine("Zoom In", #selector(larger), "+"),
			mine("Zoom Out", #selector(smaller), "-"),
		])
		menu("Window", [
			usual("Minimize", #selector(NSWindow.performMiniaturize), "m"),
			mine("kira", #selector(openWindow)),
		])
		return main
	}
}

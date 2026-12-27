import AppKit
import KiraDesktop
import WebKit

/// The workspace's own page in a window: held to its address, and given the few abilities (Bridge.swift).
@MainActor final class Pages: NSObject {
	let view: WKWebView
	private let address: Address
	private var notices: Notices?
	private var saved: SavedPages?
	/// The sign-in ran out on the way to this page.
	var signInAsked: (_ wanted: URL?) -> Void = { _ in }
	var unreachable: (_ why: String, _ wanted: URL?) -> Void = { _, _ in }
	var arrived: () -> Void = {}

	private var watching: NSKeyValueObservation?
	private var saving: Task<Void, Never>?
	private var wanted: URL?
	/// Windows a page opened: a design being presented, say.
	private var others: [NSWindow] = []

	init(
		address: Address, notices: Notices?, allowed: String, saved: SavedPages, store: WKWebsiteDataStore
	) {
		self.address = address
		self.notices = notices
		self.saved = saved
		let configuration = WKWebViewConfiguration()
		configuration.websiteDataStore = store
		// a page goes on while its window is closed: that is when its notices are for
		configuration.preferences.inactiveSchedulingPolicy = .none
		configuration.applicationNameForUserAgent = "Version/18.0 Safari/605.1.15 KiraDesktop"
		view = WKWebView(frame: .zero, configuration: configuration)
		super.init()
		give(allowed)
		configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: Bridge.name)
		view.navigationDelegate = self
		view.uiDelegate = self
		view.allowsBackForwardNavigationGestures = true
		watching = view.observe(\.url) { [weak self] _, _ in
			MainActor.assumeIsolated { self?.saveSoon() }
		}
		notices?.told = { [weak self] id, what in self?.tell(id, what) }
	}

	func close() {
		watching?.invalidate()
		watching = nil
		saving?.cancel()
		saving = nil
		saved = nil
		notices?.told = { _, _ in }
		notices = nil
		view.configuration.userContentController.removeScriptMessageHandler(forName: Bridge.name)
		func stop(_ web: WKWebView) {
			web.navigationDelegate = nil
			web.uiDelegate = nil
			web.stopLoading()
		}
		stop(view)
		for window in others {
			if let web = window.contentView as? WKWebView { stop(web) }
			window.close()
		}
		others.removeAll()
	}

	private func give(_ allowed: String) {
		let to = view.configuration.userContentController
		to.removeAllUserScripts()
		to.addUserScript(
			WKUserScript(
				source: Bridge.script(allowed: allowed), injectionTime: .atDocumentStart, forMainFrameOnly: true))
	}

	/// Opens a page: in the app as it stands when it is up, as a press on a link does.
	func open(_ page: URL) {
		guard address.holds(page) else { return }
		guard let now = view.url, address.holds(now), !view.isLoading else {
			load(page)
			return
		}
		view.callAsyncJavaScript(
			"const a = document.createElement('a'); a.href = to; document.body.append(a); a.click(); a.remove()",
			arguments: ["to": page.absoluteString], in: nil, in: .defaultClient
		) { [weak self] done in
			if case .failure = done { self?.load(page) }
		}
	}

	func load(_ page: URL) {
		wanted = page
		view.load(URLRequest(url: page))
	}

	enum Door {
		case at(Address)
		/// The workspace cannot tell: it runs on this computer, or at an address of its own.
		case unnamed
		case unreachable
	}

	/// Where the workspace's door is, as its own server says.
	func door() async -> Door {
		guard let now = view.url, address.holds(now),
			let said = try? await view.callAsyncJavaScript(
				"return (await (await fetch('/api/door')).json()).url ?? ''", arguments: [:], in: nil,
				contentWorld: .defaultClient) as? String
		else { return .unreachable }
		return Address(said).map(Door.at) ?? .unnamed
	}

	private func tell(_ id: String, _ what: String) {
		if what == "click" { NSApp.activate() }
		view.callAsyncJavaScript(
			"window[told]?.(id, what)", arguments: ["told": Bridge.told, "id": id, "what": what], in: nil,
			in: .page)
	}

	// MARK: keeping what is read

	/// A page is kept once it has been open long enough to be drawn.
	private func saveSoon() {
		saving?.cancel()
		saving = Task { [weak self] in
			try? await Task.sleep(for: .seconds(5))
			if !Task.isCancelled { await self?.save() }
		}
	}

	func save() async {
		guard let url = view.url, address.holds(url), !view.isLoading, let path = SavedPages.path(of: url)
		else { return }
		let html =
			try? await view.callAsyncJavaScript(
				SavedPages.copying, arguments: [:], in: nil, contentWorld: .defaultClient) as? String
		// The copy can finish after a move to another page or a sign-out.
		guard let saved, let html, !Task.isCancelled, view.url == url else { return }
		let title = (view.title ?? "").replacing(" · kira", with: "")
		try? saved.keep(SavedPage(path: path, title: title.isEmpty ? path : title, at: .now), html: html)
	}
}

extension Pages: WKScriptMessageHandlerWithReply {
	func userContentController(
		_ controller: WKUserContentController, didReceive message: WKScriptMessage
	) async -> (Any?, String?) {
		let from = message.frameInfo.securityOrigin
		let origin = Address.origin(scheme: from.protocol, host: from.host, port: from.port)
		guard
			let notices, let asked = Bridge.ability(
				message.body, from: origin, isWindow: message.frameInfo.isMainFrame, approved: address)
		else { return (nil, "refused") }
		switch asked {
		case .askNotices:
			let allowed = await notices.ask()
			give(allowed)
			return (allowed, nil)
		case .notice(let id, let title, let body):
			do { try await notices.show(id: id, title: title, body: body) } catch {
				return (nil, "not shown")
			}
		case .closeNotice(let id): notices.close(id: id)
		case .badge(let count): notices.badge(count)
		}
		return (nil, nil)
	}
}

extension Pages: WKNavigationDelegate {
	func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction) async
		-> WKNavigationActionPolicy
	{
		guard let url = action.request.url else { return .cancel }
		let isWindow = action.targetFrame?.isMainFrame ?? true
		if action.shouldPerformDownload { return ownFile(url) ? .download : .cancel }
		switch address.going(to: url, isWindow: isWindow) {
		case .here: return .allow
		case .signIn: signInAsked(wanted ?? web.url)
		case .outside: NSWorkspace.shared.open(url)
		case .refused: break
		}
		return .cancel
	}

	/// A file of the workspace's, or one its page made.
	private func ownFile(_ url: URL) -> Bool {
		address.holds(url) || url.scheme == "data"
			|| url.absoluteString.hasPrefix("blob:\(address.origin)/")
	}

	func webView(_ web: WKWebView, decidePolicyFor answer: WKNavigationResponse) async
		-> WKNavigationResponsePolicy
	{ answer.canShowMIMEType ? .allow : .download }

	func webView(_ web: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
		download.delegate = self
	}
	func webView(_ web: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
		download.delegate = self
	}

	func webView(_ web: WKWebView, didFinish navigation: WKNavigation!) {
		guard web === view else { return }
		wanted = nil
		arrived()
		saveSoon()
	}

	func webView(
		_ web: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error
	) {
		let failed = error as NSError
		// a page given up for another, or one the window was not let go to
		guard web === view, failed.domain == NSURLErrorDomain, failed.code != NSURLErrorCancelled
		else { return }
		unreachable(error.localizedDescription, wanted ?? web.url)
	}

	func webViewWebContentProcessDidTerminate(_ web: WKWebView) { web.reload() }
}

extension Pages: WKDownloadDelegate {
	func download(
		_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename name: String
	) async -> URL? {
		// a name is only ever a name: never a path out of the folder
		let plain = URL(filePath: "/").appending(path: name).lastPathComponent
		let file = URL.downloadsDirectory.appending(path: plain.isEmpty || plain == "/" ? "Download" : plain)
		let ending = file.pathExtension.isEmpty ? "" : ".\(file.pathExtension)"
		let stem = file.deletingPathExtension().lastPathComponent
		return (0...999).lazy
			.map { URL.downloadsDirectory.appending(path: $0 == 0 ? file.lastPathComponent : "\(stem) \($0)\(ending)") }
			.first { !FileManager.default.fileExists(atPath: $0.path) }
	}
}

extension Pages: WKUIDelegate {
	func webView(
		_ web: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
		windowFeatures: WKWindowFeatures
	) -> WKWebView? {
		guard let url = action.request.url, address.going(to: url, isWindow: true) == .here else {
			if let url = action.request.url, address.going(to: url, isWindow: true) == .outside {
				NSWorkspace.shared.open(url)
			}
			return nil
		}
		let opened = WKWebView(frame: .zero, configuration: configuration)
		opened.navigationDelegate = self
		opened.uiDelegate = self
		let window = NSWindow(
			contentRect: NSRect(x: 0, y: 0, width: 1100, height: 760),
			styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
		window.isReleasedWhenClosed = false
		window.title = "kira"
		window.contentView = opened
		window.center()
		window.makeKeyAndOrderFront(nil)
		others = others.filter(\.isVisible) + [window]
		return opened
	}

	func webViewDidClose(_ web: WKWebView) { others.first { $0.contentView === web }?.close() }

	func webView(
		_ web: WKWebView, runOpenPanelWith asked: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo
	) async -> [URL]? {
		let panel = NSOpenPanel()
		panel.allowsMultipleSelection = asked.allowsMultipleSelection
		panel.canChooseDirectories = asked.allowsDirectories
		return await panel.begin() == .OK ? panel.urls : nil
	}

	func webView(
		_ web: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin,
		initiatedBy frame: WKFrameInfo, type: WKMediaCaptureType
	) async -> WKPermissionDecision {
		let from = Address.origin(scheme: origin.protocol, host: origin.host, port: origin.port)
		return from == address.origin && frame.isMainFrame ? .prompt : .deny
	}

	func webView(
		_ web: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo
	) async {
		let alert = NSAlert()
		alert.messageText = message
		alert.runModal()
	}

	func webView(
		_ web: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
		initiatedByFrame frame: WKFrameInfo
	) async -> Bool {
		let alert = NSAlert()
		alert.messageText = message
		alert.addButton(withTitle: "OK")
		alert.addButton(withTitle: "Cancel")
		return alert.runModal() == .alertFirstButtonReturn
	}
}

import AppKit
import KiraDesktop
import Testing
import WebKit

@testable import Kira

@MainActor @Suite struct PagesTests {
	private let address = Address("https://kira.invalid")!
	private let saved = SavedPages(in: URL.temporaryDirectory.appending(path: "kira-pages-\(UUID())"))

	private func open(_ path: String) async throws -> Pages {
		_ = NSApplication.shared
		let pages = Pages(
			address: address, notices: nil, allowed: "denied", saved: saved, store: .nonPersistent())
		let doc = try #require(address.page(path))
		pages.view.loadHTMLString("<title>Doc</title><p>\(path)</p>", baseURL: doc)
		try await wait { !pages.view.isLoading && pages.view.url == doc }
		return pages
	}

	private func wait(_ test: () -> Bool) async throws {
		let end = Date.now.addingTimeInterval(15)
		while !test(), .now < end { try await Task.sleep(for: .milliseconds(20)) }
		try #require(test())
	}

	@Test func closesWindowsAndCancelsScheduledCopyOnSignOut() async throws {
		defer { try? saved.forget() }
		let pages = try await open("/doc/one")
		defer { pages.close() }
		_ = try await pages.view.evaluateJavaScript("""
			const link = document.createElement("a")
			link.href = "/doc/other"
			link.target = "_blank"
			document.body.append(link)
			link.click()
			""")
		func child() -> NSWindow? {
			NSApp.windows.first { ($0.contentView as? WKWebView)?.uiDelegate === pages }
		}
		try await wait { child() != nil }
		let opened = try #require(child())
		#expect(opened.isVisible)
		pages.close()
		pages.close()
		try saved.forget()
		#expect(!opened.isVisible)

		let next = try await open("/doc/two")
		defer { next.close() }
		try await wait { saved.all().contains { $0.path == "/doc/two" } }
		#expect(saved.all().map(\.path) == ["/doc/two"])
	}

	@Test func discardsACopyStillReadingImagesWhenSignedOut() async throws {
		defer { try? saved.forget() }
		let pages = try await open("/doc/one")
		defer { pages.close() }
		_ = try await pages.view.callAsyncJavaScript("""
			const image = document.createElement("img")
			image.src = URL.createObjectURL(new Blob(["image"]))
			document.body.append(image)
			window.fetch = async () => {
				document.title = "Copying"
				await new Promise(resolve => window.finish = resolve)
				return new Response("image")
			}
			""", arguments: [:], in: nil, contentWorld: .defaultClient)
		let saving = Task { await pages.save() }
		try await wait { pages.view.title == "Copying" }
		pages.close()
		try saved.forget()
		_ = try await pages.view.callAsyncJavaScript(
			"window.finish()", arguments: [:], in: nil, contentWorld: .defaultClient)
		await saving.value
		#expect(saved.all().isEmpty)
	}
}

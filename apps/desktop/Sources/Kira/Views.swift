import KiraDesktop
import SwiftUI
import WebKit

/// The first thing a person sees: which workspace this is.
struct AddressView: View {
	@State var typed = ""
	@State private var wrong = false
	let chosen: (Address) -> Void

	var body: some View {
		Plain(title: "Open your workspace") {
			Text("Paste the address you open kira at in your browser.").foregroundStyle(.secondary)
			TextField("https://kira.example.com", text: $typed)
				.textFieldStyle(.roundedBorder).accessibilityLabel("Workspace address")
				.onSubmit(go)
			if wrong {
				Text("That isn't a workspace's address. It starts with https://.").foregroundStyle(.red)
			}
			Button("Continue", action: go).keyboardShortcut(.defaultAction).disabled(typed.isEmpty)
		}
	}

	private func go() {
		if let address = Address(typed) { chosen(address) } else { wrong = true }
	}
}

struct SignInView: View {
	let host: String
	let waiting: Bool
	let why: String?
	let start: () -> Void

	var body: some View {
		Plain(title: waiting ? "Continue in your browser" : "Sign in to kira") {
			Text(
				waiting
					? "Sign in there and say yes, and it comes back here."
					: "Your browser opens \(host), where you sign in as you always do."
			).foregroundStyle(.secondary)
			if let why { Text(why).foregroundStyle(.red) }
			Button(waiting ? "Open it again" : "Sign in with your browser", action: start)
				.keyboardShortcut(.defaultAction)
		}
	}
}

private struct Plain<Inside: View>: View {
	let title: String
	@ViewBuilder let inside: Inside

	var body: some View {
		VStack(alignment: .leading, spacing: 14) {
			Text(title).font(.title2.weight(.semibold))
			inside
		}
		.frame(width: 380, alignment: .leading)
		.frame(maxWidth: .infinity, maxHeight: .infinity)
	}
}

/// What was read before, for while there is no connection.
struct SavedView: View {
	let saved: SavedPages
	/// Why the workspace is not shown; nil when the person asked for these themselves.
	let why: String?
	let again: () -> Void
	@State private var open: SavedPage?

	var body: some View {
		let pages = saved.all()
		VStack(spacing: 0) {
			HStack(spacing: 12) {
				Image(systemName: "lock").accessibilityHidden(true)
				VStack(alignment: .leading, spacing: 2) {
					Text(open.map(said) ?? why ?? "Pages kept on this Mac").fontWeight(.medium)
					Text("Saved copies are for reading. They can't be edited until the connection returns.")
						.foregroundStyle(.secondary)
				}
				Spacer()
				Button(why == nil ? "Back to kira" : "Try again", action: again)
			}
			.padding(12)
			Divider()
			if pages.isEmpty {
				ContentUnavailableView(
					"Nothing saved yet", systemImage: "tray",
					description: Text("Docs, designs, issues and conversations you open are kept here to read."))
			} else {
				NavigationSplitView {
					List(pages, selection: Binding(get: { open?.id }, set: { id in open = pages.first { $0.id == id } })) { page in
						VStack(alignment: .leading) {
							Text(page.title).lineLimit(1)
							Text(page.at, format: .relative(presentation: .named)).font(.caption)
								.foregroundStyle(.secondary)
						}
					}
				} detail: {
					if let open, let html = saved.html(of: open) {
						SavedPageView(html: html).id(open.id)
					} else {
						Text("Pick a page to read").foregroundStyle(.secondary)
					}
				}
			}
		}
	}

	private func said(_ page: SavedPage) -> String {
		"\(page.title), as it was \(page.at.formatted(.relative(presentation: .named)))"
	}
}

/// A saved page, drawn with no script, no storage and nothing of the app's: it asks for nothing.
private struct SavedPageView: NSViewRepresentable {
	let html: String

	func makeCoordinator() -> Still { Still() }

	func makeNSView(context: Context) -> WKWebView {
		let configuration = WKWebViewConfiguration()
		configuration.websiteDataStore = .nonPersistent()
		configuration.defaultWebpagePreferences.allowsContentJavaScript = false
		let view = WKWebView(frame: .zero, configuration: configuration)
		view.navigationDelegate = context.coordinator
		view.loadHTMLString(html, baseURL: nil)
		return view
	}

	func updateNSView(_ view: WKWebView, context: Context) {}

	/// Its links lead nowhere: there is no connection to follow them over.
	final class Still: NSObject, WKNavigationDelegate {
		func webView(_ view: WKWebView, decidePolicyFor going: WKNavigationAction) async
			-> WKNavigationActionPolicy
		{ going.navigationType == .other ? .allow : .cancel }
	}
}

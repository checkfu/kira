import Foundation

/// The workspace a person approved: one origin, and the only one this app gives anything to.
public struct Address: Equatable, Sendable {
	/// "https://kira.example.com", with a port only where it is not the usual one.
	public let origin: String
	public let host: String
	/// A kira running on this computer: it has no sign-in in front of it.
	public let isLocal: Bool

	private static let loopback: Set<String> = ["localhost", "127.0.0.1", "[::1]", "::1"]

	/// Reads what a person typed or pasted: a bare host means https, and a path is dropped. Plain http
	/// is taken only for this computer itself.
	public init?(_ typed: String) {
		let text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
		let whole = text.contains("://") ? text : "https://\(text)"
		guard let url = URL(string: whole), let origin = Address.origin(of: url), let host = url.host(),
			url.user() == nil, url.password() == nil
		else { return nil }
		let local = Address.loopback.contains(host.lowercased())
		guard url.scheme?.lowercased() == "https" || local, local || host.contains(".") else { return nil }
		self.origin = origin
		self.host = host.lowercased()
		self.isLocal = local && url.scheme?.lowercased() == "http"
	}

	/// A URL's origin as a browser writes it; nil for anything that is not http or https.
	public static func origin(of url: URL) -> String? {
		guard let scheme = url.scheme?.lowercased(), let host = url.host()?.lowercased(), !host.isEmpty
		else { return nil }
		return origin(scheme: scheme, host: host, port: url.port ?? 0)
	}

	/// The same from the parts a web view gives, where port 0 is the scheme's usual one.
	public static func origin(scheme: String, host: String, port: Int) -> String? {
		let usual = ["https": 443, "http": 80]
		guard let standard = usual[scheme.lowercased()], !host.isEmpty else { return nil }
		let name = host.contains(":") && !host.hasPrefix("[") ? "[\(host)]" : host
		let shown = port == 0 || port == standard ? "" : ":\(port)"
		return "\(scheme.lowercased())://\(name.lowercased())\(shown)"
	}

	public func holds(_ url: URL) -> Bool { Address.origin(of: url) == origin }

	/// A page of this workspace's: only ever its own address with a path after it.
	public func page(_ path: String) -> URL? {
		guard path.hasPrefix("/"), !path.hasPrefix("//"), !path.contains("\\"),
			let url = URL(string: origin + path), holds(url)
		else { return nil }
		return url
	}
}

/// Where a link or a move of the page goes.
public enum Going: Equatable, Sendable {
	/// In the window.
	case here
	/// The sign-in ran out: the page is being sent to it, and it is done in the person's browser.
	case signIn
	/// To the person's own browser or mail program.
	case outside
	case refused
}

extension Address {
	/// Cloudflare Access's own sign-in pages, for a workspace behind it.
	static func isSignIn(_ url: URL) -> Bool {
		url.scheme?.lowercased() == "https"
			&& url.host()?.lowercased().hasSuffix(".cloudflareaccess.com") == true
	}

	/// What to do with a page the window is asked for. Inside a page, a frame is under the page's own
	/// policy, so only the window's page itself is held to the address.
	public func going(to url: URL, isWindow: Bool) -> Going {
		if holds(url) { return .here }
		let scheme = url.scheme?.lowercased() ?? ""
		if !isWindow { return ["https", "about", "blob", "data"].contains(scheme) ? .here : .refused }
		if Address.isSignIn(url) { return isLocal ? .refused : .signIn }
		return ["https", "http", "mailto"].contains(scheme) ? .outside : .refused
	}

	/// The page a link names: this workspace's own address, or "kira://open/issue/KIR-1". A kira:// link
	/// carries a path and never an address, so nobody's link can take the app to another one.
	public func opening(_ link: URL) -> URL? {
		if holds(link) { return link }
		guard link.scheme?.lowercased() == "kira", link.host()?.lowercased() == "open" else { return nil }
		let query = link.query(percentEncoded: true).map { "?\($0)" } ?? ""
		let hash = link.fragment(percentEncoded: true).map { "#\($0)" } ?? ""
		let path = link.path(percentEncoded: true)
		return page((path.isEmpty ? "/" : path) + query + hash)
	}
}

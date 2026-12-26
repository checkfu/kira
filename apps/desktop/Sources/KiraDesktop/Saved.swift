import CryptoKit
import Foundation

/// A page read before, kept on this computer to read while there is no connection.
public struct SavedPage: Codable, Equatable, Sendable, Identifiable {
	public let path: String
	public let title: String
	public let at: Date
	public init(path: String, title: String, at: Date) {
		self.path = path
		self.title = title
		self.at = at
	}
	/// Its file's name, made from the path: a path is never a file name of its own.
	public var id: String {
		SHA256.hash(data: Data(path.utf8)).map { String(format: "%02x", $0) }.joined()
	}
}

/// The pages kept: docs, designs, whiteboards, issues and conversations a person opened, newest first.
/// Only this account can read them, and they go with the sign-in they were read under.
public struct SavedPages: Sendable {
	public static let most = 60
	/// One page's most: a larger one is not kept, rather than kept in part.
	public static let heaviest = 20_000_000

	private let folder: URL
	private var list: URL { folder.appending(path: "pages.json") }

	public init(in folder: URL) { self.folder = folder }

	private static let kept = ["issue", "doc", "row", "table", "design", "whiteboard", "chat", "code", "dashboard"]
	private static let notRecords: Set<String> = [
		"/chat/threads", "/code/new", "/code/machines", "/code/reviews", "/code/pulls",
	]

	/// The path to keep a page under, or nil for one that is a list, a form or a setting.
	public static func path(of url: URL) -> String? {
		let path = url.path(percentEncoded: true)
		let parts = path.split(separator: "/")
		if parts.count == 3, parts[0] == "bots", ["chats", "groups"].contains(parts[1]) { return path }
		// an issue's address may go on with its title, which can change
		if parts.count >= 2, parts[0] == "issue" { return "/issue/\(parts[1])" }
		guard parts.count == 2, kept.contains(String(parts[0])), !notRecords.contains(path) else { return nil }
		return path
	}

	public func all() -> [SavedPage] {
		index().filter { !Self.notRecords.contains($0.path) }
	}

	private func index() -> [SavedPage] {
		let read = JSONDecoder()
		return (try? read.decode([SavedPage].self, from: Data(contentsOf: list))) ?? []
	}

	public func html(of page: SavedPage) -> String? {
		try? String(contentsOf: file(page), encoding: .utf8)
	}

	private func file(_ page: SavedPage) -> URL { folder.appending(path: "\(page.id).html") }

	public func keep(_ page: SavedPage, html: String) throws {
		let bytes = Data(html.utf8)
		guard bytes.count <= SavedPages.heaviest else { return }
		let files = FileManager.default
		try files.createDirectory(
			at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
		// the page before the list that names it, and off the list before its file goes
		try write(bytes, to: file(page))
		let pages = [page] + index().filter { $0.path != page.path }
		try write(JSONEncoder().encode(Array(pages.prefix(SavedPages.most))), to: list)
		for gone in pages.dropFirst(SavedPages.most) { try? files.removeItem(at: file(gone)) }
	}

	private func write(_ bytes: Data, to file: URL) throws {
		try bytes.write(to: file, options: .atomic)
		try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
	}

	public func forget() throws {
		if FileManager.default.fileExists(atPath: folder.path) {
			try FileManager.default.removeItem(at: folder)
		}
	}

	/// Run in the page: the page as it stands, as one document that needs nothing else and runs nothing.
	public static let copying = """
		const css = [...document.styleSheets].flatMap((sheet) => {
			try { return [...sheet.cssRules].filter((rule) => !(rule instanceof CSSFontFaceRule)).map((rule) => rule.cssText) } catch { return [] }
		}).join("\\n")
		const page = document.documentElement.cloneNode(true)
		const live = [...document.documentElement.querySelectorAll("img, canvas, input, textarea")]
		const still = [...page.querySelectorAll("img, canvas, input, textarea")]
		const asData = (blob) => new Promise((done, fail) => {
			const reader = new FileReader()
			reader.onload = () => done(reader.result)
			reader.onerror = fail
			reader.readAsDataURL(blob)
		})
		for (const [at, from] of live.entries()) {
			const to = still[at]
			if (from instanceof HTMLCanvasElement) {
				const picture = document.createElement("img")
				try { picture.src = from.toDataURL() } catch {}
				picture.setAttribute("style", from.getAttribute("style") ?? "")
				picture.className = from.className
				picture.width = from.clientWidth
				picture.height = from.clientHeight
				to.replaceWith(picture)
			} else if (from instanceof HTMLImageElement) {
				to.removeAttribute("srcset")
				try {
					const own = new URL(from.currentSrc || from.src, location.href)
					if (own.origin === location.origin || own.protocol === "blob:") {
						to.src = await asData(await (await fetch(own)).blob())
					}
				} catch {}
			} else if (from instanceof HTMLTextAreaElement) {
				to.textContent = from.value
				to.setAttribute("readonly", "")
			} else {
				to.setAttribute("value", from.type === "password" ? "" : from.value)
				to.setAttribute("readonly", "")
			}
		}
		for (const each of page.querySelectorAll("script, link, style, iframe, object, embed, base, meta[http-equiv]")) each.remove()
		for (const each of page.querySelectorAll("*")) {
			each.removeAttribute("contenteditable")
			for (const { name } of [...each.attributes]) if (name.startsWith("on")) each.removeAttribute(name)
		}
		const head = page.querySelector("head")
		const policy = document.createElement("meta")
		policy.setAttribute("http-equiv", "Content-Security-Policy")
		policy.setAttribute("content", "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:")
		const style = document.createElement("style")
		style.textContent = css
		const charset = document.createElement("meta")
		charset.setAttribute("charset", "utf-8")
		head.prepend(charset, policy)
		head.append(style)
		return "<!doctype html>" + page.outerHTML
		"""
}

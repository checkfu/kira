import Foundation
import Testing

@testable import KiraDesktop

@Suite struct SavedTests {
	private let folder = FileManager.default.temporaryDirectory.appending(path: "kira-saved-\(UUID())")

	@Test func keepsRecordsAndNotListsOrSettings() {
		func path(_ page: String) -> String? {
			SavedPages.path(of: URL(string: "https://kira.example.com\(page)")!)
		}
		#expect(path("/doc/d1?x=1#h") == "/doc/d1")
		#expect(path("/issue/KIR-1/fix-the-login") == "/issue/KIR-1")
		#expect(path("/bots/chats/c1") == "/bots/chats/c1")
		for list in ["/", "/docs", "/chat", "/chat/threads", "/code/new", "/code/pulls", "/settings/members", "/design/d/play/f"] {
			#expect(path(list) == nil, "\(list)")
		}
	}

	@Test func leavesOldPullRequestListsOutOfTheReader() throws {
		defer { try? FileManager.default.removeItem(at: folder) }
		let saved = SavedPages(in: folder)
		let record = SavedPage(path: "/code/s1", title: "Fix login", at: .now)
		try saved.keep(record, html: "<p>Fix login</p>")
		let list = SavedPage(path: "/code/pulls", title: "Pull requests", at: .now)
		try JSONEncoder().encode([list, record]).write(to: folder.appending(path: "pages.json"))
		#expect(saved.all().map(\.path) == [record.path])
	}

	@Test func keepsTheNewestForThisAccountAlone() throws {
		defer { try? FileManager.default.removeItem(at: folder) }
		let saved = SavedPages(in: folder)
		for n in 0...SavedPages.most {
			try saved.keep(
				SavedPage(path: "/doc/\(n)", title: "Doc \(n)", at: Date(timeIntervalSince1970: Double(n))),
				html: "<p>\(n)</p>")
		}
		let again = SavedPage(path: "/doc/5", title: "Renamed", at: .now)
		try saved.keep(again, html: "<p>new</p>")
		let all = saved.all()
		#expect(all.count == SavedPages.most)
		#expect(all.first?.title == "Renamed")
		#expect(all.filter { $0.path == "/doc/5" }.count == 1)
		#expect(saved.html(of: again) == "<p>new</p>")
		// the oldest is gone, its file with it
		#expect(saved.html(of: SavedPage(path: "/doc/0", title: "", at: .now)) == nil)
		#expect(try FileManager.default.contentsOfDirectory(atPath: folder.path).count == SavedPages.most + 1)
		func mode(_ path: String) throws -> Int? {
			try FileManager.default.attributesOfItem(atPath: path)[.posixPermissions] as? Int
		}
		#expect(try mode(folder.path) == 0o700)
		#expect(try mode(folder.appending(path: "\(again.id).html").path) == 0o600)
		try saved.forget()
		#expect(saved.all().isEmpty && !FileManager.default.fileExists(atPath: folder.path))
	}

	@Test func leavesOutAPageTooHeavyToKeep() throws {
		let saved = SavedPages(in: folder)
		try saved.keep(
			SavedPage(path: "/doc/big", title: "", at: .now),
			html: String(repeating: "x", count: SavedPages.heaviest + 1))
		#expect(saved.all().isEmpty)
	}
}

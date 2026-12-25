import Foundation
import KiraDesktop
import WebKit

/// What the app keeps between runs. `KIRA_DESKTOP_PROFILE` names a second set beside a person's own, for
/// trying a build without touching theirs.
@MainActor struct Kept {
	private let profile = ProcessInfo.processInfo.environment["KIRA_DESKTOP_PROFILE"].flatMap {
		$0.isEmpty ? nil : $0
	}
	private let store: UserDefaults

	init() {
		store = profile.flatMap { UserDefaults(suiteName: "dev.checkfu.kira.\($0)") } ?? .standard
	}

	var address: Address? {
		get { store.string(forKey: "address").flatMap(Address.init) }
		nonmutating set { store.set(newValue?.origin, forKey: "address") }
	}
	/// The connector's door, where the workspace cannot name it and the person did.
	var door: Address? {
		get { store.string(forKey: "door").flatMap(Address.init) }
		nonmutating set { store.set(newValue?.origin, forKey: "door") }
	}
	/// Whose sign-in the window has, to know when it becomes someone else's.
	var person: String? {
		get { store.string(forKey: "person") }
		nonmutating set { store.set(newValue, forKey: "person") }
	}
	/// Where sessions start on this computer.
	var folder: URL {
		get {
			store.string(forKey: "folder").map { URL(filePath: $0, directoryHint: .isDirectory) }
				?? FileManager.default.homeDirectoryForCurrentUser
		}
		nonmutating set { store.set(newValue.path, forKey: "folder") }
	}
	var shortcutOff: Bool {
		get { store.bool(forKey: "shortcutOff") }
		nonmutating set { store.set(newValue, forKey: "shortcutOff") }
	}

	/// What the window's place on the screen is kept as.
	var frame: String { profile.map { "kira-\($0)" } ?? "kira" }

	var saved: SavedPages {
		SavedPages(
			in: URL.applicationSupportDirectory.appending(
				path: "Kira\(profile.map { "-\($0)" } ?? "")/Saved", directoryHint: .isDirectory))
	}

	/// The page's own storage and sign-in, kept as a browser keeps them.
	var pages: WKWebsiteDataStore {
		guard profile != nil else { return .default() }
		let known = store.string(forKey: "pages").flatMap(UUID.init) ?? UUID()
		store.set(known.uuidString, forKey: "pages")
		return WKWebsiteDataStore(forIdentifier: known)
	}
}

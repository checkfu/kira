import Foundation

/// How the connector stands, as the menu bar says it.
public enum Standing: Equatable, Sendable {
	case off
	case starting
	/// It waits for the person's yes in their browser.
	case asking
	case connected
	/// The line went, and it dials again by itself.
	case retrying(String)
	/// It ended by itself, and why.
	case ended(String)
	/// Its sign-in is over: starting it signs in anew.
	case signedOut

	public var isRunning: Bool {
		switch self {
		case .off, .ended, .signedOut: false
		default: true
		}
	}

	public var words: String {
		switch self {
		case .off: "Connector is off"
		case .starting: "Connector is starting"
		case .asking: "Say yes in your browser to connect"
		case .connected: "Connected: sessions can run here"
		case .retrying: "Connector is trying again"
		case .ended: "Connector stopped"
		case .signedOut: "This Mac's connection to kira ended"
		}
	}

	public var why: String? {
		switch self {
		case .retrying(let why), .ended(let why): why
		default: nil
		}
	}
}

/// What the connector's own words mean (apps/connector/src/main.ts, SignIn.ts and Holding.ts). It is the
/// same program a terminal runs, so it is read as a person would read it there.
public enum Heard: Equatable, Sendable {
	/// The page to say yes on.
	case page(URL)
	case connected
	case trouble(String)
	/// Its sign-in is over: only signing in again helps.
	case signedOut
	case nothing
}

/// The connector's own words the app acts on; a test holds them to its source.
enum Said {
	static let connected = "Connected to "
	static let signedOut = "This machine was disconnected from kira, or its sign-in ended."
}

public func heard(_ line: String, onError: Bool, door: Address) -> Heard {
	let words = line.trimmingCharacters(in: .whitespaces)
	if words.isEmpty { return .nothing }
	if onError { return words.contains(Said.signedOut) ? .signedOut : .trouble(words) }
	if words.hasPrefix("\(Said.connected)\(door.origin).") { return .connected }
	// the browser is sent to the door this app asked for and nowhere else
	if words.hasPrefix("http"), let url = URL(string: words), door.holds(url) { return .page(url) }
	return .nothing
}

/// As SignIn.ts resolves it in the connector. A relative path, even one starting with ~, is in its folder.
public func connectorConfig(in environment: [String: String], folder: URL) -> URL {
	func directory(_ path: String) -> URL {
		if path.hasPrefix("/") { return URL(filePath: path, directoryHint: .isDirectory).standardized }
		return folder.appending(path: path).standardized
	}
	if let own = environment["KIRA_CONFIG_DIR"] { return directory(own) }
	let home = environment["HOME"].flatMap { $0.isEmpty ? nil : directory($0) }
		?? FileManager.default.homeDirectoryForCurrentUser
	return home.appending(path: ".config/kira", directoryHint: .isDirectory)
}

/// How to start it: with the sign-in it kept from before when that is for this door, or by signing in.
public func connectorWords(door: Address, folder: String, keptFor: String?) -> [String] {
	keptFor == door.origin
		? ["run", "--dir", folder]
		: ["connect", door.origin, "--dir", folder]
}

/// The door the connector's kept sign-in is for (`machine.json`). Nothing else in that file is read.
public func keptDoor(in file: Data) -> String? {
	struct Kept: Decodable { let door: String }
	return (try? JSONDecoder().decode(Kept.self, from: file))?.door
}

/// Text in whole lines, however it arrives.
public struct Lines: Sendable {
	private var rest = Data()
	public init() {}
	public mutating func take(_ more: Data) -> [String] {
		rest.append(more)
		var whole: [String] = []
		while let end = rest.firstIndex(of: 10) {
			whole.append(String(decoding: rest[rest.startIndex..<end], as: UTF8.self))
			rest = Data(rest[(end + 1)...])
		}
		return whole
	}
}

/// A shell's environment as `env -0` writes it after `mark`: what a login shell prints before is its own.
public func environment(in output: Data, after mark: String) -> [String: String]? {
	guard let at = output.range(of: Data(mark.utf8)) else { return nil }
	var found: [String: String] = [:]
	for entry in output[at.upperBound...].split(separator: 0) {
		let text = String(decoding: entry, as: UTF8.self)
		guard let equals = text.firstIndex(of: "="), equals != text.startIndex else { continue }
		found[String(text[..<equals])] = String(text[text.index(after: equals)...])
	}
	return found["PATH"] == nil ? nil : found
}

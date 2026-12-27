import Foundation
import Testing

@testable import KiraDesktop

private let door = Address("https://kira-door.example.com")!

@Suite struct ConnectorTests {
	@Test func readsWhatTheConnectorSays() {
		#expect(
			heard("Connected to https://kira-door.example.com. Sessions start in /Users/ada.", onError: false, door: door)
				== .connected)
		#expect(
			heard("  https://kira-door.example.com/authorize?x=1", onError: false, door: door)
				== .page(URL(string: "https://kira-door.example.com/authorize?x=1")!))
		// never a page of anyone else's, whatever printed it
		#expect(heard("  https://elsewhere.example/authorize", onError: false, door: door) == .nothing)
		#expect(heard("  file:///etc/passwd", onError: false, door: door) == .nothing)
		#expect(heard("The line to kira closed (1006).", onError: true, door: door) == .trouble("The line to kira closed (1006)."))
		#expect(heard("Open this in a browser and say yes:", onError: false, door: door) == .nothing)
	}

	@Test func knowsASignInThatIsOver() {
		#expect(
			heard("\(Said.signedOut) To reconnect, run bun connector", onError: true, door: door) == .signedOut)
		#expect(!Standing.signedOut.isRunning)
	}

	/// The connector is written in another language: its words are held to these here.
	@Test func readsTheConnectorsWordsAsItsSourceHasThem() throws {
		let source = URL(filePath: #filePath).deletingLastPathComponent()
			.appending(path: "../../../connector/src").standardized
		let files = try FileManager.default.contentsOfDirectory(at: source, includingPropertiesForKeys: nil)
		let all = try files.filter { $0.pathExtension == "ts" }
			.map { try String(contentsOf: $0, encoding: .utf8) }.joined()
		#expect(all.contains("`\(Said.connected)${"))
		#expect(all.contains(Said.signedOut))
	}

	@Test func signsInOnlyWhereItsKeptSignInIsForAnotherDoor() {
		#expect(connectorWords(door: door, folder: "/w", keptFor: door.origin) == ["run", "--dir", "/w"])
		for kept in [nil, "https://other.example.com"] {
			#expect(
				connectorWords(door: door, folder: "/w", keptFor: kept)
					== ["connect", door.origin, "--dir", "/w"])
		}
		#expect(keptDoor(in: Data(#"{"door":"https://a.example.com","access":"x"}"#.utf8)) == "https://a.example.com")
		#expect(keptDoor(in: Data("not json".utf8)) == nil)
	}

	@Test func resolvesTheConnectorsProfileInItsOwnEnvironmentAndFolder() {
		let root = URL.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
		let folder = root.appending(path: "work", directoryHint: .isDirectory)
		let home = root.appending(path: "home", directoryHint: .isDirectory)
		func profile(_ override: String?) -> String {
			var environment = ["HOME": home.path]
			environment["KIRA_CONFIG_DIR"] = override
			return connectorConfig(in: environment, folder: folder).path
		}
		#expect(profile(nil) == home.appending(path: ".config/kira").path)
		#expect(profile(root.path) == root.path)
		#expect(profile("\(root.path)/missing/../home") == home.path)
		#expect(profile("../home") == home.path)
		#expect(profile("work profile") == folder.appending(path: "work profile").path)
		#expect(profile("~/.config") == folder.appending(path: "~/.config").path)
		#expect(profile("") == folder.path)
	}

	@Test func readsLinesHoweverTheyArrive() {
		var lines = Lines()
		#expect(lines.take(Data("one\ntw".utf8)) == ["one"])
		#expect(lines.take(Data("o\nthree".utf8)) == ["two"])
		#expect(lines.take(Data("\n\n".utf8)) == ["three", ""])
	}

	@Test func takesTheShellsEnvironmentAndNotWhatItsProfilePrints() {
		let output = Data("Welcome!\nPATH=wrong\u{0}MARK\u{0}PATH=/opt/bin:/bin\u{0}A=b=c\nd\u{0}=x\u{0}".utf8)
		#expect(environment(in: output, after: "MARK") == ["PATH": "/opt/bin:/bin", "A": "b=c\nd"])
		#expect(environment(in: Data("PATH=/bin\u{0}".utf8), after: "MARK") == nil)
		#expect(environment(in: Data("MARKHOME=/x\u{0}".utf8), after: "MARK") == nil)
	}
}

import CryptoKit
import Foundation
import Testing

@testable import KiraDesktop

/// An answer the workspace's own code wrote (apps/app/test/DesktopSignIn.test.ts), all of it made up.
private struct Example: Decodable {
	let privateKey, state, origin, sealed, token: String

	static func read() throws -> Example {
		let file = try #require(Bundle.module.url(forResource: "sign-in", withExtension: "json"))
		return try JSONDecoder().decode(Example.self, from: Data(contentsOf: file))
	}
	func asked(origin other: String? = nil, state said: String? = nil) throws -> SignIn {
		SignIn(
			to: try #require(Address(other ?? origin)), state: said ?? state,
			key: try .init(rawRepresentation: #require(data(base64url: privateKey))))
	}
	func back(state said: String? = nil) -> URL {
		URL(string: "kira://signed-in?state=\(said ?? state)&sealed=\(sealed)")!
	}
}

@Suite struct SignInTests {
	@Test func opensWhatTheWorkspaceSealed() throws {
		let example = try Example.read()
		#expect(try example.asked().answer(in: example.back()) == .signedIn(token: example.token))
	}

	@Test func takesNoAnswerButItsOwn() throws {
		let example = try Example.read()
		// to another question, for another key, from another workspace, and one that was changed
		#expect(try example.asked().answer(in: example.back(state: "another")) == .notOurs)
		let another = SignIn(
			to: try #require(Address(example.origin)), state: example.state, key: .init())
		#expect(another.answer(in: example.back()) == .notOurs)
		#expect(
			try example.asked(origin: "https://other.example.com").answer(in: example.back()) == .notOurs)
		let changed = URL(string: example.back().absoluteString.dropLast(2) + "AA")!
		#expect(try example.asked().answer(in: changed) == .notOurs)
		#expect(try example.asked().answer(in: URL(string: "https://signed-in?state=\(example.state)")!) == .notOurs)
	}

	@Test func knowsANo() throws {
		let example = try Example.read()
		#expect(
			try example.asked().answer(in: URL(string: "kira://signed-in?state=\(example.state)")!) == .declined)
	}

	@Test func asksOnTheApprovedAddressWithANewKeyEachTime() throws {
		let kira = try #require(Address("https://kira.example.com"))
		let first = try #require(SignIn(to: kira).page), second = try #require(SignIn(to: kira).page)
		#expect(kira.holds(first))
		#expect(first != second)
		// as the page checks them: 65 bytes, and at least 16
		let said = try #require(URLComponents(url: first, resolvingAgainstBaseURL: false)?.queryItems)
		#expect(said.first { $0.name == "key" }?.value?.count == 87)
		#expect((said.first { $0.name == "state" }?.value?.count ?? 0) >= 22)
	}

	@Test func readsWhoseATokenIsAndHowLongItLasts() {
		let body = base64url(Data(#"{"email":"Ada@Example.com","exp":1800000000}"#.utf8))
		#expect(
			TokenSays("head.\(body).sign")
				== TokenSays(email: "ada@example.com", ends: Date(timeIntervalSince1970: 1_800_000_000)))
		#expect(TokenSays("made.up.token") == nil)
	}
}

extension TokenSays {
	init(email: String?, ends: Date) {
		self = TokenSays(
			"h.\(base64url(Data(#"{"email":"\#(email ?? "")","exp":\#(ends.timeIntervalSince1970)}"#.utf8))).s")!
	}
}

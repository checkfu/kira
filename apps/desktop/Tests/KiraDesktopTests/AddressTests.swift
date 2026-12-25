import Foundation
import Testing

@testable import KiraDesktop

@Suite struct AddressTests {
	@Test func readsWhatAPersonTypes() {
		#expect(Address(" kira.example.com ")?.origin == "https://kira.example.com")
		#expect(Address("https://Kira.Example.com/issue/KIR-1?x=1")?.origin == "https://kira.example.com")
		#expect(Address("https://kira.example.com:443")?.origin == "https://kira.example.com")
		#expect(Address("http://localhost:1337")?.isLocal == true)
	}

	@Test("refuses what is no workspace's address", arguments: [
		"", "kira", "http://kira.example.com", "ftp://kira.example.com", "javascript:alert(1)",
		"https://me:secret@kira.example.com", "file:///etc/passwd",
	])
	func refuses(typed: String) { #expect(Address(typed) == nil) }

	@Test func keepsTheWindowOnItsAddress() throws {
		let kira = try #require(Address("https://kira.example.com"))
		func going(_ url: String, window: Bool = true) -> Going {
			kira.going(to: URL(string: url)!, isWindow: window)
		}
		#expect(going("https://kira.example.com/docs") == .here)
		#expect(going("https://elsewhere.example/") == .outside)
		#expect(going("https://team.cloudflareaccess.com/cdn-cgi/access/login/x") == .signIn)
		#expect(going("https://cloudflareaccess.com.elsewhere.example/") == .outside)
		#expect(going("file:///etc/passwd") == .refused)
		#expect(going("javascript:alert(1)") == .refused)
		#expect(going("ssh://host") == .refused)
		#expect(going("https://video.example/embed", window: false) == .here)
		#expect(going("file:///etc/passwd", window: false) == .refused)
	}

	@Test func opensLinksOnItsOwnAddressAlone() throws {
		let kira = try #require(Address("https://kira.example.com"))
		func opening(_ link: String) -> String? {
			URL(string: link).flatMap(kira.opening)?.absoluteString
		}
		#expect(opening("kira://open/issue/KIR-1?a=1#c") == "https://kira.example.com/issue/KIR-1?a=1#c")
		#expect(opening("kira://open") == "https://kira.example.com/")
		#expect(opening("https://kira.example.com/doc/d1") == "https://kira.example.com/doc/d1")
		#expect(opening("https://elsewhere.example/doc/d1") == nil)
		#expect(opening("kira://open//elsewhere.example/x") == nil)
		#expect(opening("kira://elsewhere/issue/KIR-1") == nil)
		#expect(opening("kira://signed-in?state=x") == nil)
	}
}

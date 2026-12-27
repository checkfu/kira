import AppKit
import Testing

@testable import Kira

@MainActor @Suite struct ShortcutTests {
	@Test func retriesAfterTheShortcutBecomesAvailable() throws {
		_ = NSApplication.shared
		let first = Shortcut()
		let second = Shortcut()
		defer {
			first.off()
			second.off()
		}

		first.on {}
		try #require(first.isOn)
		second.on {}
		#expect(!second.isOn)
		first.off()
		#expect(!first.isOn)
		second.on {}
		#expect(second.isOn)
		second.off()
		#expect(!second.isOn)
	}
}

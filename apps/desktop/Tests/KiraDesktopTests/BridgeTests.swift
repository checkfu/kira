import Foundation
import JavaScriptCore
import Testing

@testable import KiraDesktop

private let kira = Address("https://kira.example.com")!

@Suite struct BridgeTests {
	private let notice: [String: Any] = ["do": "notice", "id": "n1", "title": "Ada", "body": "Hello"]

	@Test("refuses a page from any other address", arguments: [
		"https://elsewhere.example", "http://kira.example.com", "https://kira.example.com:8443",
		"https://kira.example.com.elsewhere.example", "https://sub.kira.example.com", "null", "",
	])
	func otherAddress(origin: String) {
		#expect(Bridge.ability(notice, from: origin, isWindow: true, approved: kira) == nil)
	}

	@Test func takesTheApprovedAddressesOwnPage() {
		#expect(
			Bridge.ability(notice, from: kira.origin, isWindow: true, approved: kira)
				== .notice(id: "n1", title: "Ada", body: "Hello"))
		#expect(
			Bridge.ability(["do": "badge", "count": 3], from: kira.origin, isWindow: true, approved: kira)
				== .badge(3))
	}

	@Test func refusesAFrameInsideIt() {
		#expect(Bridge.ability(notice, from: kira.origin, isWindow: false, approved: kira) == nil)
	}

	@Test func refusesEveryPageBeforeAnAddressIsApproved() {
		#expect(Bridge.ability(notice, from: kira.origin, isWindow: true, approved: nil) == nil)
	}

	@Test func knowsNothingButItsFewAbilities() {
		for said: Any in [
			["do": "startConnector"], ["do": "open", "path": "/"], ["do": "badge", "count": -1],
			["do": "notice", "title": "No id"], "notice", ["count": 3],
		] as [Any] {
			#expect(Bridge.ability(said, from: kira.origin, isWindow: true, approved: kira) == nil)
		}
	}

	/// The page's side, run as a browser would run it, with stand-ins for what a page has.
	@Test func givesThePageTheBrowsersOwnCalls() throws {
		let page = try #require(JSContext())
		page.evaluateScript("""
			var said = [], window = this, navigator = {}
			var crypto = { randomUUID: () => "made" }
			window.webkit = { messageHandlers: { kira: { postMessage: (m) => { said.push(m); return Promise.resolve("granted") } } } }
			class Event { constructor(type) { this.type = type } }
			class EventTarget {
				constructor() { this.heard = {} }
				addEventListener(type, does) { (this.heard[type] ??= []).push(does) }
				dispatchEvent(event) { for (const does of this.heard[event.type] ?? []) does(event) }
			}
			""")
		page.evaluateScript(Bridge.script(allowed: "granted"))
		page.evaluateScript("""
			var heard = []
			const one = new Notification("Ada", { body: "Hello", tag: "t1" })
			one.addEventListener("click", () => heard.push("click"))
			one.onclose = () => heard.push("close")
			window.__kiraNoticeTold("t1", "click")
			one.close()
			one.close()
			navigator.setAppBadge(4)
			navigator.clearAppBadge()
			""")
		#expect(page.exception == nil)
		#expect(page.evaluateScript("Notification.permission").toString() == "granted")
		#expect(page.evaluateScript("heard.join()").toString() == "click,close")
		#expect(
			page.evaluateScript("said.map((m) => m.do + (m.count ?? '')).join()").toString()
				== "notice,closeNotice,badge4,badge0")
		#expect(page.evaluateScript("window.__kiraNoticeTold('t1', 'click')").toBool() == false)
	}
}

import Foundation

/// All that a page may ask of this computer, and nothing else: to say something as a notice, to take
/// it back, and to put a number on the app's icon. The connector is not among them: a page can neither
/// start it nor read about it.
public enum Ability: Equatable, Sendable {
	case askNotices
	case notice(id: String, title: String, body: String)
	case closeNotice(id: String)
	case badge(Int)
}

public enum Bridge {
	public static let name = "kira"

	/// What a message asks for, or nil when it is refused: from any address but the approved one, from
	/// a frame inside a page, or in words that are not one of the abilities'.
	public static func ability(
		_ body: Any, from origin: String?, isWindow: Bool, approved: Address?
	) -> Ability? {
		guard let approved, isWindow, origin == approved.origin,
			let said = body as? [String: Any], let what = said["do"] as? String
		else { return nil }
		let id = (said["id"] as? String).flatMap { $0.isEmpty || $0.count > 200 ? nil : $0 }
		switch what {
		case "askNotices": return .askNotices
		case "notice":
			guard let id, let title = said["title"] as? String, let body = said["body"] as? String
			else { return nil }
			return .notice(id: id, title: String(title.prefix(200)), body: String(body.prefix(1000)))
		case "closeNotice": return id.map(Ability.closeNotice)
		case "badge":
			guard let count = said["count"] as? Int, count >= 0 else { return nil }
			return .badge(min(count, 9999))
		default: return nil
		}
	}

	/// Gives the page the browser's own calls for these, which a web view lacks: `Notification` and the
	/// icon's badge. The pages use them as they do in any browser, and know nothing of this app.
	///
	/// `allowed` is what the person answered before: "granted", "denied" or "default".
	public static func script(allowed: String) -> String {
		"""
		(() => {
			const ask = (said) => window.webkit.messageHandlers.\(name).postMessage(said)
			const shown = new Map()
			let allowed = \(quoted(allowed))
			class Notification extends EventTarget {
				static get permission() { return allowed }
				static async requestPermission(told) {
					allowed = await ask({ do: "askNotices" })
					told?.(allowed)
					return allowed
				}
				constructor(title, { body = "", tag = "" } = {}) {
					super()
					this.title = String(title)
					this.body = String(body)
					this.tag = String(tag)
					this.id = this.tag === "" ? crypto.randomUUID() : this.tag
					for (const what of ["click", "close", "error"]) {
						this["on" + what] = null
						this.addEventListener(what, (event) => this["on" + what]?.(event))
					}
					// one with the same tag takes the other's place
					shown.get(this.id)?.dispatchEvent(new Event("close"))
					shown.set(this.id, this)
					ask({ do: "notice", id: this.id, title: this.title, body: this.body }).catch(() =>
						this.dispatchEvent(new Event("error")),
					)
				}
				close() {
					if (shown.get(this.id) !== this) return
					shown.delete(this.id)
					ask({ do: "closeNotice", id: this.id }).catch(() => {})
					this.dispatchEvent(new Event("close"))
				}
			}
			const badge = (count) => ask({ do: "badge", count }).then(() => undefined)
			const give = (to, what, value) =>
				Object.defineProperty(to, what, { value, configurable: true, writable: true })
			give(window, "Notification", Notification)
			give(navigator, "setAppBadge", (count = 1) => badge(count))
			give(navigator, "clearAppBadge", () => badge(0))
			// what the person did with a notice, told by the app
			give(window, "\(told)", (id, what) => {
				const notice = shown.get(id)
				if (notice === undefined) return false
				if (what === "close") shown.delete(id)
				notice.dispatchEvent(new Event(what))
				return true
			})
		})()
		"""
	}

	/// The page's own function for that.
	public static let told = "__kiraNoticeTold"

	static func quoted(_ text: String) -> String {
		(try? JSONEncoder().encode(text)).flatMap { String(data: $0, encoding: .utf8) } ?? "\"\""
	}
}

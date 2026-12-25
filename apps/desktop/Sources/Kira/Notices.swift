import AppKit
import KiraDesktop
@preconcurrency import UserNotifications

/// The computer's own notices and the number on the icon.
@MainActor final class Notices: NSObject, UNUserNotificationCenterDelegate {
	/// What the person did with one: "click" or "close".
	var told: (_ id: String, _ what: String) -> Void = { _, _ in }
	private let center = UNUserNotificationCenter.current()

	override init() {
		super.init()
		center.delegate = self
		center.setNotificationCategories([
			UNNotificationCategory(
				identifier: "page", actions: [], intentIdentifiers: [], options: [.customDismissAction])
		])
	}

	/// What the person allows now, in a browser's words.
	func allowed() async -> String {
		switch await center.notificationSettings().authorizationStatus {
		case .authorized, .provisional: "granted"
		case .denied: "denied"
		default: "default"
		}
	}

	func ask() async -> String {
		_ = try? await center.requestAuthorization(options: [.alert, .sound])
		return await allowed()
	}

	func show(id: String, title: String, body: String) async throws {
		let content = UNMutableNotificationContent()
		content.title = title
		content.body = body
		content.categoryIdentifier = "page"
		try await center.add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
	}

	func close(id: String) { center.removeDeliveredNotifications(withIdentifiers: [id]) }

	func badge(_ count: Int) { NSApp.dockTile.badgeLabel = count == 0 ? nil : String(count) }

	/// The page asks for one only when it means it to be seen.
	nonisolated func userNotificationCenter(
		_ center: UNUserNotificationCenter, willPresent notification: UNNotification
	) async -> UNNotificationPresentationOptions { [.banner, .list] }

	nonisolated func userNotificationCenter(
		_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse
	) async {
		let id = response.notification.request.identifier
		let what = response.actionIdentifier == UNNotificationDismissActionIdentifier ? "close" : "click"
		await MainActor.run { told(id, what) }
	}
}

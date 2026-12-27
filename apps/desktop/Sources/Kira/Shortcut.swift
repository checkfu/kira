import AppKit
import Carbon.HIToolbox

/// A key that answers from any program: Control, Option and K. The system hands over this one press and
/// no other, so it needs no leave to watch the keyboard.
@MainActor final class Shortcut {
	static let words = "⌃⌥K"
	private static var pressed: () -> Void = {}
	private var key: EventHotKeyRef?
	private var handler: EventHandlerRef?

	var isOn: Bool { key != nil }

	func on(_ does: @escaping () -> Void) {
		guard key == nil else { return }
		let status = RegisterEventHotKey(
			UInt32(kVK_ANSI_K), UInt32(controlKey | optionKey),
			EventHotKeyID(signature: OSType(0x4B49_5241), id: 1), GetEventDispatcherTarget(), 0, &key)
		guard status == noErr else { return }
		var kind = EventTypeSpec(
			eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
		let installed = InstallEventHandler(
			GetEventDispatcherTarget(),
			{ _, _, _ in
				MainActor.assumeIsolated { Shortcut.pressed() }
				return noErr
			}, 1, &kind, nil, &handler)
		guard installed == noErr else {
			off()
			return
		}
		Shortcut.pressed = does
	}

	func off() {
		if let key { UnregisterEventHotKey(key) }
		if let handler {
			RemoveEventHandler(handler)
			Shortcut.pressed = {}
		}
		(key, handler) = (nil, nil)
	}
}

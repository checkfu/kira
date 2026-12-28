import Foundation
import KiraDesktop
import Testing

@testable import Kira

@MainActor @Suite struct RunningTests {
	private let folder = URL.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
	private let door = Address("https://door.invalid")!

	private struct Hold {
		private let entered = AsyncStream<Void>.makeStream()
		private let released = AsyncStream<Void>.makeStream()

		func pause() async {
			entered.continuation.finish()
			for await _ in released.stream {}
		}

		func wait() async { for await _ in entered.stream {} }
		func resume() { released.continuation.finish() }
	}

	@Test func stoppedLookupCannotAskForADoorOrCancelTheNextStart() async {
		let first = Hold(), next = Hold()
		let running = Running()
		var asked = 0
		func start(_ hold: Hold) async {
			await running.start(folder: folder, lookup: {
				await hold.pause()
				return .unnamed
			}) { _ in
				asked += 1
				return nil
			}
		}
		let old = Task { await start(first) }
		await first.wait()
		#expect(running.standing == .starting)
		await running.stop()
		let fresh = Task { await start(next) }
		await next.wait()
		first.resume()
		await old.value
		#expect(asked == 0)
		#expect(running.standing == .starting)
		next.resume()
		await fresh.value
		#expect(asked == 1)
		#expect(running.standing == .off)
	}

	@Test func stoppedShellCannotLaunchDuringTheNextStart() async {
		let first = Hold(), next = Hold()
		var calls = 0
		// An attempt to launch the missing executable changes the standing to ended.
		let running = Running(program: folder.appending(path: "missing")) {
			calls += 1
			await (calls == 1 ? first : next).pause()
			return ["KIRA_CONFIG_DIR": folder.path]
		}
		let old = Task { await running.start(folder: folder, lookup: { .at(door) }, choose: { _ in door }) }
		await first.wait()
		await running.stop()
		let fresh = Task { await running.start(folder: folder, lookup: { .at(door) }, choose: { _ in door }) }
		await next.wait()
		first.resume()
		await old.value
		#expect(running.standing == .starting)
		await running.stop()
		next.resume()
		await fresh.value
		#expect(running.standing == .off)
	}
}

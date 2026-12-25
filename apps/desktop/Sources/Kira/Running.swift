import AppKit
import KiraDesktop

/// Runs the connector that comes with the app: the same program a terminal would, with the same sign-ins
/// and environment. It is started and stopped by the person, from the menu bar, and by nothing else.
@MainActor final class Running {
	private(set) var standing = Standing.off { didSet { if standing != oldValue { changed() } } }
	var changed: () -> Void = {}
	/// Its last words, to copy when something is wrong.
	private(set) var log: [String] = []

	private var process: Process?
	/// Whether there is one to wait for, whatever it last said.
	var isRunning: Bool { process != nil || standing.isRunning }
	private var stopping: [CheckedContinuation<Void, Never>] = []

	private static var program: URL? { Bundle.main.url(forAuxiliaryExecutable: "kira-connector") }

	private static var keptSignIn: URL {
		let own = ProcessInfo.processInfo.environment["KIRA_CONFIG_DIR"].map { URL(filePath: $0) }
		let usual = FileManager.default.homeDirectoryForCurrentUser.appending(path: ".config/kira")
		return (own ?? usual).appending(path: "machine.json")
	}

	func start(door: Address, folder: URL) async {
		guard !isRunning else { return }
		let mustSignIn = standing == .signedOut
		guard let program = Running.program else {
			standing = .ended("The connector is missing from this copy of the app. Install it again.")
			return
		}
		standing = .starting
		let environment = await Running.shellEnvironment()
		// stopped while its environment was read
		guard standing == .starting, process == nil else { return }
		let kept = mustSignIn ? nil : (try? Data(contentsOf: Running.keptSignIn)).flatMap(keptDoor)
		let run = Process()
		run.executableURL = program
		run.arguments = connectorWords(door: door, folder: folder.path, keptFor: kept)
		run.currentDirectoryURL = folder
		run.environment = environment
		run.standardInput = FileHandle.nullDevice
		read(from: run, { $0.standardOutput = $1 }, onError: false, door: door)
		read(from: run, { $0.standardError = $1 }, onError: true, door: door)
		run.terminationHandler = { ended in
			let status = ended.terminationStatus
			Task { @MainActor in self.ended(run: ended, status: status) }
		}
		do {
			try run.run()
			process = run
		} catch {
			standing = .ended(error.localizedDescription)
		}
	}

	private func read(
		from run: Process, _ give: (Process, Pipe) -> Void, onError: Bool, door: Address
	) {
		let pipe = Pipe()
		give(run, pipe)
		Task {
			var lines = Lines()
			for await more in Running.pieces(of: pipe.fileHandleForReading) {
				for line in lines.take(more) { self.hear(line, onError: onError, door: door, from: run) }
			}
		}
	}

	private nonisolated static func pieces(of file: FileHandle) -> AsyncStream<Data> {
		AsyncStream { told in
			file.readabilityHandler = { file in
				let more = file.availableData
				if more.isEmpty {
					file.readabilityHandler = nil
					told.finish()
				} else {
					told.yield(more)
				}
			}
		}
	}

	private func hear(_ line: String, onError: Bool, door: Address, from run: Process) {
		log = (log + [line]).suffix(500)
		guard process === run, standing.isRunning else { return }
		switch heard(line, onError: onError, door: door) {
		case .page(let page):
			standing = .asking
			NSWorkspace.shared.open(page)
		case .connected: standing = .connected
		case .trouble(let why): standing = .retrying(why)
		case .signedOut: standing = .signedOut
		case .nothing: break
		}
	}

	private func ended(run: Process, status: Int32) {
		guard process === run else { return }
		process = nil
		if standing == .signedOut, stopping.isEmpty { return }
		if stopping.isEmpty {
			standing = .ended(standing.why ?? log.last { !$0.isEmpty } ?? "It ended with \(status).")
		} else {
			standing = .off
		}
		for waiting in stopping { waiting.resume() }
		stopping = []
	}

	/// Asks it to end as Control-C in a terminal does, so what it runs is put away, and ends it after
	/// ten seconds if it has not.
	func stop() async {
		guard let run = process else {
			standing = .off
			return
		}
		run.interrupt()
		let id = run.processIdentifier
		Task {
			try? await Task.sleep(for: .seconds(10))
			if self.process === run { kill(id, SIGKILL) }
		}
		await withCheckedContinuation { stopping.append($0) }
	}

	/// What the person's own terminal would run it with. An app is started with next to nothing: neither
	/// where their coding tools are nor the variables a project's tool servers are read from.
	private nonisolated static func shellEnvironment() async -> [String: String] {
		let own = ProcessInfo.processInfo.environment
		let mark = "kira-\(UUID().uuidString)"
		let shell = Process()
		shell.executableURL = URL(filePath: own["SHELL"] ?? "/bin/zsh")
		shell.arguments = ["-ilc", "printf %s \(mark); /usr/bin/env -0"]
		shell.standardInput = FileHandle.nullDevice
		shell.standardError = FileHandle.nullDevice
		let pipe = Pipe()
		shell.standardOutput = pipe
		guard (try? shell.run()) != nil else { return own }
		let late = Task {
			try await Task.sleep(for: .seconds(8))
			shell.terminate()
		}
		var output = Data()
		for await more in pieces(of: pipe.fileHandleForReading) { output.append(more) }
		late.cancel()
		return environment(in: output, after: mark) ?? own
	}
}

import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import type * as HttpServer from "effect/http/HttpServer"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import * as Schedule from "effect/Schedule"
import * as Scope from "effect/Scope"
import { randomUUID } from "node:crypto"
import { homedir } from "node:os"
import { isAgreed } from "./Agreed.ts"
import { makeSessionBrowser } from "./Browser.ts"
import type { SessionBrowser } from "./Browser.ts"
import { BrowserError, startBrowser } from "./BrowserPipe.ts"
import { serveBrowsers } from "./BrowserTools.ts"
import { paths } from "./Paths.ts"
import { keptPath } from "./SignIn.ts"
import { showBrowser } from "./BrowserShow.ts"
import type { Broken, Channel } from "./DataLine.ts"
import type { AgentServer } from "./ToolServers.ts"

const { dirname, join } = paths

// The browser this machine gives an agent whose person asked for one. It is one already installed
// here, which its owner allowed (Allowing.ts); none is ever downloaded. It never opens the person's own
// profile: each session has an empty one, deleted as its agent ends.

export interface Browsers {
	/** Whether a session here can be given one. */
	readonly offered: Effect.Effect<boolean>
	/** The tool server a session's agent asks for its browser, or why it has none. All of it ends with the scope. */
	readonly server: (session: string) => Effect.Effect<AgentServer, BrowserError, Scope.Scope>
	/** Shows a session's browser on a channel, to its person alone: kira has checked who asks. */
	readonly show: (session: string, channel: Channel) => Effect.Effect<void, Broken>
}

const MAC_APPS = ["Google Chrome", "Chromium", "Microsoft Edge", "Brave Browser"]
const PROGRAMS = [
	"google-chrome-stable",
	"google-chrome",
	"chromium",
	"chromium-browser",
	"microsoft-edge-stable",
	"microsoft-edge",
	"brave-browser",
]

/** Where a browser may be on this computer, the first to be used first. */
const placesOf = (path: string): ReadonlyArray<string> =>
	process.platform === "darwin"
		? ["/Applications", join(homedir(), "Applications")].flatMap((folder) =>
				MAC_APPS.map((app) => join(folder, `${app}.app`, "Contents", "MacOS", app)),
			)
		: PROGRAMS.flatMap((program) =>
				path.split(":").flatMap((folder) => (folder === "" ? [] : [join(folder, program)])),
			)

const searched = () => process.env["PATH"] ?? ""

/** The browser installed here that agents would be given; undefined for none. */
export const findBrowser = Effect.gen(function* () {
	const files = yield* FileSystem.FileSystem
	for (const place of placesOf(searched())) {
		if (yield* Effect.orElseSucceed(files.exists(place), () => false)) {
			return place
		}
	}
	return undefined
})

const profilesPath = () => join(dirname(keptPath()), "browsers")

const isRunning = (pid: number) => {
	try {
		process.kill(pid, 0)
		return true
	} catch {
		return false
	}
}

/** Deletes a profile. A browser that is just going may still write in it, so it is tried again. */
const deleteProfile = (files: FileSystem.FileSystem, profile: string) =>
	files
		.remove(profile, { recursive: true, force: true })
		.pipe(
			Effect.retry({ times: 10, schedule: Schedule.spaced("300 millis") }),
			Effect.ignore({ log: true }),
		)

/** An empty profile, for as long as the scope lasts. */
const newProfile = Effect.gen(function* () {
	const files = yield* FileSystem.FileSystem
	// this program's number, for the next one to know what one that was cut off left
	const profile = join(profilesPath(), `${process.pid}-${randomUUID()}`)
	return yield* Effect.acquireRelease(
		Effect.as(files.makeDirectory(profile, { recursive: true, mode: 0o700 }), profile),
		() => deleteProfile(files, profile),
	)
}).pipe(
	Effect.mapError(() => new BrowserError({ message: "No profile could be made for the browser." })),
)

/**
 * Deletes the profiles of connectors that are gone: what was signed in to there goes with them. It runs
 * before this program makes any, so one under its own number is an earlier program's: in a container
 * each has the same.
 */
const sweep = Effect.gen(function* () {
	const files = yield* FileSystem.FileSystem
	const found = yield* Effect.orElseSucceed(
		files.readDirectory(profilesPath()),
		(): ReadonlyArray<string> => [],
	)
	yield* Effect.forEach(
		found,
		(name) => {
			const pid = Number(name.split("-")[0])
			return Number.isSafeInteger(pid) && pid > 0 && (pid === process.pid || !isRunning(pid))
				? deleteProfile(files, join(profilesPath(), name))
				: Effect.void
		},
		{ discard: true },
	)
})

export const makeBrowsers = <E>(options: {
	/** the browser agents would be given */
	readonly find: Effect.Effect<string | undefined, never, FileSystem.FileSystem>
	/** a server of this computer's own address, opened once a session needs it */
	readonly listen: Effect.Effect<HttpServer.HttpServer["Service"], E, Scope.Scope>
	/** how this program is started: the program, and what comes before its command */
	readonly itself: ReadonlyArray<string>
	/** whether this machine's owner lets kira type here (TerminalsSwitch.ts) */
	readonly mayType: Effect.Effect<boolean>
}): Effect.Effect<Browsers, never, FileSystem.FileSystem | ChildProcessSpawner | Scope.Scope> =>
	Effect.gen(function* () {
		const scope = yield* Effect.scope
		const files = yield* FileSystem.FileSystem
		const spawner = yield* ChildProcessSpawner
		yield* sweep
		/** each session's, while its agent runs here */
		const held = new Map<string, SessionBrowser>()
		const served = yield* Effect.cached(
			options.listen.pipe(
				Effect.flatMap(serveBrowsers),
				Effect.mapError(
					() => new BrowserError({ message: "No port could be opened here for its tools." }),
				),
				Scope.provide(scope),
			),
		)
		/** the one its owner allowed, if it is still the one that would be started */
		const allowed = Effect.gen(function* () {
			const program = yield* options.find
			if (program === undefined) {
				return yield* new BrowserError({ message: "no browser was found on this machine." })
			}
			return (yield* isAgreed("", { _tag: "Browser", program }))
				? program
				: yield* new BrowserError({
						message:
							"this machine's owner has not allowed it here. Run `bun connector setup` on it.",
					})
		}).pipe(Effect.provideService(FileSystem.FileSystem, files))
		return {
			offered: Effect.match(allowed, { onSuccess: () => true, onFailure: () => false }),
			server: (session) =>
				Effect.gen(function* () {
					const program = yield* allowed
					const door = yield* served
					const profile = yield* newProfile
					const browser = yield* Effect.acquireRelease(
						Effect.tap(
							makeSessionBrowser(
								Effect.provideService(startBrowser(program, profile), ChildProcessSpawner, spawner),
							),
							(made) => Effect.sync(() => held.set(session, made)),
						),
						(made) =>
							Effect.sync(() => {
								if (held.get(session) === made) {
									held.delete(session)
								}
							}),
					)
					return yield* door.serverFor(browser, options.itself)
				}).pipe(Effect.provideService(FileSystem.FileSystem, files)),
			show: (session, channel) =>
				showBrowser(
					Effect.sync(() => held.get(session)),
					options.mayType,
					channel,
				),
		}
	})

import * as Cloudflare from "@alchemy.run/cloudflare"
import { ACTOR_HEADER, SIGNED_OUT_HEADER } from "@kira/board/Handlers"
import { VOUCH_KEY } from "@kira/board/Vouching"
import { DATA_PATH } from "@kira/wire/DataLine"
import { PREVIEW_DOMAIN_KEY, PREVIEW_HEADER } from "@kira/board/PreviewNames"
import { MACHINE_HEADER } from "@kira/wire/Machine"
import * as Telemetry from "alchemy/Telemetry"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schedule from "effect/Schedule"
import * as Stream from "effect/Stream"
import { holderHeaders } from "./LineHolder.ts"
import { DATA_LINE_UP, LINE_HEADER, Machine, MACHINE_LINE, openHeaders } from "./Machine.ts"
import type { CodeFeedItem } from "@kira/board/CodeFeed"
import type { Mail } from "./AutomationMail.ts"
import { COMPATIBILITY_DATE } from "./CompatibilityDate.ts"
import { WORKER_LOGS } from "./WorkerLogs.ts"
import { saysTooMuch } from "./BodyCap.ts"
import { jsonLogs } from "./Logs.ts"
import { hostSettings, makeCheckfu } from "./Checkfu.ts"
import { GateUnanswered } from "./FileGate.ts"
import { feedKinds, makeFeedRoutes } from "./FeedRoutes.ts"
import { makeFileRoutes } from "./FileRoutes.ts"
import { makeGuestRoutes } from "./LinkRoutes.ts"
import { nameIn, UNCLAIMED } from "./MachineRoutes.ts"
import { makePageLines, pageLineOf } from "./PageLines.ts"
import { SCRIPT_BOTS_PATH } from "@kira/board/Connect"
import { KiraServer, SealingKeyText, StartingBackupText, VouchingText } from "./Server.ts"
import { makePreviewKeys } from "./PreviewKeys.ts"
import { makePreviews } from "./Previews.ts"
import { SEALING_KEY } from "./Sealing.ts"
import { STARTING_BACKUP_KEY } from "./StartingBackup.ts"
import { CONNECT_PATH, Files, MCP_PATH, pathOf, RPC_PATH, workspace } from "./Workspace.ts"

/** A machine's own lines, by the address its connector dials for each. */
const LINES = new Map([
	["/machine/socket", MACHINE_LINE],
	[DATA_PATH, DATA_LINE_UP],
])

const refused = (status: number, error: string) =>
	HttpServerResponse.jsonUnsafe({ error }, { status })

/**
 * The server: the one way in to the workspace object and to the machines'
 * objects. It has no public address. The app's worker and the door's worker
 * reach it, each after its own gate has named the caller in the request's
 * headers.
 *
 * Everything about the board goes to the workspace, which holds it. A line
 * to a machine is asked of the board first: a page's line (PageLines.ts) only for
 * its session's owner, a machine's own line only while its sign-in stands.
 * Then the line is handed to that machine's object, which passes bytes and
 * keeps none.
 */
export default KiraServer.make(
	Effect.gen(function* () {
		// said by the stack that deploys the server; the running Worker runs this too, and has none
		const vouching = yield* Effect.serviceOption(VouchingText)
		const starting = yield* Effect.serviceOption(StartingBackupText)
		const sealing = yield* Effect.serviceOption(SealingKeyText)
		return {
			main: import.meta.url,
			workersDev: false,
			compatibility: { date: COMPATIBILITY_DATE, flags: ["global_fetch_strictly_public"] },
			observability: WORKER_LOGS,
			// whom the deployment lets into the workspace without an invitation; the workspace reads
			// it as a setting (see Workspace.ts), and with none it lets in no one new
			env: {
				...(Option.isSome(sealing) ? { [SEALING_KEY]: sealing.value.key } : {}),
				...(Option.isSome(vouching) ? { [VOUCH_KEY]: vouching.value } : {}),
				...(Option.isSome(starting) && starting.value !== ""
					? { [STARTING_BACKUP_KEY]: starting.value }
					: {}),
			},
		}
	}),
	Effect.gen(function* () {
		const board = yield* workspace
		const machines = yield* Machine
		const bucket = yield* Cloudflare.R2.ReadWriteBucket(Files).pipe(
			Effect.provide(Cloudflare.R2.ReadWriteBucketBinding),
		)
		const asking = Effect.mapError((cause: unknown) => new GateUnanswered({ cause }))
		/** A file's bytes go between the bucket and the caller here; the workspace only says who may. */
		const files = makeFileRoutes(
			{
				reading: (id, caller) => board().fileReading(id, caller).pipe(asking),
				writing: (file, blob, caller) => board().fileWriting(file, blob, caller).pipe(asking),
				arrived: (id, whole) => board().fileArrived(id, whole).pipe(asking),
			},
			{
				put: (key, bytes, how) => bucket.put(key, bytes, how),
				get: (key, part) => bucket.get(key, part),
			},
			// for minutes after a deploy the workspace may still be the one from before it: it carries them
			({ cause }) =>
				Effect.logWarning(
					"files: the workspace could not be asked, so it answers itself",
					cause,
				).pipe(
					Effect.andThen(Effect.flatMap(HttpServerRequest, (request) => board().fetch(request))),
					Effect.orDie,
				),
		)
		/** The same for someone with a public link: the workspace says what the link shows. */
		const guests = makeGuestRoutes(
			{
				page: (secret) => board().guestPage(secret).pipe(Effect.orDie),
				mark: (secret) => board().guestMark(secret).pipe(Effect.orDie),
				file: (secret, id) => board().guestFile(secret, id).pipe(Effect.orDie),
			},
			(key) => bucket.get(key).pipe(Effect.orDie),
		)
		/**
		 * A feed, of a session or a bot's chat, is followed here, on the host's own stream: the
		 * workspace says who may and which run, and is told only of what the board keeps of it. The
		 * settings are read here as the workspace reads them: every setting a Worker's init reads is
		 * bound to the Worker, and the workspace's object is a part of this one. Without a host there
		 * is no feed, and the workspace says so in words.
		 */
		const settings = yield* Effect.orDie(hostSettings)
		const host = Option.isSome(settings) ? yield* makeCheckfu(settings.value) : undefined
		// an agent session that is not in a terminal says its own feed: the board keeps it, and
		// this follows it from there, a look a second, whether or not there is a host at all
		const follow: (
			run: string,
			after: number,
			thoughts: boolean,
			own: boolean,
		) => ReturnType<NonNullable<typeof host>["follow"]> = (run, after, thoughts, own) => {
			if (!run.startsWith("machine:")) {
				if (host === undefined) {
					return Stream.empty
				}
				return host.follow(run, after, thoughts)
			}
			const id = run.slice("machine:".length)
			let cursor = after
			return Stream.fromIterableEffect(
				Effect.gen(function* () {
					const events = yield* board().eventsOf(id, cursor, own)
					for (const event of events) {
						cursor = Math.max(cursor, event.seq)
					}
					const items: Array<CodeFeedItem> = events.map(
						(event) => ({ _tag: "Event", event }) satisfies CodeFeedItem,
					)
					// replies being written stream after what is already said; the finished
					// words arrive through said and clear their preview
					for (const preview of yield* board().previewsOf(id)) {
						items.push({ _tag: "Preview", id: preview.id, text: preview.text })
					}
					return items
				}).pipe(Effect.orDie),
			).pipe(Stream.repeat(Schedule.spaced("1 second")))
		}
		const feeds = makeFeedRoutes(
			feedKinds(
				{
					opening: (id, caller) => board().feedOpening(id, caller).pipe(asking),
					saw: (id, item) => board().feedSaw(id, item).pipe(asking),
					gone: (id) => board().feedGone(id).pipe(asking),
				},
				{
					opening: (id, caller) => board().botFeedOpening(id, caller).pipe(asking),
					saw: (id, item) => board().botFeedSaw(id, item).pipe(asking),
					gone: () => Effect.void,
				},
			),
			{ follow },
		)
		const previewDomain = yield* Effect.orDie(Config.option(Config.String(PREVIEW_DOMAIN_KEY)))
		const sealingKey = yield* Effect.orDie(Config.option(Config.Redacted(SEALING_KEY)))
		// with no domain to show an app at, nothing is shown, whatever is asked
		const previewKeys =
			Option.getOrElse(previewDomain, () => "") === ""
				? undefined
				: makePreviewKeys(Option.getOrUndefined(sealingKey))
		const reachLine = (machine: string) => machines.getByName(machine).reach().pipe(Effect.orDie)
		/** Hands a request to a machine's object, with what was let through here. */
		const handOn = (
			machine: string,
			headers: Readonly<Record<string, string>>,
			request: HttpServerRequest,
		) =>
			machines
				.getByName(machine)
				.fetch(request.modify({ headers: Headers.setAll(request.headers, headers) }))
				.pipe(Effect.orDie)
		/** A session's running app, for someone on another device: see Previews.ts. */
		const previews =
			previewKeys === undefined
				? undefined
				: makePreviews(
						previewKeys,
						(grant) => board().looks(grant).pipe(Effect.orDie),
						reachLine,
						(machine, open, request, grant) =>
							handOn(
								machine,
								{ ...openHeaders(open), ...holderHeaders({ _tag: "Looker", grant }) },
								request,
							),
					)
		const pageLines = makePageLines(
			(session, caller) => board().shellReach(session, caller).pipe(Effect.orDie),
			reachLine,
			handOn,
		)
		return {
			// an email to an automation, for the workspace to take or send back
			mailed: (mail: Mail) => board().mailed(mail).pipe(Effect.orDie),
			// whether an address is an automation's, before its message is read
			knows: (to: string) => board().knows(to).pipe(Effect.orDie),
			fetch: Effect.gen(function* () {
				const request = yield* HttpServerRequest
				// first of all: whatever its path, it is the app's, and nothing of kira's answers it
				const shown = Option.getOrUndefined(Headers.get(request.headers, PREVIEW_HEADER))
				if (shown !== undefined) {
					return previews === undefined
						? HttpServerResponse.text("Not Found", { status: 404 })
						: yield* previews(shown, request)
				}
				const path = pathOf(request.url)
				const caller = Option.getOrUndefined(Headers.get(request.headers, ACTOR_HEADER))
				const asked = pageLineOf(path)
				if (asked !== undefined) {
					return yield* pageLines(asked, request)
				}
				const dialed = LINES.get(path)
				if (dialed !== undefined) {
					const machine = Option.getOrUndefined(Headers.get(request.headers, MACHINE_HEADER))
					if (caller === undefined || machine === undefined) {
						return refused(401, "Signed out")
					}
					const admitted = yield* board()
						.admitMachine(machine, caller, nameIn(request.headers))
						.pipe(Effect.orDie)
					if (admitted === "unclaimed") {
						// no sign-in has ended: the door keeps its grant, so it connects once the workspace is started
						return HttpServerResponse.jsonUnsafe({ error: UNCLAIMED }, { status: 403 })
					}
					if (admitted === "ended") {
						// its sign-in has ended: the door's worker ends its grant on this answer
						return HttpServerResponse.jsonUnsafe(
							{ error: "This machine is no longer connected to kira" },
							{ status: 401, headers: { [SIGNED_OUT_HEADER]: "machine" } },
						)
					}
					const line = yield* machines
						.getByName(machine)
						.fetch(request.modify({ headers: Headers.set(request.headers, LINE_HEADER, dialed) }))
						.pipe(Effect.orDie)
					// its line is up: open pages read their machines again and see it
					if (line.status === 101 && dialed === MACHINE_LINE) {
						yield* board().lineOpened().pipe(Effect.orDie)
					}
					return line
				}
				const fed = feeds?.route(path, request.method) ?? Option.none()
				if (Option.isSome(fed)) {
					return yield* fed.value
				}
				const shared = guests.route(path, request.method)
				if (Option.isSome(shared)) {
					return yield* shared.value
				}
				const filed = files.route(path, request.method)
				if (Option.isSome(filed)) {
					return yield* filed.value
				}
				if ((path === RPC_PATH || path === MCP_PATH) && saysTooMuch(request)) {
					return HttpServerResponse.text("That is too large.", { status: 413 })
				}
				if (
					path.startsWith("/api/") ||
					path.startsWith("/machine/") ||
					path === MCP_PATH ||
					path === CONNECT_PATH ||
					path === SCRIPT_BOTS_PATH ||
					path.startsWith(`${SCRIPT_BOTS_PATH}/`)
				) {
					return yield* board().fetch(request).pipe(Effect.orDie)
				}
				return HttpServerResponse.text("Not Found", { status: 404 })
			}),
		}
		// spans go to Cloudflare's trace, and what is logged is JSON: here, and in the objects it holds
	}).pipe(Effect.provide([Cloudflare.Telemetry(), Telemetry.layer(jsonLogs)])),
)

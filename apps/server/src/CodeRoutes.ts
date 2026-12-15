import type { Board } from "@kira/board/Board"
import { COMMENTS_A_SESSION } from "@kira/board/CodeComments"
import { runIn } from "@kira/board/CodeSessions"
import type { CodeSession, EndedWhy } from "@kira/board/CodeSessions"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import * as Clock from "effect/Clock"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { Answered, askBoard } from "./Answered.ts"
import type { CodeFeedItem } from "@kira/board/CodeFeed"
import { CheckfuError, feedBody, hostSaid } from "./Checkfu.ts"
import { stand, standingAfter } from "./CodeRuns.ts"
import type { makeCheckfu, Picture } from "./Checkfu.ts"
import { MessagePictures, refusedMessage, UNREAD_MESSAGE } from "./MessagePictures.ts"
import { answeringFault } from "./Recover.ts"
import { fileChange, runGoing, TURN_GOING, workOf } from "./HostWork.ts"
import type { HostFile, HostRun } from "./HostWork.ts"
import { PLAN_TOOL } from "@kira/board/CodeFeed"
import { holdsSecret } from "@kira/board/MachineWords"
import type {
	FileRead,
	FilePatch,
	FilesFound,
	FolderRead,
	SessionWork,
} from "@kira/board/MachineWords"

/**
 * What Code asks of a run on Checkfu, which is not the board's to answer:
 *
 *   GET  /api/code/models?harness=pi       the models that harness can run → { models }
 *   GET  /api/code/environments            the host's environments → { environments: [{ id, name }] }
 *   GET  /api/code/vaults                  the host's vaults → { vaults: [{ id, name }] }
 *   GET  /api/code/sessions/:id/feed       the session's feed (server-sent events), after ?after=
 *   POST /api/code/sessions/:id/browser    a link to watch and use its agent's browser, its owner's alone → { url, expiresAt }
 *   POST /api/code/sessions/:id/messages   { text, pictures? }: pictures as for a bot's chat
 *   POST /api/code/sessions/:id/comments   { ids }: sends those comments on its changes to its agent
 *   POST /api/code/sessions/:id/interrupt
 *   POST /api/code/sessions/:id/end        ends its run on the host, for good
 *   GET  /api/code/sessions/:id/asks       what its turn waits on a yes for → { asks, owner, answerable }
 *   POST /api/code/sessions/:id/asks/:ask  { allow, why? }: its owner's answer to one
 *   GET  /api/code/sessions/:id/work       what its runs changed in its workspace → SessionWork
 *   GET  /api/code/sessions/:id/work/file?path=…   one file's change over the session → FilePatch
 *
 * A session is its owner's alone: anyone else's is not found. Starting a
 * session and starting it again are commands on the board (see CodeRuns).
 */

type Checkfu = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	| "models"
	| "environments"
	| "vaults"
	| "follow"
	| "message"
	| "interrupt"
	| "end"
	| "asks"
	| "confirm"
	| "runs"
	| "runDiff"
	| "workspaceFile"
	| "workspaceFolder"
	| "answerPlans"
	| "liveView"
	| "workspaceSearch"
>

// pictures only once its agent is running: a session's first words go with its start, as text
const MessageRequest = Schema.Struct({
	text: Schema.String.check(Schema.isMaxLength(16_000)),
	pictures: Schema.optional(MessagePictures),
	/** what the host does with it while the agent works; none, from a page that cannot say: as before */
	mode: Schema.optional(Schema.Literals(["steer", "queue"])),
})
const SESSION_ROUTE =
	/^\/api\/code\/sessions\/(code_[0-9a-z_]{1,190})\/(feed|messages|comments|interrupt|end|asks|work|browser)$/u
/** One thing a session's turn waits on: its id is the host's, as the host's events name it. */
/** What Kira says of a session whose turn waits on a yes. */
export const WAITS_ON_A_YES =
	"It waits on a yes first: allow or deny what it asks, then send your message."

/** What Kira says of a message the host could only queue: its release does not know how to steer. */
export const WAITED_ITS_TURN =
	"The agent service can't steer a turn yet, so your message waits for its turn to end."

/** What Kira says to someone who writes to a session the host no longer has. */
export const GONE_FROM_THE_HOST =
	"The agent service no longer has this session, so your message did not go. Carry on in a new session."

/** Browsing a hosted session's saved files: a folder, one file, or a search. */
const FILES_ROUTE =
	/^\/api\/code\/sessions\/(code_[0-9a-z_]{1,190})\/files(?:\/(content|search))?$/u
/** The most lines a search of a session's files answers with. */
const SEARCH_LINES = 50
/** The comments a person asks to send, as their page shows them. */
const CommentsRequest = Schema.Struct({
	ids: Schema.Array(Schema.String).check(Schema.isMaxLength(COMMENTS_A_SESSION)),
})

/**
 * The host answered that it did not take a message: nothing of it arrived. Any other failure (it did
 * not answer in time, it fell over, it was already taking the same one) leaves that unknown.
 */
const notTaken = (failed: Answered | CheckfuError): boolean =>
	failed instanceof Answered ||
	(failed.status >= 400 && failed.status < 500 && ![408, 409].includes(failed.status))

const WORK_FILE_ROUTE = /^\/api\/code\/sessions\/(code_[0-9a-z_]{1,190})\/work\/file$/u
const ASK_ROUTE = /^\/api\/code\/sessions\/(code_[0-9a-z_]{1,190})\/asks\/([0-9A-Za-z_-]{1,200})$/u
const AnswerRequest = Schema.Struct({
	allow: Schema.Boolean,
	/** for a no: what the agent is told, in its person's words */
	why: Schema.optional(Schema.String.check(Schema.isMaxLength(2000))),
})

/** A file of a session's workspace as the host read it now: its text (null when gone), or too large to read. */
type FileNow =
	| { readonly _tag: "Read"; readonly file: HostFile | null }
	| { readonly _tag: "Large" }

/** An answer read from the host for one page: kept by no cache. */
const unkept = (body: SessionWork | FilePatch | FolderRead | FileRead | FilesFound) =>
	HttpServerResponse.jsonUnsafe(body, { headers: { "cache-control": "private, no-store" } })

type Answer = Effect.Effect<
	HttpServerResponse.HttpServerResponse,
	Answered | CheckfuError,
	HttpServerRequest
>

/** Its run, once one is attached: messages and stops wait for it. */
const runOf = (session: CodeSession) => {
	const run = runIn(session.life)
	return run === null
		? Effect.fail(new Answered({ status: 409, message: "The session is still starting" }))
		: Effect.succeed(run)
}

/** The host's event that a run is over for good. */
const TERMINATED = "session.status_terminated"
/** How old an event may be and still say how a session stands now. */
const FRESH = 60_000

/**
 * A run's feed, with the board told when the host says the run is over: by
 * its event, or by no longer having the run. `told` runs after, so open pages
 * read their lists again. Whoever reads the feed, the board keeps it.
 */
export const keepingEnd =
	(board: Board, told: Effect.Effect<void> = Effect.void) =>
	<E extends { readonly _tag: string }, R>(id: string, feed: Stream.Stream<CodeFeedItem, E, R>) => {
		// the host's word that the run is over: it finished; a run the host no longer has failed
		const ended = (why: EndedWhy) =>
			Effect.flatMap(Clock.currentTimeMillis, (at) =>
				Effect.andThen(
					Effect.sync(() => board.code.finished(id, at, why)),
					told,
				),
			).pipe(
				Effect.catchCause((cause) => Effect.logWarning("Code: an ended run was not kept", cause)),
			)
		return feed.pipe(
			Stream.tap((item) => {
				if (item._tag !== "Event") {
					return Effect.void
				}
				if (item.event.type === TERMINATED) {
					return ended("finished")
				}
				// how its agent stands, kept as it is seen: rows say it without opening the session
				const standing = standingAfter(item.event)
				return standing === undefined
					? Effect.void
					: Effect.flatMap(Clock.currentTimeMillis, (at) =>
							// a page that opens replays the session from its start: only a readable time, new now, counts
							!(Date.parse(item.event.at) >= at - FRESH)
								? Effect.void
								: Effect.andThen(
										Effect.sync(() => stand(board, id, standing, at)),
										told,
									),
						)
			}),
			Stream.tapError((error) => (isGone(error) ? ended("failed") : Effect.void)),
		)
	}

/** The host no longer has the run. */
const isGone = (error: { readonly _tag: string }) =>
	error instanceof CheckfuError && (error.status === 404 || error.status === 410)

export const makeCodeRoutes = (
	board: Board,
	checkfu: Checkfu,
	told: Effect.Effect<void> = Effect.void,
) => {
	const kept = keepingEnd(board, told)
	/** The member calling: the gate named them, and the board knows them. */
	const caller = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = yield* Effect.mapError(
			Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
			() => new Answered({ status: 401, message: "Signed out" }),
		)
		const at = yield* Clock.currentTimeMillis
		return yield* askBoard(() => board.bots.admit(email, null, "screen", at))
	})
	const missing = new Answered({ status: 404, message: "No such session" })
	/** A session any member may read: nothing in a workspace is private between its members. */
	const shown = (id: string) =>
		Effect.flatMap(caller, () => {
			const session = board.code.get(id)
			return session === undefined ? Effect.fail(missing) : Effect.succeed(session)
		})
	/** The caller's own session: only its owner says more to it, or stops it. */
	const sessionOf = (id: string) =>
		Effect.flatMap(caller, (actor) => {
			const session = board.code.get(id)
			return session === undefined || session.owner !== actor.for
				? Effect.fail(missing)
				: Effect.succeed(session)
		})

	const models: Answer = Effect.gen(function* () {
		yield* caller
		return HttpServerResponse.jsonUnsafe({ models: yield* checkfu.models() })
	})
	// what a project may pick, for members: ids and names, read from the host each time
	const environments: Answer = Effect.gen(function* () {
		yield* caller
		return HttpServerResponse.jsonUnsafe({ environments: yield* checkfu.environments() })
	})
	const vaults: Answer = Effect.gen(function* () {
		yield* caller
		return HttpServerResponse.jsonUnsafe({ vaults: yield* checkfu.vaults() })
	})
	const feed = (id: string): Answer =>
		Effect.gen(function* () {
			const session = yield* shown(id)
			const run = runIn(session.life)
			// Nothing to follow: it has no run yet, or its run went away on the host, and asking
			// the host for it again would only be told so again.
			if (run === null || session.endedWhy === "failed") {
				return HttpServerResponse.stream(Stream.empty, { contentType: "text/event-stream" })
			}
			const request = yield* HttpServerRequest
			const after = Number(new URL(request.url, "http://kira").searchParams.get("after") ?? "0")
			return HttpServerResponse.stream(
				feedBody(
					`code: the feed of ${id}`,
					kept(
						id,
						checkfu.follow(run, Number.isSafeInteger(after) ? after : 0).pipe(
							// a call of the plan tool is answered as the feed sees it: the agent's turn goes on at once
							Stream.tap((item) =>
								item._tag === "Event" &&
								item.event.type === "agent.custom_tool_use" &&
								item.event.tool === PLAN_TOOL
									? Effect.ignore(checkfu.answerPlans(run))
									: Effect.void,
							),
						),
					),
				),
				{
					contentType: "text/event-stream",
					headers: { "cache-control": "no-cache, no-transform" },
				},
			)
		})
	/**
	 * Says something to a session's agent, under a name of its own where it may be sent again: the
	 * host takes one name once. SEEN: while its turn waits on a yes the host takes no message, and
	 * says so in a 409.
	 */
	const say = (
		id: string,
		run: string,
		text: string,
		pictures: ReadonlyArray<Picture> = [],
		once?: string,
		whileRunning?: "steer" | "queue",
	) =>
		checkfu.message(run, text, pictures, once, whileRunning).pipe(
			Effect.catchIf(isGone, () =>
				// a sleeping session is written to after the host let it go: it ended there, so it is kept
				// as ended, and its page offers a new session to carry on in
				Effect.gen(function* () {
					const at = yield* Clock.currentTimeMillis
					yield* askBoard(() => board.code.finished(id, at, "failed"))
					yield* told
					return yield* new Answered({ status: 410, message: GONE_FROM_THE_HOST })
				}),
			),
			Effect.mapError((failed) =>
				failed instanceof Answered
					? failed
					: hostSaid(failed)._tag === "AwaitsAction"
						? new Answered({ status: 409, message: WAITS_ON_A_YES })
						: failed,
			),
		)
	/**
	 * A link to watch and use the browser a session's agent drives, for its owner only: whoever
	 * holds it can act in that browser, which may be signed in as them. Asked for afresh each time,
	 * never kept, never logged, and never given to the agent.
	 */
	const browser = (id: string): Answer =>
		Effect.gen(function* () {
			const run = yield* Effect.flatMap(sessionOf(id), runOf)
			const view = yield* checkfu.liveView(run)
			return HttpServerResponse.jsonUnsafe(view, { headers: { "cache-control": "no-store" } })
		})
	const message = (id: string): Answer =>
		Effect.gen(function* () {
			const run = yield* Effect.flatMap(sessionOf(id), runOf)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(MessageRequest)),
				() => new Answered({ status: 400, message: UNREAD_MESSAGE }),
			)
			const pictures = body.pictures ?? []
			const refused = refusedMessage(body.text.trim(), pictures)
			if (refused !== undefined) {
				return yield* refused
			}
			const taken = yield* say(id, run, body.text, pictures, undefined, body.mode)
			// a host that could not steer queued it: the page says so
			return taken === "without"
				? HttpServerResponse.jsonUnsafe({ note: WAITED_ITS_TURN })
				: HttpServerResponse.empty({ status: 204 })
		})
	/**
	 * Its owner sends comments on its changes to its agent, as one message (as several, where they
	 * are longer than one may be). They are marked sent only once the host took them. A message whose
	 * end is not known keeps its name, and is sent again under it first: the host takes it once.
	 */
	const comments = (id: string): Answer =>
		Effect.gen(function* () {
			const run = yield* Effect.flatMap(sessionOf(id), runOf)
			const request = yield* HttpServerRequest
			const { ids } = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(CommentsRequest)),
				() => new Answered({ status: 400, message: "Say which comments to send" }),
			)
			const claim = Effect.gen(function* () {
				const name = `kira-comments-${(yield* (yield* SecureRandom.SecureRandom).ulid).toLowerCase()}`
				return yield* askBoard(() => board.codeComments.claim(id, ids, name))
			}).pipe(Effect.provide(SecureRandom.layerWebCrypto))
			let next = yield* claim
			while (next !== undefined) {
				const { batch, text } = next
				yield* say(id, run, text, [], batch).pipe(
					Effect.tapError((failed) =>
						notTaken(failed)
							? Effect.andThen(
									askBoard(() => board.codeComments.refused(batch)),
									told,
								)
							: told,
					),
				)
				const at = yield* Clock.currentTimeMillis
				yield* askBoard(() => board.codeComments.sent(batch, at))
				next = yield* claim
			}
			yield* told
			return HttpServerResponse.empty({ status: 204 })
		})
	/**
	 * Its owner stops its turn. Once the host has taken the stop the session rests, and the board
	 * keeps that now, as its owner's doing: a rest they brought about is not news to them, and the
	 * host saying the same a moment later changes nothing.
	 */
	const interrupt = (id: string): Answer =>
		Effect.gen(function* () {
			yield* checkfu.interrupt(yield* Effect.flatMap(sessionOf(id), runOf))
			const at = yield* Clock.currentTimeMillis
			yield* askBoard(() => stand(board, id, "idle", at, "owner"))
			yield* told
			return HttpServerResponse.empty({ status: 204 })
		})

	/**
	 * Its owner ends the run: the host archives it, and then the board keeps
	 * that it ended. Asked again it answers the same. A run the host has
	 * already put away is ended all the same.
	 */
	const end = (id: string): Answer =>
		Effect.gen(function* () {
			const session = yield* sessionOf(id)
			if (session.life._tag === "Ended") {
				return HttpServerResponse.empty({ status: 204 })
			}
			yield* checkfu.end(yield* runOf(session)).pipe(
				Effect.catchIf(
					(error) => isGone(error) || error.status === 409,
					() => Effect.void,
				),
			)
			const at = yield* Clock.currentTimeMillis
			yield* askBoard(() => board.code.finished(id, at, "stopped"))
			yield* told
			return HttpServerResponse.empty({ status: 204 })
		})

	/**
	 * What a session's turn waits on a yes for, as the host has it now: any member may read it, as
	 * they read its feed; only its owner answers. Nothing while it has no run, or once it ended.
	 */
	const asks = (id: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* caller
			const session = board.code.get(id)
			if (session === undefined) {
				return yield* missing
			}
			const run = runIn(session.life)
			const waiting = run === null || session.life._tag === "Ended" ? [] : yield* checkfu.asks(run)
			return HttpServerResponse.jsonUnsafe({
				asks: waiting,
				owner: session.owner,
				answerable: session.owner === actor.for,
			})
		})
	/**
	 * A session on the host, and its run there: any member may read what it changed, as they read
	 * its feed. One on a machine says what it changed from its machine; one with no run yet, nothing.
	 */
	const hostRunOf = (id: string) =>
		Effect.gen(function* () {
			yield* caller
			const session = board.code.get(id)
			if (session === undefined) {
				return yield* missing
			}
			if (session.machine !== null) {
				return yield* new Answered({
					status: 409,
					message: "A session on a machine says what it changed from its machine.",
				})
			}
			return runIn(session.life)
		})
	/** What each run of a session changed, oldest first: a run still going has saved nothing yet. */
	const diffsOf = (run: string, runs: ReadonlyArray<HostRun>) =>
		Effect.forEach(
			runs.filter((each) => !runGoing(each)),
			(each) => Effect.map(checkfu.runDiff(run, each.id), (diff) => ({ ...diff, run: each.id })),
			{ concurrency: 4 },
		)
	/**
	 * What a session's runs changed in its workspace, by its edit tool or its commands: each file
	 * once, over the whole session, read from the host now and kept nowhere.
	 */
	/** A path in a session's workspace, as the host takes it: absolute, in a sensible length. */
	const pathAsked = (request: HttpServerRequest, fallback: string | null) => {
		const asked = new URL(request.url, "http://kira").searchParams.get("path") ?? fallback
		return asked !== null && asked.startsWith("/") && asked.length <= 2000 && !asked.includes("\0")
			? Effect.succeed(asked)
			: Effect.fail(
					new Answered({ status: 400, message: "Give the path from the top: /src/app.ts" }),
				)
	}
	/**
	 * One folder of a hosted session's workspace as last saved, a page at a time. Any member may read
	 * it, as they read its feed; what is saved follows each command, so a sleeping session is read
	 * without waking it. A file whose name says it holds a secret is not listed.
	 */
	const folder = (id: string): Answer =>
		Effect.gen(function* () {
			const run = yield* hostRunOf(id)
			const request = yield* HttpServerRequest
			const path = yield* pathAsked(request, "/")
			const page = new URL(request.url, "http://kira").searchParams.get("page")
			const read = run === null ? Option.none() : yield* checkfu.workspaceFolder(run, path, page)
			if (Option.isNone(read)) {
				return unkept({ entries: [], next: null, hidden: 0, saved: false })
			}
			const shown = read.value.data.filter(
				(entry) => entry.type === "directory" || !holdsSecret(entry.path),
			)
			return unkept({
				entries: shown.map((entry) => ({
					kind: entry.type === "directory" ? "folder" : entry.type === "symlink" ? "link" : "file",
					name: entry.name,
					path: entry.path,
					size: entry.type === "directory" ? null : entry.size,
				})),
				next: read.value.next_page,
				hidden: read.value.data.length - shown.length,
				saved: true,
			})
		})
	/** One file of the saved workspace, to read: never a secret by its name, and none past the host's size. */
	const fileContent = (id: string): Answer =>
		Effect.gen(function* () {
			const run = yield* hostRunOf(id)
			const request = yield* HttpServerRequest
			const path = yield* pathAsked(request, null)
			if (holdsSecret(path)) {
				return unkept({ _tag: "Hidden", path })
			}
			const read: Option.Option<HostFile> | "large" =
				run === null
					? Option.none()
					: yield* checkfu.workspaceFile(run, path).pipe(
							Effect.catchIf(
								(error) => error.status === 400,
								() => Effect.succeed("large" as const),
							),
						)
			if (read === "large") {
				return unkept({ _tag: "TooLarge", path })
			}
			if (Option.isNone(read)) {
				return unkept({ _tag: "Gone", path })
			}
			const size = new TextEncoder().encode(read.value.content).length
			return unkept(
				read.value.encoding === "base64"
					? { _tag: "Binary", path, size }
					: { _tag: "Text", path, size, text: read.value.content },
			)
		})
	/** The lines of the saved files that hold some text, in files whose names are not secrets. */
	const search = (id: string): Answer =>
		Effect.gen(function* () {
			const run = yield* hostRunOf(id)
			const request = yield* HttpServerRequest
			const params = new URL(request.url, "http://kira").searchParams
			const query = params.get("query") ?? ""
			if (query === "" || query.length > 500) {
				return yield* new Answered({
					status: 400,
					message: "Search for between 1 and 500 characters.",
				})
			}
			const path = yield* pathAsked(request, "/")
			const found =
				run === null
					? { matches: [], truncated: false }
					: yield* checkfu.workspaceSearch(run, query, path, SEARCH_LINES)
			return unkept({
				matches: found.matches.filter((match) => !holdsSecret(match.path)),
				truncated: found.truncated,
			})
		})
	const work = (id: string): Answer =>
		Effect.gen(function* () {
			const run = yield* hostRunOf(id)
			const diffs = run === null ? [] : yield* diffsOf(run, yield* checkfu.runs(run))
			return unkept(workOf(diffs))
		})
	/** One file's change over the whole session: its text before the session, and now. */
	const workFile = (id: string): Answer =>
		Effect.gen(function* () {
			const run = yield* hostRunOf(id)
			const request = yield* HttpServerRequest
			const path = new URL(request.url, "http://kira").searchParams.get("path") ?? ""
			const runs = run === null ? [] : yield* checkfu.runs(run)
			// what a turn still going changes is saved only once it ends
			if (runs.some(runGoing)) {
				return unkept({ _tag: "Failed", why: TURN_GOING })
			}
			const diffs = run === null ? [] : yield* diffsOf(run, runs)
			if (!diffs.some((diff) => diff.files.some((file) => file.path === path))) {
				return yield* new Answered({
					status: 404,
					message: "Its session did not change that file.",
				})
			}
			// a secret by its name is never read, and a removed file has no text now
			const now: FileNow =
				run === null || holdsSecret(path)
					? { _tag: "Read", file: null }
					: yield* checkfu.workspaceFile(run, path).pipe(
							Effect.map((file): FileNow => ({ _tag: "Read", file: Option.getOrNull(file) })),
							// past the size the host reads a file at: too large to show
							Effect.catchIf(
								(error) => error.status === 400,
								(): Effect.Effect<FileNow> => Effect.succeed({ _tag: "Large" }),
							),
						)
			return unkept(
				now._tag === "Large"
					? { _tag: "TooLarge" }
					: fileChange(path, now.file, diffs.toReversed()),
			)
		})
	/**
	 * Its owner's answer to one thing its turn waits on: yes, and the tool runs; no, and the agent
	 * is told, in their words when they gave any. Either way the turn goes on, and the board keeps
	 * that it works again, as its owner's doing. One its turn no longer waits on is refused.
	 */
	const answer = (id: string, ask: string): Answer =>
		Effect.gen(function* () {
			const run = yield* Effect.flatMap(sessionOf(id), runOf)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(AnswerRequest)),
				() => new Answered({ status: 400, message: "Say allow or deny" }),
			)
			const waiting = yield* checkfu.asks(run)
			if (!waiting.some((each) => each.id === ask)) {
				return yield* new Answered({
					status: 409,
					message: "It is no longer waiting on this: it was answered, or its turn moved on.",
				})
			}
			const why = body.why?.trim() ?? ""
			yield* checkfu.confirm(run, ask, body.allow, why === "" ? null : why)
			const at = yield* Clock.currentTimeMillis
			yield* askBoard(() => stand(board, id, "working", at, "owner"))
			yield* told
			return HttpServerResponse.empty({ status: 204 })
		})

	const route = (path: string, method: string): Answer | undefined => {
		if (path === "/api/code/models" && method === "GET") {
			return models
		}
		if (path === "/api/code/environments" && method === "GET") {
			return environments
		}
		if (path === "/api/code/vaults" && method === "GET") {
			return vaults
		}
		const [, id = "", action] = SESSION_ROUTE.exec(path) ?? []
		if (action === "feed" && method === "GET") {
			return feed(id)
		}
		if (action === "browser" && method === "POST") {
			return browser(id)
		}
		if (action === "messages" && method === "POST") {
			return message(id)
		}
		if (action === "comments" && method === "POST") {
			return comments(id)
		}
		if (action === "interrupt" && method === "POST") {
			return interrupt(id)
		}
		if (action === "end" && method === "POST") {
			return end(id)
		}
		if (action === "asks" && method === "GET") {
			return asks(id)
		}
		if (action === "work" && method === "GET") {
			return work(id)
		}
		const [, filed, filesAction] = FILES_ROUTE.exec(path) ?? []
		if (filed !== undefined && method === "GET") {
			return filesAction === "content"
				? fileContent(filed)
				: filesAction === "search"
					? search(filed)
					: folder(filed)
		}
		const [, worked] = WORK_FILE_ROUTE.exec(path) ?? []
		if (worked !== undefined && method === "GET") {
			return workFile(worked)
		}
		const [, asked = "", ask] = ASK_ROUTE.exec(path) ?? []
		if (ask !== undefined && method === "POST") {
			return answer(asked, ask)
		}
		return undefined
	}

	/** Answers a Code route, or None when the path is not one. */
	return (path: string, method: string) =>
		Option.map(Option.fromUndefinedOr(route(path, method)), (answer) =>
			answer.pipe(
				Effect.catchTags({
					Answered: (refused) =>
						Effect.succeed(
							HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
						),
					CheckfuError: (failed) =>
						Effect.succeed(
							HttpServerResponse.jsonUnsafe(
								{ error: `The agent service answered ${failed.status}: ${failed.message}` },
								{ status: 502 },
							),
						),
				}),
				answeringFault(`code: ${method} ${path} failed`, "Code couldn't do that."),
			),
		)
}

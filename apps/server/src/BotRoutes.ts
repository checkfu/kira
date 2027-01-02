import { ANSWER_ON_SCREEN } from "@kira/board/Approvals"
import { ASK_TOOL, HANDOFF_TOOL } from "@kira/board/CodeFeed"
import { heldWords, LEFT_OVER, monthOf } from "@kira/board/BotBudgets"
import { refusal } from "@kira/board/Refused"
import type { Board } from "@kira/board/Board"
import { BOT_MESSAGE_MOST } from "@kira/board/HostedBots"
import type { BotChat } from "@kira/board/HostedBots"
import { SentFiles } from "@kira/board/SentWith"
import { FormAnswer } from "@kira/board/ServerForms"
import * as Clock from "effect/Clock"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { SaidName, saidOnce } from "./SaidOnce.ts"
import { HttpApiBuilder } from "effect/http-api"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { BotApi } from "@kira/wire/BotApi"
import { Answered, askBoard } from "./Answered.ts"
import { correctedOf, editableIn } from "./AskEdits.ts"
import { sentBytes } from "./BodyCap.ts"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import { libraryFrom, outputsKept } from "./BotLibrary.ts"
import { forgets, hostSaid, passedOn } from "./Checkfu.ts"
import type { CheckfuError, HostAsk, makeCheckfu } from "./Checkfu.ts"
import { skipQuestions } from "./SkippedQuestions.ts"
import { answerForm, shownAsk } from "./FormAsks.ts"
import { sentFile } from "./SentFiles.ts"
import { FILE_BYTES_MOST, FILE_NAME_HEADER, fileNameOf } from "./UploadedFiles.ts"
import { PICTURES_CANT_WAIT, WAITED_ITS_TURN, WAITS_ON_A_YES } from "./CodeRoutes.ts"
import { sendOne } from "./CodeWaitingSend.ts"
import { MessagePictures, refusedMessage, UNREAD_MESSAGE } from "./MessagePictures.ts"
import { answeringFault } from "./Recover.ts"
import { orNotOurs, partsOf } from "./RouteCalls.ts"
import { gatherKept } from "./KeptFiles.ts"
import { savedFiles } from "./SavedFiles.ts"
import { chatNotes } from "./ChatNotes.ts"
import { memberCalling } from "./Callers.ts"

/** A picture sent to a bot at its monthly limit: only words wait. */
const PICTURES_CANT_WAIT_FOR_LIMIT =
	"The bot is at its monthly limit, and a picture can't wait for it. Send it once the limit is raised."

/**
 * What a chat with a bot that lives in kira asks of its run on the host:
 *
 *   (the chat's feed, GET /api/bots/chats/:id/feed, is carried by the server's Worker: FeedRoutes.ts)
 *   POST /api/bots/chats/:id/messages    { text, pictures?, mode? }: pictures as { mediaType, data } in base64
 *   POST /api/bots/chats/:id/files       a file's bytes, its name in x-file-name: the bot may read it
 *   GET  /api/bots/chats/:id/files       the files the bot left for its person
 *   GET  /api/bots/chats/:id/files/:file one of them, to download
 *   GET  /api/bots/chats/:id/library     every file the bot saved for its person, in this conversation
 *                                        and their others with it, ten conversations from ?from=
 *   GET  /api/bots/:bot/kept             the files a bot keeps for the caller between conversations
 *   GET  /api/bots/:bot/kept/:file       one of them, to download; DELETE deletes it
 *   GET  /api/bots/chats/:id/saved       a folder of what its computer last saved: ?path= &page=
 *   GET  /api/bots/chats/:id/saved/content   one of those files, to read: ?path=
 *   GET  /api/bots/chats/:id/saved/search    the lines of them that hold some text: ?query=
 *   GET  /api/bots/chats/:id/attached    a file its person sent with a message, to open: ?path=
 *   POST /api/bots/chats/:id/interrupt   stops the bot's turn
 *   POST /api/bots/chats/:id/live        a link to watch and use the browser the bot drives: { url, expiresAt }
 *   GET  /api/bots/chats/:id/waiting     what waits for the bot's turn to end, oldest first: { waiting }
 *   DELETE /api/bots/chats/:id/waiting/:one   takes one back, until it has gone
 *   POST /api/bots/chats/:id/waiting/:one/send  sends one now: one that may have gone is sent again
 *   GET  /api/bots/chats/:id/asks        what the host holds its run for a yes on: { asks }
 *   POST /api/bots/chats/:id/asks/:ask   { allow, why? }, or { answer } to the bot's question: the chat's
 *                                        person answers one of them
 *   POST /api/bots/chats/:id/asks-dropped   the chat's person drops a wait the host can no longer show
 *   POST /api/bots/:bot/retire           stops the bot's turns, then retires it: { unstopped }
 *
 * A chat is its person's alone: anyone else's is not found. Starting one is a command on the
 * board; its run is started by the server (see BotTending).
 */

export type Checkfu = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	| "follow"
	| "message"
	| "interrupt"
	| "liveView"
	| "attach"
	| "attachedFile"
	| "outputs"
	| "outputHistory"
	| "keptOutputs"
	| "dropFile"
	| "keptFiles"
	| "keptFile"
	| "dropKept"
	| "fileBytes"
	| "used"
	| "turnCosts"
	| "asks"
	| "latest"
	| "confirm"
	| "answerQuestion"
	| "workspaceFile"
	| "workspaceFolder"
	| "workspaceSearch"
>

const MessageRequest = Schema.Struct({
	text: Schema.String.check(Schema.isMaxLength(BOT_MESSAGE_MOST)),
	pictures: Schema.optional(MessagePictures),
	/**
	 * what the host does with it while the bot works: none, from a page that cannot say, as before.
	 * `spoken` came from a call: it steers, and is no answer to anything the bot waits on. A server
	 * from before it refuses the word, so a spoken "yes" is never taken there for a typed one
	 */
	mode: Schema.optional(Schema.Literals(["steer", "queue", "spoken"])),
	/** the files sent ahead of it, which it goes with */
	attached: Schema.optional(SentFiles),
	said: SaidName,
})
const DropRequest = Schema.Struct({ run: Schema.optional(Schema.String) })

const NOT_CHANGED =
	"This call can't be changed before it is sent. Allow it as it is, or deny it and say why."
const Words = Schema.String.check(Schema.isMaxLength(2000))
const AnswerRequest = Schema.Union([
	Schema.Struct({
		allow: Schema.Boolean,
		/** for a no: what the bot is told, in its person's words */
		why: Schema.optional(Words),
		/** said in a call with the bot: taken only where the call may be answered `aloud` */
		spoken: Schema.optional(Schema.Boolean),
		/** for a yes: the words its person put in place of the bot's, by the field each is in */
		changes: Schema.optional(Schema.Record(Schema.String, Schema.String)),
	}),
	/** to the bot's own question: the words it is told */
	Schema.Struct({ answer: Words }),
	/** to a connected server's form: filled in, declined, or closed */
	Schema.Struct({ form: FormAnswer }),
])

/** What the parts of a route's path must look like: one that does not is not this file's. */
const ChatName = Schema.String.check(Schema.isPattern(/^chat_[0-9a-z]{8,64}$/u))
const OfChat = Schema.Struct({ id: ChatName })
const OfWaiting = Schema.Struct({
	id: ChatName,
	waited: Schema.String.check(Schema.isPattern(/^[0-9a-z_]{1,200}$/u)),
})
const OfAsk = Schema.Struct({
	id: ChatName,
	ask: Schema.String.check(Schema.isPattern(/^[0-9A-Za-z_-]{1,200}$/u)),
})
const OfFile = Schema.Struct({
	id: ChatName,
	file: Schema.String.check(Schema.isPattern(/^[0-9A-Za-z_-]{1,200}$/u)),
})
const OfKept = Schema.Struct({
	agent: Schema.String,
	file: Schema.String.check(Schema.isPattern(/^[0-9A-Za-z_-]{1,200}$/u)),
})
const OfAgent = Schema.Struct({
	agent: Schema.String.check(Schema.isPattern(/^agent_[0-9a-f]{32}$/u)),
})

const NO_FILE = new Answered({ status: 404, message: "No such file" })

const lastOf = (path: string) => path.slice(path.lastIndexOf("/") + 1)

/** A file a bot wrote is always saved, never shown as a page of kira's. */
const savedAs = (name: string) => ({
	"content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
	"x-content-type-options": "nosniff",
	"cache-control": "private, no-store",
})

export { FILE_BYTES_MOST, FILE_NAME_HEADER, fileNameOf } from "./UploadedFiles.ts"

type Answer = Effect.Effect<
	HttpServerResponse.HttpServerResponse,
	Answered | CheckfuError,
	HttpServerRequest
>

/** What a route answers with: a refusal in its words, the host's fault as the host's, any other fault plainly. */
const answering = (answer: Answer) =>
	Effect.flatMap(HttpServerRequest, (request) =>
		answer.pipe(
			Effect.catchTags({
				Answered: (refused) =>
					Effect.succeed(
						HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
					),
				CheckfuError: (failed) => {
					const { status, body } = passedOn(failed)
					return Effect.succeed(HttpServerResponse.jsonUnsafe(body, { status }))
				},
			}),
			answeringFault("bots: a request failed", "The bot couldn't do that.", {
				method: request.method,
				path: new URL(request.url, "http://localhost").pathname,
			}),
		),
	)
const ofChat = (answer: (id: string) => Answer) =>
	partsOf(OfChat).pipe(Effect.flatMap(({ id }) => answering(answer(id))))
const ofWaiting = (answer: (id: string, waited: string) => Answer) =>
	partsOf(OfWaiting).pipe(Effect.flatMap(({ id, waited }) => answering(answer(id, waited))))
const ofAsk = (answer: (id: string, ask: string) => Answer) =>
	partsOf(OfAsk).pipe(Effect.flatMap(({ id, ask }) => answering(answer(id, ask))))
const ofFile = (answer: (id: string, file: string) => Answer) =>
	partsOf(OfFile).pipe(Effect.flatMap(({ id, file }) => answering(answer(id, file))))
const ofKept = (answer: (bot: string, file: string) => Answer) =>
	partsOf(OfKept).pipe(Effect.flatMap(({ agent, file }) => answering(answer(agent, file))))
const ofAgent = (answer: (agent: string) => Answer) =>
	partsOf(OfAgent).pipe(Effect.flatMap(({ agent }) => answering(answer(agent))))

/** Whether the host's no is that it no longer knows this very run. */
const hasForgotten = (run: string) => (error: CheckfuError) => {
	const said = hostSaid(error)
	return said._tag === "Forgot" && said.id === run
}

/** How long the host may take to stop a turn of a bot being retired. */
const STOP_FOR = Duration.seconds(10)

const goOnWords = (main: boolean) =>
	`To go on, ${main ? "choose Reset conversation in the ⋯ menu above" : "start a new conversation"}.`

/**
 * The agent service was replaced or emptied, so no try again reaches this conversation. One begun
 * after it makes the bot there again.
 */
const goneWords = (main: boolean) =>
	`The agent service no longer has this conversation, so the message was not sent. ${goOnWords(main)}`

/** The chat began on a key that went for good, as when its bot was retired and brought back: it can do nothing in kira. */
const keyGoneWords = (main: boolean) =>
	`This conversation is from before your access to the bot ended, so the message was not sent. ${goOnWords(main)}`

const KEY_COMING =
	"The bot is getting its access for you again, so the message was not sent. Send it again in a moment."

const WAITS_ON_SCREEN = "The bot is waiting for your answer, on the screen. Answer that first."

/** A typed yes may be to what the bot last wrote: on its person's own computer it runs what they read on its card. */
const YES_ON_ITS_CARD =
	"The bot waits for a yes to something on your own computer. Read it on its card, and allow it there."

const runOf = (chat: BotChat) =>
	chat.run === null
		? Effect.fail(new Answered({ status: 409, message: "The chat is still starting" }))
		: Effect.succeed(chat.run)

const startOf = (asked: number | undefined) =>
	Number.isSafeInteger(asked ?? 0) && (asked ?? 0) >= 0
		? Effect.succeed(asked ?? 0)
		: Effect.fail(new Answered({ status: 400, message: "Say where to start: ?from=10" }))

export const makeBotRoutes = (
	board: Board,
	checkfu: Checkfu,
	told: Effect.Effect<void> = Effect.void,
	/** the bytes kira keeps under a key, for the pictures it had made; null where there are none */
	bytesKept: (blob: string) => Effect.Effect<Uint8Array | null> = () => Effect.succeed(null),
) => {
	/** The member calling, on a screen. */
	const actorOf = memberCalling(board)

	/** The member calling, and their own chat. */
	const chatOf = (id: string) =>
		Effect.flatMap(actorOf, (actor) => askBoard(() => board.hosted.ownChat(id, actor)))

	/** The same, to read: a bot that is retired or gone says no more, and what it said stays. */
	const readOf = (id: string) =>
		Effect.flatMap(actorOf, (actor) => askBoard(() => board.hosted.readChat(id, actor)))

	/** The same, to set its bot going: one that is paused is told nothing until it is resumed. */
	const awake = (id: string) =>
		Effect.gen(function* () {
			const chat = yield* chatOf(id)
			const bot = yield* askBoard(() => board.hosted.get(chat.bot))
			if (bot?.paused === true) {
				return yield* new Answered({
					status: 409,
					message: `${bot.name} is paused, so it was told nothing. Its person can resume it in its settings.`,
				})
			}
			return chat
		})

	/** A teammate's chat is told nothing while it has no key: its bot could do nothing for them. */
	const keyed = (chat: BotChat) =>
		Effect.gen(function* () {
			const key = yield* askBoard(() => board.hosted.chatKey(chat.id))
			switch (key) {
				case "Ready":
					return
				case "Gone":
					return yield* new Answered({ status: 410, message: keyGoneWords(chat.main === true) })
				case "Making": {
					// one the host would not make is asked for again
					const actor = yield* actorOf
					yield* askBoard(() => board.hosted.retryChat(chat.id, actor))
					yield* told
					return yield* new Answered({ status: 409, message: KEY_COMING })
				}
			}
		})

	const message = (id: string): Answer =>
		Effect.gen(function* () {
			const chat = yield* awake(id)
			const run = yield* runOf(chat)
			yield* keyed(chat)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(MessageRequest)),
				() => new Answered({ status: 400, message: UNREAD_MESSAGE }),
			)
			const pictures = body.pictures ?? []
			const files = body.attached ?? []
			const text = body.text.trim()
			const refused = refusedMessage(text, pictures)
			if (refused !== undefined) {
				return yield* refused
			}
			const send = yield* saidOnce(board, id, body.said)
			if (send.queued !== undefined) {
				return send.queued
			}
			const words = { text: body.text, attached: body.attached }
			// a microphone hears whoever is near, and the bot's own voice: spoken words neither answer
			// what the bot waits on nor skip it
			const spoken = body.mode === "spoken"
			if (spoken && chat.standing === "waiting") {
				return yield* new Answered({ status: 409, message: WAITS_ON_SCREEN })
			}
			// "yes" or "no", alone, typed by the chat's own person, while exactly one call waits for a yes
			// (the browser's take-over has its card): it answers that call, and is no message
			const word =
				!spoken && pictures.length === 0 && files.length === 0
					? text.toLowerCase().replace(/(?<![.!])[.!]+$/u, "")
					: ""
			if (word === "yes" || word === "no") {
				const waiting = (yield* Effect.orElseSucceed(checkfu.asks(run), () => [])).filter(
					(each) =>
						board.botSites.answer(id, each) === undefined &&
						each.form === undefined &&
						each.tool !== HANDOFF_TOOL &&
						each.tool !== ASK_TOOL,
				)
				const [only] = waiting
				if (only !== undefined && word === "yes" && board.hosted.onMachine(id)) {
					return yield* new Answered({ status: 409, message: YES_ON_ITS_CARD })
				}
				if (only !== undefined && waiting.length === 1) {
					yield* send.begin(true)
					yield* checkfu.confirm(run, only.id, word === "yes", null)
					const at = yield* Clock.currentTimeMillis
					yield* askBoard(() => {
						board.tasks.goesOn(id, at)
					})
					yield* told
					return HttpServerResponse.empty({ status: 204 })
				}
			}
			// at its monthly limit the bot would read nothing: it is kept here, whatever it was sent as,
			// and the list of what waits says why
			// (what runs on its person's machine is on their own plan, and in no limit of kira's)
			if (
				!board.hosted.onMachine(id) &&
				board.botBudgets.stopped(chat.bot, yield* Clock.currentTimeMillis)
			) {
				if (pictures.length > 0) {
					return yield* new Answered({ status: 400, message: PICTURES_CANT_WAIT_FOR_LIMIT })
				}
				return yield* send.queue(yield* actorOf, { ...words, held: "limit" })
			}
			// to wait for its turn: kept here while the bot works, and sent when it rests (as for a
			// coding session). Its turn at rest, it goes now; waiting on a yes, it is no answer to it
			if (body.mode === "queue") {
				if (chat.standing === "waiting") {
					return yield* new Answered({ status: 409, message: WAITS_ON_A_YES })
				}
				if (chat.standing === "working") {
					if (pictures.length > 0) {
						return yield* new Answered({ status: 400, message: PICTURES_CANT_WAIT })
					}
					return yield* send.queue(yield* actorOf, words)
				}
			}
			const awaitingAnswer = chat.standing === "waiting"
			yield* send.begin(awaitingAnswer)
			if (awaitingAnswer) {
				yield* skipQuestions(checkfu, run)
			}
			const along = chatNotes(board, id, text, yield* Clock.currentTimeMillis)
			const agent = board.hosted.onHost(chat.bot)?.agent
			const taken = yield* checkfu
				.message(
					run,
					text,
					pictures,
					send.name,
					body.mode === "spoken" ? "steer" : body.mode,
					files.length === 0 ? undefined : { files },
					along.notes,
				)
				.pipe(
					Effect.catchIf(
						(error) => forgets(error, agent === undefined ? [run] : [run, agent]),
						() =>
							Effect.fail(new Answered({ status: 410, message: goneWords(chat.main === true) })),
					),
				)
			const at = yield* Clock.currentTimeMillis
			yield* askBoard(() => {
				along.told()
				board.hosted.spoke(id, at)
				board.hosted.touched(id, at)
				board.tasks.goesOn(id, at)
			})
			yield* told
			// a host that could not steer queued it: the page says so
			return taken === "without"
				? HttpServerResponse.jsonUnsafe({ note: WAITED_ITS_TURN })
				: HttpServerResponse.empty({ status: 204 })
		})

	const interrupt = (id: string): Answer =>
		Effect.gen(function* () {
			yield* checkfu.interrupt(yield* Effect.flatMap(chatOf(id), runOf))
			return HttpServerResponse.empty({ status: 204 })
		})

	/**
	 * Retires a bot for its person: each turn it is on is stopped first, whoever's conversation it
	 * is in, then its access ends. A turn the host would not stop does not keep the bot: its key is
	 * refused from here on, so it can change nothing in kira, and the answer counts it.
	 */
	const retire = (bot: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			yield* askBoard(() => board.hosted.own(bot, actor))
			const stopped = yield* Effect.forEach(
				board.hosted.atWorkNow(bot),
				({ run }) =>
					checkfu.interrupt(run).pipe(
						Effect.timeout(STOP_FOR),
						Effect.as(true),
						Effect.catch((error) =>
							Effect.as(
								Effect.logWarning(`bots: a turn of ${bot} was not stopped as it retired`, error),
								false,
							),
						),
					),
				{ concurrency: 4 },
			)
			yield* askBoard(() => board.disconnectBot(bot, actor))
			yield* told
			return HttpServerResponse.jsonUnsafe({ unstopped: stopped.filter((each) => !each).length })
		})

	/**
	 * What the host holds the chat's run for a yes on, for its person only: a call it will not make
	 * until someone answers, such as the bot's request for them to take its browser over.
	 */
	const heldOn = (run: string) =>
		Effect.catchIf(checkfu.asks(run), hasForgotten(run), () => Effect.succeed([]))

	/** Whether a run stopped at the host's own limit: it lost no question, and a word sends it on. */
	const isAtLimit = (run: string) =>
		checkfu.latest(run).pipe(
			Effect.map(({ turn, stopped }) => turn === "ready" && stopped === "retries_exhausted"),
			Effect.catchIf(hasForgotten(run), () => Effect.succeed(false)),
		)

	/**
	 * Which of a chat's held calls its person may answer by voice: a call to a connected app, which
	 * can be read out whole, and none while the bot acts as marked, as words from outside may be what
	 * is read to them. A question, a form, the bot's browser and its computer are for the screen.
	 */
	const aloudIn = (chat: BotChat) =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const at = yield* Clock.currentTimeMillis
			const marked = [chat.updatedAt, at].some((when) =>
				board.bots.writesOutside(chat.bot, actor.by, when),
			)
			return (ask: HostAsk): boolean =>
				!marked &&
				ask.server !== undefined &&
				ask.form === undefined &&
				ask.tool !== ASK_TOOL &&
				ask.tool !== HANDOFF_TOOL
		})

	const asksRead = (id: string) =>
		Effect.gen(function* () {
			const chat = yield* chatOf(id)
			const run = yield* runOf(chat)
			const held = yield* heldOn(run)
			const aloud = yield* aloudIn(chat)
			// what its bot's list of websites settles is not asked of anyone
			const asks = held
				.filter((ask) => board.botSites.answer(id, ask) === undefined)
				.map((ask) => {
					const editable = editableIn(ask)
					return {
						...shownAsk(board, ask),
						...(aloud(ask) ? { aloud: true } : {}),
						...(editable === undefined ? {} : { editable }),
					}
				})
			if (asks.length > 0) {
				return { asks }
			}
			if (held.length > 0) {
				return { asks, answering: true }
			}
			return chat.standing === "waiting" && (yield* isAtLimit(run))
				? { asks, run, atLimit: true }
				: { asks, run }
		})

	/**
	 * Its person's answer to one of them: yes, and the call goes on; no, and the bot is told, in
	 * their words when they gave any. One the run no longer waits on is refused.
	 */
	const answer = (id: string, ask: string): Answer =>
		Effect.gen(function* () {
			const chat = yield* awake(id)
			const run = yield* runOf(chat)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(AnswerRequest)),
				() => new Answered({ status: 400, message: "Say allow or deny" }),
			)
			const waiting = yield* checkfu.asks(run)
			const asked = waiting.find((each) => each.id === ask)
			if (asked === undefined) {
				return yield* new Answered({
					status: 409,
					message: "It is no longer waiting on this: it was answered, or its turn moved on.",
				})
			}
			if (board.botSites.answer(id, asked) !== undefined) {
				return yield* new Answered({
					status: 409,
					message: "The bot's list of websites answers this one.",
				})
			}
			if ("spoken" in body && body.spoken === true && !(yield* aloudIn(chat))(asked)) {
				return yield* new Answered({ status: 409, message: ANSWER_ON_SCREEN })
			}
			const { form } = shownAsk(board, asked)
			if (form !== undefined) {
				yield* answerForm(checkfu, run, ask, form, "form" in body ? body.form : undefined)
			} else if (asked.tool === ASK_TOOL) {
				const given = "answer" in body ? body.answer.trim() : ""
				if (given === "") {
					return yield* new Answered({ status: 400, message: "Say what you answer." })
				}
				yield* checkfu.answerQuestion(run, ask, given)
			} else {
				if (!("allow" in body)) {
					return yield* new Answered({ status: 400, message: "Say allow or deny" })
				}
				const why = body.why?.trim() ?? ""
				const corrected = body.changes === undefined ? undefined : correctedOf(asked, body.changes)
				if (body.changes !== undefined && (!body.allow || corrected === undefined)) {
					return yield* new Answered({ status: 400, message: NOT_CHANGED })
				}
				yield* checkfu.confirm(run, ask, body.allow, why === "" ? null : why, corrected)
				// an agent on its person's machine is told only yes or no: why is said to it after
				if (!body.allow && why !== "" && board.hosted.onMachine(id)) {
					yield* checkfu.message(run, why, [], undefined, "steer")
					board.hosted.spoke(id, yield* Clock.currentTimeMillis)
				}
			}
			const at = yield* Clock.currentTimeMillis
			board.tasks.goesOn(id, at)
			yield* told
			return HttpServerResponse.empty({ status: 204 })
		})

	/**
	 * A chat that waits on a question the host can no longer say (its session was forgotten, or it
	 * holds nothing on the run): its person drops the wait and the chat rests. A run the host still
	 * holds a call on is answered, not dropped.
	 */
	const dropAsks = (id: string): Answer =>
		Effect.gen(function* () {
			const chat = yield* chatOf(id)
			const run = yield* runOf(chat)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(DropRequest)),
				() => new Answered({ status: 400, message: "Expected a chat run." }),
			)
			const moved = new Answered({
				status: 409,
				message: "This chat has moved on. Check its current question.",
			})
			if (chat.standing !== "waiting" || (body.run !== undefined && body.run !== run)) {
				return yield* moved
			}
			const held = yield* heldOn(run)
			if (held.length > 0) {
				return yield* new Answered({
					status: 409,
					message: "The agent service still holds a question on it: answer that.",
				})
			}
			const at = yield* Clock.currentTimeMillis
			const current = yield* chatOf(id)
			if (
				current.run !== run ||
				current.standing !== "waiting" ||
				current.updatedAt !== chat.updatedAt
			) {
				return yield* moved
			}
			yield* askBoard(() => {
				board.hosted.stood(id, "idle", at)
			})
			yield* told
			return HttpServerResponse.empty({ status: 204 })
		})

	/** Its person only: the link lets whoever holds it use the browser, so it is never kept. */
	const live = (id: string): Answer =>
		Effect.gen(function* () {
			const view = yield* checkfu.liveView(yield* Effect.flatMap(chatOf(id), runOf))
			return HttpServerResponse.jsonUnsafe(view, { headers: { "cache-control": "no-store" } })
		})

	/**
	 * A file for the chat's bot to read: kept on the host, and placed in the session's uploads
	 * under a folder of its own. Answers with its name and where the bot finds it; the screen
	 * says so in the message that goes with it.
	 */
	const attach = (id: string): Answer =>
		Effect.gen(function* () {
			const request = yield* HttpServerRequest
			const actor = yield* actorOf
			// a chat that hasn't begun: the file is kept for its start. One that has takes it now.
			const begun = board.hosted.chat(id) !== undefined
			const run = begun
				? yield* Effect.flatMap(
						askBoard(() => board.hosted.ownChat(id, actor)),
						runOf,
					)
				: null
			const sent = Option.getOrElse(Headers.get(request.headers, FILE_NAME_HEADER), () => "")
			const name = yield* Effect.try({
				try: () => fileNameOf(decodeURIComponent(sent)),
				catch: () => new Answered({ status: 400, message: "That file has no name kira can read." }),
			})
			if (name === undefined) {
				return yield* new Answered({ status: 400, message: "Send the file's name with it." })
			}
			const bytes = yield* sentBytes(request, FILE_BYTES_MOST, {
				tooBig: `${name} is too big: a chat takes files up to 20 MB.`,
				unread: `${name} couldn't be read.`,
			})
			if (bytes.length === 0) {
				return yield* new Answered({ status: 400, message: `${name} is empty.` })
			}
			const type = Option.getOrElse(Headers.get(request.headers, "content-type"), () => "")
			const folder = (yield* Clock.currentTimeMillis).toString(36)
			const placed = yield* checkfu.attach(
				run,
				{ name, type: type === "" ? "application/octet-stream" : type, bytes },
				folder,
			)
			if (run === null) {
				yield* askBoard(() =>
					board.hosted.holdFile({ chat: id, file: placed.file, path: placed.mount }, actor),
				)
			}
			return HttpServerResponse.jsonUnsafe({ name, path: placed.path, size: bytes.length })
		})

	/**
	 * The files the chat's bot left for its person: what it saved under its outputs, and the pictures
	 * kira had made for it. A conversation the host no longer has holds none of the first: its page says
	 * it is gone.
	 */
	const madeRead = (id: string) =>
		Effect.gen(function* () {
			const chat = yield* readOf(id)
			const run = yield* runOf(chat)
			const saved = yield* checkfu.outputs(run).pipe(
				Effect.catchIf(
					(error) => forgets(error, [run]),
					() => Effect.succeed([]),
				),
			)
			return [...saved, ...board.pictures.of(chat.id)]
		})

	/**
	 * Every file the chat's bot saved for this person, over their conversations with it. Theirs
	 * alone: a teammate with the same shared bot has a library of their own.
	 */
	const libraryRead = (id: string, asked: number | undefined) =>
		Effect.gen(function* () {
			const chat = yield* readOf(id)
			const from = yield* startOf(asked)
			const others = board.hosted.chats(chat.bot, chat.person)
			// one put away is not among them, and is read from its own page all the same
			const chats = others.some((each) => each.id === chat.id) ? others : [chat, ...others]
			return yield* libraryFrom(checkfu, board.pictures.of, chats, from)
		})
	/** Every bot's, or one's: the caller's own conversations alone, as their list of them holds. */
	const everyLibraryRead = (bot: string | undefined, asked: number | undefined) =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const from = yield* startOf(asked)
			const chats = yield* askBoard(() => board.hosted.chatsOf(actor.by))
			return yield* libraryFrom(
				checkfu,
				board.pictures.of,
				bot === undefined ? chats : chats.filter((chat) => chat.bot === bot),
				from,
			)
		})

	/** A file of the host's, streamed to be saved under a name. */
	const sentAs = (file: string, name: string) =>
		Effect.map(checkfu.fileBytes(file), (bytes) =>
			HttpServerResponse.stream(
				bytes.pipe(
					Stream.catchCause((cause) =>
						Stream.fromEffect(Effect.logWarning("bots: a file's download broke", cause)).pipe(
							Stream.drain,
						),
					),
				),
				{ contentType: "application/octet-stream", headers: savedAs(name) },
			),
		)

	/**
	 * The files a bot keeps for the caller: read from their own folder alone, whoever's bot it is,
	 * and still theirs once it is retired or no longer shared.
	 */
	const folderHeld = (bot: string) =>
		Effect.map(actorOf, (actor) => board.hosted.folderOf(bot, actor.by))
	const keptRead = (bot: string) =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const folder = yield* folderHeld(bot)
			const others = yield* gatherKept(board, checkfu, bot, actor.by)
			// one the host forgot is let go as a conversation starts (BotTending.ts): a read only says so
			const texts =
				folder === null
					? []
					: yield* checkfu.keptFiles(folder).pipe(
							Effect.catchIf(
								(error) => forgets(error, [folder]),
								() => Effect.succeed(null),
							),
						)
			return {
				made: folder !== null,
				...(texts === null ? { lost: true as const } : {}),
				files: [
					...others.map(({ file, ...one }) => ({ ...one, id: file })),
					...(texts ?? []),
				].toSorted((a, b) => a.path.localeCompare(b.path)),
			}
		})
	const ownFolder = (bot: string) =>
		Effect.filterOrFail(
			folderHeld(bot),
			(folder) => folder !== null,
			() => NO_FILE,
		)
	/** One the caller's bot keeps that is not text, by its id on the host. */
	const keptOther = (bot: string, file: string) =>
		Effect.map(actorOf, (actor) =>
			board.hosted.keptOf(bot, actor.by).find((each) => each.file === file),
		)
	const keptDownload = (bot: string, file: string): Answer =>
		Effect.gen(function* () {
			const other = yield* keptOther(bot, file)
			if (other !== undefined) {
				return yield* sentAs(other.file, lastOf(other.path)).pipe(
					Effect.catchIf(
						(error) => forgets(error, [other.file]),
						() => Effect.fail(NO_FILE),
					),
				)
			}
			const { path, content } = yield* checkfu.keptFile(yield* ownFolder(bot), file).pipe(
				Effect.catchIf(
					(error) => error.status === 404,
					() => Effect.fail(NO_FILE),
				),
			)
			return HttpServerResponse.text(content, {
				contentType: "application/octet-stream",
				headers: savedAs(lastOf(path)),
			})
		})
	const keptRemove = (bot: string, file: string): Answer =>
		Effect.gen(function* () {
			const other = yield* keptOther(bot, file)
			if (other !== undefined) {
				const { at } = yield* actorOf
				yield* checkfu.dropFile(other.file)
				board.hosted.keptGone(other.file, at)
				return HttpServerResponse.empty({ status: 204 })
			}
			yield* checkfu.dropKept(yield* ownFolder(bot), file)
			return HttpServerResponse.empty({ status: 204 })
		})

	/**
	 * One of those files, to download. Only a file the chat's bot left there, so an id is no key to
	 * anything else on the host. Always saved, never shown: what a bot wrote is not run as a page
	 * of kira's.
	 */
	const download = (id: string, file: string): Answer =>
		Effect.gen(function* () {
			const chat = yield* readOf(id)
			const picture = board.pictures.bytesOf(chat.id, file)
			if (picture !== undefined) {
				const bytes = yield* bytesKept(picture.blob)
				return bytes === null
					? yield* NO_FILE
					: // its bytes were checked to be a picture's as they were kept, so the page may draw it
						HttpServerResponse.uint8Array(bytes, {
							contentType: "image/png",
							headers: savedAs(picture.name),
						})
			}
			const run = yield* runOf(chat)
			// the last run's, or one an earlier run saved, which the Library lists
			const found =
				(yield* checkfu.outputs(run)).find((each) => each.id === file) ??
				(yield* outputsKept(checkfu, run)).saves
					.flatMap((save) => save.files)
					.find((each) => each.id === file)
			if (found === undefined) {
				return yield* NO_FILE
			}
			return yield* sentAs(found.id, found.name)
		})

	/**
	 * What the chat's computer last saved, its person's alone as the chat is: with a shared bot too,
	 * each person reads their own conversation's files. A chat not started yet has saved nothing.
	 */
	const saved = savedFiles(checkfu)
	const chatGroup = HttpApiBuilder.group(BotApi, "chat", (handlers) =>
		handlers
			.handle("waiting", ({ params }) =>
				Effect.andThen(unkeptAnswer, declared(waitingRead(params.id), "bots: a request failed")),
			)
			.handle("asks", ({ params }) =>
				Effect.andThen(unkeptAnswer, declared(asksRead(params.id), "bots: a request failed")),
			)
			.handle("files", ({ params }) =>
				Effect.andThen(unkeptAnswer, declared(madeRead(params.id), "bots: a request failed")),
			)
			.handle("library", ({ params, query }) =>
				Effect.andThen(
					unkeptAnswer,
					declared(libraryRead(params.id, query.from), "bots: a request failed"),
				),
			),
	)
	const allGroup = HttpApiBuilder.group(BotApi, "all", (handlers) =>
		handlers
			.handle("library", ({ query }) =>
				Effect.andThen(
					unkeptAnswer,
					declared(everyLibraryRead(query.bot, query.from), "bots: a request failed"),
				),
			)
			.handle("kept", ({ params }) =>
				Effect.andThen(unkeptAnswer, declared(keptRead(params.bot), "bots: a request failed")),
			),
	)
	const savedGroup = HttpApiBuilder.group(BotApi, "saved", (handlers) =>
		handlers
			.handle("folder", ({ params, query }) =>
				Effect.andThen(
					unkeptAnswer,
					declared(
						Effect.flatMap(readOf(params.id), (chat) => saved.folder(chat.run, query)),
						"bots: a request failed",
					),
				),
			)
			.handle("file", ({ params, query }) =>
				Effect.andThen(
					unkeptAnswer,
					declared(
						Effect.flatMap(readOf(params.id), (chat) => saved.file(chat.run, query)),
						"bots: a request failed",
					),
				),
			)
			.handle("search", ({ params, query }) =>
				Effect.andThen(
					unkeptAnswer,
					declared(
						Effect.flatMap(readOf(params.id), (chat) => saved.search(chat.run, query)),
						"bots: a request failed",
					),
				),
			),
	)

	/** What waits for a chat's bot: its person's to read, oldest first. */
	const waitingRead = (id: string) =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const waiting = yield* askBoard(() => board.codeWaiting.list(id, actor))
			const bot = board.hosted.chat(id)?.bot
			const limit =
				bot === undefined || board.hosted.onMachine(id)
					? null
					: board.botBudgets.atLimit(bot, actor.by, actor.at)
			/** written at the limit in a month that is over: raised or not, it goes only as its person sends it */
			const isLeft = (at: number) => limit === null || at < monthOf(actor.at).from
			return waiting.map(({ id: waited, text, at, state, held, sendingAt, sentWith }) => ({
				...(sentWith?.files === undefined ? {} : { files: sentWith.files }),
				id: waited,
				text,
				at,
				// held at the limit it waits for that; left from a month that is over, it is its person's
				state:
					held === "limit" && !isLeft(at) && state !== "Sending" ? ("Waiting" as const) : state,
				sendingAt,
				...(limit === null ? {} : { note: heldWords(limit) }),
				...(held === "limit" && isLeft(at) ? { why: LEFT_OVER } : {}),
			}))
		})
	/** Its person takes one back. Once it has gone, it is not there to take. */
	const waitingRemove = (id: string, waited: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			yield* askBoard(() => {
				if (board.codeWaiting.get(waited, actor).session !== id) {
					throw refusal("NotFound", "It isn't waiting any more: the bot has it.")
				}
				board.codeWaiting.remove(waited, actor)
			})
			return HttpServerResponse.empty({ status: 204 })
		})
	/** Its person sends one now: one that may have been sent already goes again under its own name. */
	const waitingSend = (id: string, waited: string): Answer =>
		Effect.gen(function* () {
			const chat = yield* awake(id)
			const run = yield* runOf(chat)
			const actor = yield* actorOf
			yield* askBoard(() => {
				if (board.codeWaiting.get(waited, actor).session !== id) {
					throw refusal("NotFound", "It isn't waiting any more: the bot has it.")
				}
			})
			const limit = board.hosted.onMachine(id)
				? null
				: board.botBudgets.atLimit(chat.bot, actor.by, actor.at)
			if (limit !== null) {
				return yield* new Answered({ status: 409, message: heldWords(limit) })
			}
			const sending = yield* sendOne(board, checkfu, waited, run, actor.at)
			yield* told
			switch (sending) {
				case "sent":
					return HttpServerResponse.empty({ status: 204 })
				case "none":
					return yield* new Answered({ status: 409, message: "It is on its way to the bot now." })
				case "refused":
					return yield* new Answered({
						status: 409,
						message: "The bot did not take it. It is still waiting.",
					})
				case "unsure":
					return yield* new Answered({
						status: 502,
						message: "The agent service did not answer, so it may have been sent.",
					})
			}
		})

	const CHAT = "/api/bots/chats/:id"
	const routes = Layer.mergeAll(
		HttpApiBuilder.layer(BotApi).pipe(
			Layer.provide([savedGroup, chatGroup, allGroup]),
			Layer.provide(HttpServer.layerServices),
		),
		HttpRouter.add("DELETE", `${CHAT}/waiting/:waited`, ofWaiting(waitingRemove)),
		HttpRouter.add("POST", `${CHAT}/waiting/:waited/send`, ofWaiting(waitingSend)),
		HttpRouter.add("POST", "/api/bots/:agent/retire", ofAgent(retire)),
		HttpRouter.add("GET", "/api/bots/:agent/kept/:file", ofKept(keptDownload)),
		HttpRouter.add("DELETE", "/api/bots/:agent/kept/:file", ofKept(keptRemove)),
		HttpRouter.add("GET", `${CHAT}/files/:file`, ofFile(download)),
		HttpRouter.add("POST", `${CHAT}/asks/:ask`, ofAsk(answer)),
		HttpRouter.add("POST", `${CHAT}/asks-dropped`, ofChat(dropAsks)),
		HttpRouter.add("POST", `${CHAT}/messages`, ofChat(message)),
		HttpRouter.add("POST", `${CHAT}/files`, ofChat(attach)),
		HttpRouter.add(
			"GET",
			`${CHAT}/attached`,
			ofChat((id) =>
				Effect.flatMap(Effect.flatMap(readOf(id), runOf), (run) => sentFile(checkfu, run)),
			),
		),
		HttpRouter.add("POST", `${CHAT}/live`, ofChat(live)),
		HttpRouter.add("POST", `${CHAT}/interrupt`, ofChat(interrupt)),
	)

	/** Answers a chat call, or None when it is not one. */
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}

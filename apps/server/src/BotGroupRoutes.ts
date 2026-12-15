import type { Board } from "@kira/board/Board"
import { BotId } from "@kira/board/Bots"
import { GroupId, GroupField, NewBotGroup } from "@kira/board/BotGroups"
import type { GroupSend } from "@kira/board/BotGroups"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { BOT_MESSAGE_MOST } from "@kira/board/HostedBots"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Answered, askBoard } from "./Answered.ts"
import type { CheckfuError, makeCheckfu } from "./Checkfu.ts"
import { answeringFault } from "./Recover.ts"

/**
 * A person's group conversations with several of their own bots. A group is the order of what they
 * said and to whom; each bot talks in a chat of its own, which the screens follow as they follow
 * any bot's chat. Every route is the person's: another's group is not found.
 *
 *   GET  /api/bots/groups                       their live groups
 *   POST /api/bots/groups                       { id, title, bots, lead?, key } makes one
 *   GET  /api/bots/groups/:id                   the group, its bots' standing, and its turns
 *   PUT  /api/bots/groups/:id                   { field, was, to, key } renames, changes the lead, puts away
 *   POST /api/bots/groups/:id/messages          { text }: to the bot it names with @, else the lead
 *   POST /api/bots/groups/:id/passes/:seq/take  says yes to a bot's suggestion: sends it
 *   POST /api/bots/groups/:id/passes/:seq/decline  says no: nothing is sent
 *
 * A message is refused while a bot of the group is answering: one speaks at a time, and nothing
 * waits. A bot's answer never starts another bot: only a person's message, or their yes, does.
 */

type Checkfu = Pick<Effect.Success<ReturnType<typeof makeCheckfu>>, "message" | "latest">

const GROUPS = "/api/bots/groups"
const ONE = new RegExp(`^${GROUPS}/(group_[0-9a-z]{8,64})(?:/(messages))?$`, "u")
const PASS = new RegExp(
	`^${GROUPS}/(group_[0-9a-z]{8,64})/passes/([0-9]{1,9})/(take|decline)$`,
	"u",
)

const Said = Schema.Struct({
	text: Schema.String.check(Schema.isMaxLength(BOT_MESSAGE_MOST)),
	/** the bot chosen on the page; none: the one the words name with @, else the lead */
	to: Schema.optional(BotId),
})
const Edited = Schema.Struct({
	field: GroupField,
	was: Schema.Union([Schema.String, Schema.Boolean, Schema.Null]),
	to: Schema.Union([Schema.String, Schema.Boolean, Schema.Null]),
	key: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
})
const Made = Schema.Struct({ ...NewBotGroup.fields, key: Edited.fields.key })

const UNREAD = "That can't be read as what a group needs."

type Answer = Effect.Effect<
	HttpServerResponse.HttpServerResponse,
	Answered | CheckfuError,
	HttpServerRequest
>

const shown = (body: unknown, status = 200) =>
	HttpServerResponse.jsonUnsafe(body, { status, headers: { "cache-control": "no-store" } })

/** What the request carries, read as this. */
const body = <A, I>(schema: Schema.Codec<A, I>) =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest
		return yield* Effect.mapError(
			Effect.flatMap(request.json, Schema.decodeUnknownEffect(schema)),
			() => new Answered({ status: 400, message: UNREAD }),
		)
	})

/** `checkfu`: undefined where the workspace has no agent service, which is where the bots run. */
export const makeBotGroupRoutes = (
	board: Board,
	checkfu: Checkfu | undefined,
	told: Effect.Effect<void> = Effect.void,
) => {
	const actorOf = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = yield* Effect.mapError(
			Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
			() => new Answered({ status: 401, message: "Signed out" }),
		)
		const at = yield* Clock.currentTimeMillis
		return yield* askBoard(() => board.bots.admit(email, null, "screen", at))
	})
	const host =
		checkfu === undefined
			? Effect.fail(
					new Answered({
						status: 409,
						message: "This workspace has no agent service, so bots can't answer.",
					}),
				)
			: Effect.succeed(checkfu)

	/** Does what a kept message asks of the host: a new chat is started by the server's tending; a chat that has begun is written to now. */
	const deliver = (sent: GroupSend) =>
		Effect.gen(function* () {
			if (sent._tag === "Start") {
				yield* told
				return
			}
			const service = yield* host
			const chat = yield* askBoard(() => board.hosted.chat(sent.chat))
			if (chat === undefined || chat.run === null) {
				return yield* new Answered({ status: 409, message: "That conversation is still starting." })
			}
			yield* service.message(chat.run, sent.text, [], undefined, undefined)
			const at = yield* Clock.currentTimeMillis
			yield* askBoard(() => {
				board.hosted.touched(sent.chat, at)
				board.hosted.stood(sent.chat, "working", at)
			})
			yield* told
		})

	const list = Effect.flatMap(actorOf, (actor) =>
		Effect.map(
			askBoard(() => board.botGroups.list(actor)),
			(groups) => shown({ groups }),
		),
	)
	const make: Answer = Effect.gen(function* () {
		const actor = yield* actorOf
		const { key, ...input } = yield* body(Made)
		const made = yield* askBoard(() => board.botGroups.create(input, actor, key))
		return shown(yield* askBoard(() => board.botGroups.view(made.id, actor)), 201)
	})
	const view = (id: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			return shown(yield* askBoard(() => board.botGroups.view(id, actor)))
		})
	const edit = (id: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const given = yield* body(Edited)
			yield* askBoard(() =>
				board.botGroups.edit(id, given.field, given.was, given.to, actor, given.key),
			)
			return shown(yield* askBoard(() => board.botGroups.view(id, actor)))
		})
	const say = (id: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const given = yield* body(Said)
			// the host is needed to answer: said before anything is kept
			yield* host
			const sent = yield* askBoard(() => board.botGroups.say(id, given.text, actor, given.to))
			yield* deliver(sent)
			return shown(yield* askBoard(() => board.botGroups.view(id, actor)), 202)
		})
	const take = (id: string, seq: number): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const service = yield* host
			const group = yield* askBoard(() => board.botGroups.view(id, actor))
			const turn = group.turns.find((each) => each.seq === seq)
			if (turn === undefined || turn._tag !== "PassOffered") {
				return yield* new Answered({
					status: 404,
					message: "That suggestion isn't waiting for a yes.",
				})
			}
			// what the suggesting bot last answered, as the host has it: quoted, never kept
			const fromChat = group.members.find((member) => member.bot === turn.from)?.chat ?? null
			const run =
				fromChat === null
					? null
					: ((yield* askBoard(() => board.hosted.chat(fromChat)))?.run ?? null)
			const quoted =
				run === null
					? ""
					: ((yield* Effect.orElseSucceed(service.latest(run), () => undefined))?.said ?? "")
			const sent = yield* askBoard(() => board.botGroups.take(id, seq, quoted, actor))
			yield* deliver(sent)
			return shown(yield* askBoard(() => board.botGroups.view(id, actor)))
		})
	const decline = (id: string, seq: number): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			yield* askBoard(() => board.botGroups.decline(id, seq, actor))
			return shown(yield* askBoard(() => board.botGroups.view(id, actor)))
		})

	const route = (path: string, method: string): Answer | undefined => {
		if (path === GROUPS) {
			return method === "GET" ? list : method === "POST" ? make : undefined
		}
		const pass = PASS.exec(path)
		if (pass !== null && method === "POST") {
			const [, id, seq, what] = pass
			return what === "take" ? take(id ?? "", Number(seq)) : decline(id ?? "", Number(seq))
		}
		const one = ONE.exec(path)
		if (one !== null) {
			const [, id, messages] = one
			if (messages === "messages") {
				return method === "POST" ? say(id ?? "") : undefined
			}
			return method === "GET" ? view(id ?? "") : method === "PUT" ? edit(id ?? "") : undefined
		}
		return undefined
	}

	/** Answers a group's route, or None when the path is not one. */
	return (path: string, method: string) =>
		Option.map(Option.fromUndefinedOr(route(path, method)), (answer) =>
			answer.pipe(
				Effect.catchTags({
					Answered: (refused) =>
						Effect.succeed(
							HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
						),
					CheckfuError: () =>
						Effect.succeed(
							HttpServerResponse.jsonUnsafe(
								{ error: "The agent service couldn't be reached just now: try again." },
								{ status: 502 },
							),
						),
				}),
				answeringFault("groups: a group's request failed", "Kira couldn't do that for the group."),
			),
		)
}

export { GroupId }

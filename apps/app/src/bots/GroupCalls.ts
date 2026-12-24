import { GroupTo } from "@kira/board/BotGroups"
import { GroupApi } from "@kira/wire/GroupApi"
import { Effect, Layer, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { UiHttpApi, UiRpc } from "effect/ui"
import { Api } from "@kira/board/Api"
import { AppCommand } from "../AppCommand.ts"
import { KiraClient } from "../kira/Client.ts"
import { BotChatsMine } from "../kira/HostedBots.ts"
import { call } from "../CodeRun.ts"
import { GroupClient } from "../GroupClient.ts"

// What a group's page reads and sends (Groups.ts), in a file of its own: the app provides these
// from its start, and the page itself is fetched when it is opened.

/** The groups of this person's, newest used first. */
export class GroupsOf extends UiHttpApi.QueryService<GroupsOf>()("kira/GroupsOf", {
	api: GroupApi,
	client: GroupClient,
	group: "groups",
	endpoint: "list",
	staleTime: "5 seconds",
}) {}

/**
 * The caller has a member's chat of a group open, with the answer of `at` in it: the same
 * call as a chat's own, that also has the group's row and page read again.
 */
export class SeeGroupChat extends UiRpc.CommandService<SeeGroupChat>()("kira/SeeGroupChat", {
	group: Api,
	client: KiraClient,
	tag: "BotChatSeen",
	invalidates: () => [BotChatsMine, GroupsOf, GroupOf],
}) {}

/** Marks a conversation unread, with one bot or with several, to come back to. */
export class MarkUnread extends UiRpc.CommandService<MarkUnread>()("kira/MarkUnread", {
	group: Api,
	client: KiraClient,
	tag: "BotUnread",
	invalidates: () => [BotChatsMine, GroupsOf],
}) {}

/** One group, read again as its bots work: faster while one answers, or a message waits to go. */
export class GroupOf extends UiHttpApi.QueryService<GroupOf>()("kira/GroupOf", {
	api: GroupApi,
	client: GroupClient,
	group: "groups",
	endpoint: "one",
	args: { id: Schema.String },
	request: ({ id }) => ({ params: { id } }),
	staleTime: 0,
	refetchInterval: (result) =>
		AsyncResult.isSuccess(result) &&
		(result.value.speaking !== null || result.value.waiting.length > 0)
			? "2 seconds"
			: "8 seconds",
}) {}

const ONE = (id: string) => `/api/bots/groups/${encodeURIComponent(id)}`

/** Makes a group of the person's own bots. */
export class MakeGroup extends AppCommand.Service<MakeGroup>()("kira/MakeGroup", {
	args: {
		title: Schema.String,
		bots: Schema.Array(Schema.String),
		lead: Schema.String,
		/** a conversation of the caller's own to keep as the first member's, when a chat grows */
		chats: Schema.optional(Schema.Array(Schema.String)),
	},
	success: Schema.String,
	error: Schema.String,
	invalidates: () => [GroupsOf],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const random = yield* SecureRandom.SecureRandom
			return ({
				title,
				bots,
				lead,
				chats,
			}: {
				readonly title: string
				readonly bots: ReadonlyArray<string>
				readonly lead: string
				readonly chats?: ReadonlyArray<string> | undefined
			}) =>
				Effect.gen(function* () {
					const id = `group_${(yield* random.ulid).toLowerCase()}`
					const key = yield* random.uuidV4()
					yield* call(
						http,
						HttpClientRequest.post("/api/bots/groups").pipe(
							HttpClientRequest.bodyJsonUnsafe({ id, title, bots, lead, chats, key }),
						),
						Schema.Unknown,
					)
					return id
				})
		}),
	).pipe(Layer.provide(SecureRandom.layerWebCrypto))
}

/** Adds a bot of the person's own to their group. */
export class AddGroupMember extends AppCommand.Service<AddGroupMember>()("kira/AddGroupMember", {
	args: { id: Schema.String, bot: Schema.String },
	success: Schema.Void,
	error: Schema.String,
	invalidates: ({ id }) => [GroupOf.entry({ id }), GroupsOf],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const random = yield* SecureRandom.SecureRandom
			return ({ id, bot }) =>
				Effect.gen(function* () {
					const key = yield* random.uuidV4()
					return yield* call(
						http,
						HttpClientRequest.post(ONE(id) + "/members").pipe(
							HttpClientRequest.bodyJsonUnsafe({ bot, key }),
						),
						Schema.Unknown,
					)
				})
		}),
	).pipe(Layer.provide(SecureRandom.layerWebCrypto))
}

/**
 * How a group stands once a bot was taken out: put away when it was down to one bot, and who is in
 * it, with the conversation each has. Where the person goes next is read from this, as the server
 * answered it, and not from what the page read before.
 */
export const GroupAfterRemoval = Schema.Struct({
	archived: Schema.Boolean,
	members: Schema.Array(Schema.Struct({ bot: Schema.String, chat: Schema.NullOr(Schema.String) })),
})

/** Takes a bot out of the person's group. */
export class RemoveGroupMember extends AppCommand.Service<RemoveGroupMember>()(
	"kira/RemoveGroupMember",
	{
		args: { id: Schema.String, bot: Schema.String },
		success: GroupAfterRemoval,
		error: Schema.String,
		invalidates: ({ id }) => [GroupOf.entry({ id }), GroupsOf],
	},
) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const random = yield* SecureRandom.SecureRandom
			return ({ id, bot }) =>
				Effect.gen(function* () {
					const key = yield* random.uuidV4()
					return yield* call(
						http,
						HttpClientRequest.delete(ONE(id) + `/members/${encodeURIComponent(bot)}`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ key }),
						),
						GroupAfterRemoval,
					)
				})
		}),
	).pipe(Layer.provide(SecureRandom.layerWebCrypto))
}

/** Writes to the group: to those chosen or named, or, for null, as the group says. */
export class SayToGroup extends AppCommand.Service<SayToGroup>()("kira/SayToGroup", {
	args: { id: Schema.String, text: Schema.String, to: Schema.NullOr(GroupTo) },
	success: Schema.Void,
	error: Schema.String,
	invalidates: ({ id }) => [GroupOf.entry({ id }), GroupsOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, text, to }) =>
					call(
						http,
						HttpClientRequest.post(`${ONE(id)}/messages`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ text, ...(to === null ? {} : { to }) }),
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

/** Gives a message nobody has to a bot of the group. */
export class GiveToBot extends AppCommand.Service<GiveToBot>()("kira/GiveToBot", {
	args: { id: Schema.String, seq: Schema.Int, bot: Schema.String },
	success: Schema.Void,
	error: Schema.String,
	invalidates: ({ id }) => [GroupOf.entry({ id }), GroupsOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, seq, bot }) =>
					call(
						http,
						HttpClientRequest.post(`${ONE(id)}/unheard/${seq}`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ bot }),
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

/** Changes who answers in a group, or its instructions: each change a line of its history. */
export class EditGroup extends AppCommand.Service<EditGroup>()("kira/EditGroup", {
	args: {
		id: Schema.String,
		changes: Schema.Array(
			Schema.Struct({
				field: Schema.Literals(["answers", "instructions"]),
				was: Schema.String,
				to: Schema.String,
			}),
		),
	},
	success: Schema.Void,
	error: Schema.String,
	invalidates: ({ id }) => [GroupOf.entry({ id }), GroupsOf],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const random = yield* SecureRandom.SecureRandom
			return ({ id, changes }) =>
				Effect.forEach(
					changes,
					(change) =>
						Effect.flatMap(random.uuidV4(), (key) =>
							call(
								http,
								HttpClientRequest.put(ONE(id)).pipe(
									HttpClientRequest.bodyJsonUnsafe({ ...change, key }),
								),
								Schema.Unknown,
							),
						),
					{ discard: true },
				)
		}),
	).pipe(Layer.provide(SecureRandom.layerWebCrypto))
}

/** Takes back a message that still waits for the group's bots. Once its bot has it, it says so. */
export class TakeBackFromGroup extends AppCommand.Service<TakeBackFromGroup>()(
	"kira/TakeBackFromGroup",
	{
		args: { id: Schema.String, seq: Schema.Int },
		success: Schema.Void,
		error: Schema.String,
		invalidates: ({ id }) => [GroupOf.entry({ id })],
	},
) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, seq }) =>
					call(http, HttpClientRequest.delete(`${ONE(id)}/waiting/${seq}`), Schema.Unknown).pipe(
						Effect.asVoid,
					),
		),
	)
}

/** Says yes or no to a bot's suggestion that another answers next. */
export class AnswerPass extends AppCommand.Service<AnswerPass>()("kira/AnswerPass", {
	args: { id: Schema.String, seq: Schema.Int, yes: Schema.Boolean },
	success: Schema.Void,
	error: Schema.String,
	invalidates: ({ id }) => [GroupOf.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, seq, yes }) =>
					call(
						http,
						HttpClientRequest.post(`${ONE(id)}/passes/${seq}/${yes ? "take" : "decline"}`),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

/** Puts a group away. */
export class PutAwayGroup extends AppCommand.Service<PutAwayGroup>()("kira/PutAwayGroup", {
	args: { id: Schema.String },
	success: Schema.Void,
	error: Schema.String,
	invalidates: ({ id }) => [GroupOf.entry({ id }), GroupsOf],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const random = yield* SecureRandom.SecureRandom
			return ({ id }: { id: string }) =>
				Effect.flatMap(random.uuidV4(), (key) =>
					call(
						http,
						HttpClientRequest.put(ONE(id)).pipe(
							HttpClientRequest.bodyJsonUnsafe({ field: "archived", was: false, to: true, key }),
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
				)
		}),
	).pipe(Layer.provide(SecureRandom.layerWebCrypto))
}

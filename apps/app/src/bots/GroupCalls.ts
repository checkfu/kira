import { GroupListed, GroupView } from "@kira/board/BotGroups"
import { Effect, Layer, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Query } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { call } from "../CodeRun.ts"

// What a group's page reads and sends (Groups.ts), in a file of its own: the app provides these
// from its start, and the page itself is fetched when it is opened.

const Listed = Schema.Struct({ groups: Schema.Array(GroupListed) })

const ONE = (id: string) => `/api/bots/groups/${encodeURIComponent(id)}`

/** The groups of this person's, newest used first. */
export class GroupsOf extends Query.Service<GroupsOf>()("kira/GroupsOf", {
	args: {},
	success: Listed,
	error: Schema.String,
	staleTime: "5 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) => () => call(http, HttpClientRequest.get("/api/bots/groups"), Listed),
		),
	)
}

/** One group, read again as its bots work: faster while one answers. */
export class GroupOf extends Query.Service<GroupOf>()("kira/GroupOf", {
	args: { id: Schema.String },
	success: GroupView,
	error: Schema.String,
	staleTime: 0,
	refetchInterval: (result) =>
		AsyncResult.isSuccess(result) && result.value.speaking !== null ? "2 seconds" : "8 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					call(http, HttpClientRequest.get(ONE(id)), GroupView),
		),
	)
}

/** Makes a group of the person's own bots. */
export class MakeGroup extends AppCommand.Service<MakeGroup>()("kira/MakeGroup", {
	args: { title: Schema.String, bots: Schema.Array(Schema.String), lead: Schema.String },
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
			}: {
				title: string
				bots: ReadonlyArray<string>
				lead: string
			}) =>
				Effect.gen(function* () {
					const id = `group_${(yield* random.ulid).toLowerCase()}`
					const key = yield* random.uuidV4()
					yield* call(
						http,
						HttpClientRequest.post("/api/bots/groups").pipe(
							HttpClientRequest.bodyJsonUnsafe({ id, title, bots, lead, key }),
						),
						Schema.Unknown,
					)
					return id
				})
		}),
	).pipe(Layer.provide(SecureRandom.layerWebCrypto))
}

/** Writes to the group: to the bot chosen, or the one the words name, or the lead. */
export class SayToGroup extends AppCommand.Service<SayToGroup>()("kira/SayToGroup", {
	args: { id: Schema.String, text: Schema.String, to: Schema.NullOr(Schema.String) },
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

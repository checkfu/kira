import { Api } from "@kira/board/Api"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "@kira/board/Handlers"
import { Refused } from "@kira/board/Refused"
import { Effect, Layer, Schema } from "effect"
import { Headers } from "effect/http"
import { RpcClient, RpcTest } from "effect/rpc"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { DeclineAsked, RejectHunk, SetEmoji } from "../src/Kira.ts"
import { KiraClient } from "../src/kira/Client.ts"
import { askedOver } from "../src/services.ts"
import { BEA } from "./world.ts"

// UIX-8: a command derived from its RPC sends its arguments as they are. These three hold one more
// than the RPC takes, to say what to read again, so each says what it sends.

const SendsMessage = UiSchema.TaggedEnum({ Settled: {} })
const settled = Command.match({
	onSuccess: () => SendsMessage.Settled(),
	onFailure: () => SendsMessage.Settled(),
})

const Sends = Html.component({
	name: "Sends",
	model: Schema.Struct({}),
	message: SendsMessage,
}).make({
	init: ($) =>
		$.set({}).run(
			SetEmoji.make({
				message: "message_a",
				homeType: "issue",
				home: "issue_a",
				emoji: "👍",
				on: true,
			}).pipe(settled),
			RejectHunk.make({ doc: "doc_a", suggestion: "suggestion_a", i: 2 }).pipe(settled),
			DeclineAsked.make({ id: "ask_abcd", bot: `agent_${"a".repeat(32)}` }).pipe(settled),
		),
	update: ($) => $.model,
	view: (h) => h.div,
})

describe("a command with an argument its RPC doesn't take", () => {
	it("sends the RPC what it does take", async () => {
		const sent: Array<readonly [string, object]> = []
		const heard = (tag: string, payload: object) =>
			Effect.suspend(() => {
				sent.push([tag, payload])
				return Effect.fail(new Refused({ tag: "Unavailable", message: "Heard." }))
			})
		const client = Layer.effect(KiraClient, RpcTest.makeClient(Api)).pipe(
			Layer.provide(
				served(
					Effect.sync(() => ({
						...handlers(makeBoard(memory()), PLAIN_HEADERS),
						EmojiSet: (payload: object) => heard("EmojiSet", { ...payload }),
						HunkReject: (payload: object) => heard("HunkReject", { ...payload }),
						SecretAskDecline: (payload: object) => heard("SecretAskDecline", { ...payload }),
					})),
				),
			),
			Layer.provideMerge(
				Layer.succeed(RpcClient.CurrentHeaders, Headers.fromInput({ [ACTOR_HEADER]: BEA })),
			),
		)
		await Effect.gen(function* () {
			yield* HtmlPlay.make(Sends, {})
			yield* TestHost.settle
		}).pipe(
			Effect.scoped,
			Effect.provide(askedOver(client).pipe(Layer.provideMerge(TestHost.layer()))),
			Effect.runPromise,
		)
		assert.sameDeepMembers(sent, [
			["EmojiSet", { message: "message_a", emoji: "👍", on: true }],
			["HunkReject", { suggestion: "suggestion_a", i: 2 }],
			["SecretAskDecline", { id: "ask_abcd" }],
		])
	})
})

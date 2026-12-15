import { Api } from "@kira/board/Api"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "@kira/board/Handlers"
import { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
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

/** What the workspace heard: each RPC's payload, as it came. */
type Heard =
	| {
			readonly tag: "EmojiSet"
			readonly message: string
			readonly emoji: string
			readonly on: boolean
	  }
	| { readonly tag: "HunkReject"; readonly suggestion: string; readonly i: number }
	| { readonly tag: "SecretAskDecline"; readonly id: string }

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
		const sent: Array<Heard> = []
		// the gate lets a member through to these handlers, and no one else
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		const hear = (heard: Heard) =>
			Effect.suspend(() => {
				sent.push(heard)
				return Effect.fail(new Refused({ tag: "Unavailable", message: "Heard." }))
			})
		const client = Layer.effect(KiraClient, RpcTest.makeClient(Api)).pipe(
			Layer.provide(
				served(
					Effect.sync(() => ({
						...handlers(board, PLAIN_HEADERS),
						EmojiSet: (payload: Omit<Extract<Heard, { tag: "EmojiSet" }>, "tag">) =>
							hear({ tag: "EmojiSet", ...payload }),
						HunkReject: (payload: Omit<Extract<Heard, { tag: "HunkReject" }>, "tag">) =>
							hear({ tag: "HunkReject", ...payload }),
						SecretAskDecline: (payload: Omit<Extract<Heard, { tag: "SecretAskDecline" }>, "tag">) =>
							hear({ tag: "SecretAskDecline", ...payload }),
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
			{ tag: "EmojiSet", message: "message_a", emoji: "👍", on: true },
			{ tag: "HunkReject", suggestion: "suggestion_a", i: 2 },
			{ tag: "SecretAskDecline", id: "ask_abcd" },
		])
	})
})

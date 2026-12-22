import { Api } from "@kira/board/Api"
import { shownOf } from "@kira/board/Approvals"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "@kira/board/Handlers"
import { dayOf, person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { SecureRandom } from "effect/crypto"
import { Headers } from "effect/http"
import { RpcClient, RpcTest } from "effect/rpc"
import { Command, UiSchema, UiRpc } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, it } from "vitest"
import {
	AnswerApprovals,
	ApprovalAnswered,
	ApprovalsOf,
	GetMe,
	LabelsOf,
	RefreshAll,
} from "../src/Kira.ts"
import { ApprovalsPastOf } from "../src/kira/Notices.ts"
import { KiraClient } from "../src/kira/Client.ts"
import { failureText } from "../src/kira/Selectors.ts"
import { BEA, world } from "./world.ts"

const ids = ["approval_one", "approval_two"]
const batch = { ids, yes: false }
const results = Schema.Array(ApprovalAnswered)
const CommandResult = UiSchema.TaggedEnum({ Answer: {}, Done: { answers: results } })
const Events = UiSchema.TaggedEnum({ Requested: {}, Finished: { answers: results } })

const Cards = Html.component({
	name: "TestCards",
	props: Schema.Struct({ parent: Schema.Boolean }),
	model: Schema.Struct({}),
	message: CommandResult,
	events: Events,
}).make({
	init: () => ({}),
	update: ($, message) =>
		CommandResult.match(message, {
			Answer: () =>
				$.props.parent
					? $.emit(Events.Requested())
					: $.run(
							AnswerApprovals.make(batch).pipe(
								Command.map((answers) => CommandResult.Done({ answers })),
							),
						),
			Done: ({ answers }) => $.emit(Events.Finished({ answers })),
		}),
	view: (h) => h.button.on("click", CommandResult.Answer()).children("Deny both"),
})

class Owned extends Command.Service<Owned>()("test/Owned", {
	success: results,
	invalidates: () => [ApprovalsOf, ApprovalsPastOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(KiraClient),
			(client) => () =>
				Effect.forEach(ids, (id) =>
					UiRpc.wrap(client.ApprovalAnswer({ id, yes: false })).pipe(
						Effect.match({
							onSuccess: ({ state, result }) => ApprovalAnswered.Settled({ id, state, result }),
							onFailure: (failure) => ApprovalAnswered.NotTaken({ id, why: failureText(failure) }),
						}),
					),
				),
		),
	)
}

const Message = UiSchema.TaggedEnum({
	Navigate: {},
	Requested: {},
	Finished: { answers: results },
	Refresh: {},
})
const Session = Html.component({
	name: "TestSession",
	props: Schema.Struct({ parent: Schema.Boolean }),
	model: Schema.Struct({ open: Schema.Boolean, said: Schema.String }),
	message: Message,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		current: { query: ApprovalsOf, args: () => ({}) },
		past: { query: ApprovalsPastOf, args: () => ({ take: 10 }) },
		labels: { query: LabelsOf, args: () => ({ archived: false }) },
	},
}).make({
	init: () => ({ open: true, said: "No result" }),
	update: ($, message) =>
		Message.match(message, {
			Navigate: () => $.evolve({ open: !$.model.open }),
			Requested: () =>
				$.run(Owned.make({}).pipe(Command.map((answers) => Message.Finished({ answers })))),
			Finished: ({ answers }) =>
				$.evolve({
					said: answers.map((a) => (a._tag === "Settled" ? a.state : "refused")).join(", "),
				}),
			Refresh: () => $.run(RefreshAll.make({}).pipe(Command.asNoop)),
		}),
	view: (h, m) =>
		h.main.children(
			h.button.on("click", Message.Navigate()).children("Navigate"),
			h.button.on("click", Message.Refresh()).children("Refresh"),
			h.p.children(m.said),
			h.p.children(Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email ?? "Loading"),
			m.open &&
				Cards(h, {
					key: "cards",
					props: { parent: h.props.parent },
					onEmit: {
						Requested: () => Message.Requested(),
						Finished: ({ answers }) => Message.Finished({ answers }),
					},
				}),
		),
})

const other = "ada@example.com"
const fixture = (mixed: boolean) => {
	const at = Date.now()
	const { board } = world((made) => {
		made.people.invite(other, person(BEA, 2))
		made.people.join(other, "Ada", person(other, 3))
		const bot = `agent_${"c".repeat(32)}`
		made.bots.connect(bot, "Claude", person(BEA, 1))
		for (const id of mixed ? ids.slice(0, 1) : ids) {
			const filed = { title: id }
			made.approvals.ask(
				{
					id,
					bot,
					for: BEA,
					day: dayOf(at),
					why: "Review",
					held: { command: "IssueFile", input: JSON.stringify(filed), key: id },
					shown: shownOf("IssueFile", filed),
				},
				at,
			)
		}
	})
	const gate = Deferred.makeUnsafe<void>()
	const sent: Array<string> = []
	const reads = { current: 0, past: 0, labels: 0 }
	const answers = handlers(board, PLAIN_HEADERS)
	const client = Layer.effect(KiraClient, RpcTest.makeClient(Api)).pipe(
		Layer.provide(
			served(
				Effect.succeed({
					...answers,
					ApprovalAnswer: (...args: Parameters<typeof answers.ApprovalAnswer>) =>
						Effect.suspend(() => {
							sent.push(args[0].id)
							return Effect.andThen(Deferred.await(gate), answers.ApprovalAnswer(...args))
						}),
					Approvals: (...args: Parameters<typeof answers.Approvals>) => {
						reads.current++
						return answers.Approvals(...args)
					},
					ApprovalsPast: (...args: Parameters<typeof answers.ApprovalsPast>) => {
						reads.past++
						return answers.ApprovalsPast(...args)
					},
					Labels: (...args: Parameters<typeof answers.Labels>) => {
						reads.labels++
						return answers.Labels(...args)
					},
				}),
			),
		),
	)
	const layer = Layer.mergeAll(
		Owned.layer,
		AnswerApprovals.layer,
		ApprovalsOf.layer,
		ApprovalsPastOf.layer,
		LabelsOf.layer,
		GetMe.layer,
		RefreshAll.layer,
	).pipe(
		Layer.provide(client),
		Layer.provide(SecureRandom.layerWebCrypto),
		Layer.provideMerge(TestHost.layer()),
		Layer.provideMerge(
			Layer.succeed(RpcClient.CurrentHeaders, Headers.fromInput({ [ACTOR_HEADER]: BEA })),
		),
	)
	return {
		sent,
		reads,
		layer,
		gate,
		states: () => ids.map((id) => board.approvals.stateAt(id, at)),
	}
}

for (const parent of [false, true]) {
	it(`tears down the ${parent ? "session" : "page"} before releasing the first server response`, async () => {
		const { sent, layer, gate, states } = fixture(false)
		await Effect.gen(function* () {
			yield* Effect.scoped(
				Effect.gen(function* () {
					const page = yield* HtmlPlay.make(Session, { parent })
					yield* page.expect(Locator.text(BEA)).toExist()
					yield* page.click(Locator.text("Deny both"))
					assert.deepStrictEqual(sent, ids.slice(0, 1))
				}),
			)
			const next = yield* HtmlPlay.make(Session, { parent }).pipe(
				Effect.provideService(
					RpcClient.CurrentHeaders,
					Headers.fromInput({ [ACTOR_HEADER]: other }),
				),
			)
			yield* next.expect(Locator.text(other)).toExist()
			yield* Deferred.succeed(gate, undefined)
			yield* TestHost.settle
			yield* next.expect(Locator.text("No result")).toExist()
			assert.deepStrictEqual(sent, parent ? ids.slice(0, 1) : ids)
			assert.deepStrictEqual(states(), parent ? ["asked", "asked"] : ["denied", "denied"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
	for (const mixed of [false, true]) {
		it(`reports ${mixed ? "mixed" : "successful"} results after leaving a ${parent ? "session" : "page"} batch`, async () => {
			const { sent, reads, layer, gate, states } = fixture(mixed)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Session, { parent })
				yield* page.click(Locator.text("Deny both"))
				assert.deepStrictEqual(sent, ids.slice(0, 1))
				yield* page.click(Locator.text("Navigate"))
				yield* Deferred.succeed(gate, undefined)
				yield* TestHost.settle
				assert.deepStrictEqual(sent, ids)
				assert.deepStrictEqual(states(), ["denied", mixed ? undefined : "denied"])
				assert.deepStrictEqual(reads, { current: 2, past: 2, labels: 1 })
				const expected = parent ? (mixed ? "denied, refused" : "denied, denied") : "No result"
				yield* page.expect(Locator.text(expected)).toExist()
				yield* page.click(Locator.text("Navigate"))
				yield* page.expect(Locator.text(expected)).toExist()
				yield* page.click(Locator.text("Refresh"))
				assert.deepStrictEqual(reads, { current: 3, past: 3, labels: 2 })
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})
	}
}

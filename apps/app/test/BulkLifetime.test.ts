import { Api } from "@kira/board/Api"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { SecureRandom } from "effect/crypto"
import { Headers } from "effect/http"
import { RpcClient, RpcTest } from "effect/rpc"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlPlay, TestHtmlHost } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, it } from "vitest"
import { EditIssues, GetMe, IssueGet } from "../src/Kira.ts"
import { KiraClient } from "../src/kira/Client.ts"
import { FaultNote } from "../src/FaultNote.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, world } from "./world.ts"

const Move = UiSchema.TaggedEnum({ Move: {}, Done: {} })
const List = Html.component({ name: "List", model: Schema.Struct({}), message: Move }).make({
	init: () => ({}),
	update: ($, message) =>
		Move.match(message, {
			Move: () =>
				$.run(
					EditIssues.make({
						edits: ["a", "b"].map((id, i) => ({
							id,
							number: i + 1,
							field: "status" as const,
							was: "backlog",
							to: "triage",
						})),
					}).pipe(Command.match({ onSuccess: () => Move.Done(), onFailure: () => Move.Done() })),
				),
			Done: () => $.model,
		}),
	view: (h) => h.button.on("click", Move.Move()).children("Move both"),
})
const Route = UiSchema.TaggedEnum({ Leave: {} })
const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({ open: Schema.Boolean }),
	message: Route,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		detail: { query: IssueGet, args: () => ({ number: 1 }) },
	},
}).make({
	init: () => ({ open: true }),
	update: ($) => $.evolve({ open: false }),
	view: (h, model) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				Toaster(h, {
					children: h.div.children(
						FaultNote(h, { key: "fault" }),
						h.p.children(
							Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email ?? "Loading",
						),
						h.p.children(
							Option.getOrUndefined(AsyncResult.value(h.queries.detail))?.issue.status ?? "Loading",
						),
						model.open && List(h, { key: "list" }),
						h.button.on("click", Route.Leave()).children("Leave"),
					),
				}),
		}),
})

const other = "ada@example.com"
const fixture = () => {
	const { board } = world((made) => {
		made.people.invite(other, person(BEA, 3))
		made.people.join(other, "Ada", person(other, 4))
		made.issues.file({ id: "a", title: "First" }, person(BEA, 1), "a")
		made.issues.file({ id: "b", title: "Changed elsewhere", status: "todo" }, person(BEA, 2), "b")
	})
	const gate = Deferred.makeUnsafe<void>()
	const answers = handlers(board, PLAIN_HEADERS)
	let batches = 0
	let reads = 0
	const client = Layer.effect(KiraClient, RpcTest.makeClient(Api)).pipe(
		Layer.provide(
			served(
				Effect.succeed({
					...answers,
					IssueGet: (...args: Parameters<typeof answers.IssueGet>) => {
						reads++
						return answers.IssueGet(...args)
					},
					IssueEditMany: (...args: Parameters<typeof answers.IssueEditMany>) =>
						Effect.suspend(() => {
							batches++
							return Effect.andThen(Deferred.await(gate), answers.IssueEditMany(...args))
						}),
				}),
			),
		),
	)
	const layer = Layer.mergeAll(
		GetMe.layer,
		EditIssues.layer,
		IssueGet.layer,
		TestHtmlHost.layer(),
	).pipe(
		Layer.provide(client),
		Layer.provide(SecureRandom.layerWebCrypto),
		Layer.provideMerge(TestHost.layer()),
		Layer.provideMerge(
			Layer.succeed(RpcClient.CurrentHeaders, Headers.fromInput({ [ACTOR_HEADER]: BEA })),
		),
	)
	return { board, layer, gate, batches: () => batches, reads: () => reads }
}
it("finishes a bulk move after leaving the list, refreshes the detail and reports the rejected row", async () => {
	const { board, layer, gate, batches, reads } = fixture()
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(Stage, {})
		yield* page.expect(Locator.text("backlog")).toExist()
		yield* page.click(Locator.text("Move both"))
		yield* page.expect(Locator.text("triage")).toExist()
		yield* page.click(Locator.text("Leave"))
		yield* page.expect(Locator.text("Move both")).toBeAbsent()
		assert.strictEqual(board.issues.get("a")?.status, "backlog")
		const before = reads()
		yield* Deferred.succeed(gate, undefined)
		yield* TestHost.settle
		assert.strictEqual(batches(), 1)
		assert.isAbove(reads(), before)
		assert.strictEqual(board.issues.get("a")?.status, "triage")
		assert.strictEqual(board.issues.get("b")?.status, "todo")
		yield* page.expect(Locator.text("triage")).toExist()
		yield* page.expect(Locator.text("Issue #2 was not changed")).toExist()
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
})

it("keeps one actor for a move already sent and never shows its refusal to the next person", async () => {
	const { board, layer, gate, batches } = fixture()
	await Effect.gen(function* () {
		yield* Effect.scoped(
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Stage, {})
				yield* page.expect(Locator.text("backlog")).toExist()
				yield* page.click(Locator.text("Move both"))
				assert.strictEqual(batches(), 1)
			}),
		)
		const next = yield* HtmlPlay.make(Stage, {}).pipe(
			Effect.provideService(RpcClient.CurrentHeaders, Headers.fromInput({ [ACTOR_HEADER]: other })),
		)
		yield* next.expect(Locator.text(other)).toExist()
		yield* next.expect(Locator.text("backlog")).toExist()
		yield* Deferred.succeed(gate, undefined)
		yield* TestHost.settle
		assert.strictEqual(batches(), 1)
		assert.strictEqual(board.issues.get("a")?.status, "triage")
		assert.strictEqual(board.history("issue", "a").at(-1)?.by, BEA)
		yield* next.expect(Locator.text("Issue #2 was not changed")).toBeAbsent()
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
})

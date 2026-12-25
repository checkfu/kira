import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { describe, it } from "vitest"
import { InboxApproval } from "../src/InboxApproval.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN by a tester on live: each card waiting for a yes at the top of the inbox had an Approve twice
// as wide as its word, the rest of it the room of a keycap kept hidden. (That the empty words don't
// show under a waiting card is InboxEmpty.test.ts.)

const MAX = `agent_${"d".repeat(32)}`

const TheInbox = Html.component({
	name: "TheInbox",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () => InboxApproval(h, { key: "approval", props: { id: "appr_one" } }),
						}),
				}),
		}),
})

/** Bea's workspace, with her bot holding a change for her yes. */
const workspace = () =>
	world((board) => {
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 2), null)
		board.approvals.ask(
			{
				id: "appr_one",
				bot: MAX,
				for: BEA,
				day: new Date().toISOString().slice(0, 10),
				why: "It archives an issue.",
				held: {
					command: "IssueArchive",
					input: JSON.stringify({ issue: "KIR-1" }),
					key: "key-appr_one",
				},
				shown: "IssueArchive\nissue: KIR-1",
			},
			Date.now(),
		)
	})

describe("the inbox, with a change waiting for a yes", () => {
	it("draws its Approve as the kit's button: its word, with no keycap's room beside it", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Approve" })).toHaveText("Approve")
		}).pipe(Effect.scoped, Effect.provide(workspace().layer), Effect.runPromise)
	})

	it("says what came of one that was answered elsewhere, and by whom", async () => {
		const { board, layer } = workspace()
		board.approvals.settle("appr_one", "denied", BEA, Date.now(), null)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page
				.expect(HtmlLocator.role("status"))
				.toHaveText("You answered. Denied: nothing ran.")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

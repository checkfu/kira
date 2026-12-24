import { dayOf, person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, describe, it, vi } from "vitest"
import { ApprovalCards } from "../src/ApprovalCards.ts"
import { NOT_COPIED } from "../src/Clipboard.ts"
import { AnswerApproval } from "../src/Kira.ts"
import { LinkMade } from "../src/LinkMade.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A yes to an agent's DesignShare is the one answer that holds the link it made: the person is given
// it on a notice that stays, and is told before the yes what it opens.

const CLAUDE = `agent_${"c".repeat(32)}`
const LINK = `https://door.example/s/${"a".repeat(64)}`

const Page = Html.component({
	name: "Page",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		Toaster(h, {
			children: [
				ApprovalCards(h, { key: "cards", props: { whenNone: null } }),
				LinkMade(h, { key: "link-made" }),
			],
		}),
})

const asked = () =>
	world((board) => {
		board.bots.connect(CLAUDE, "Claude", person(BEA, 1))
		const at = Date.now()
		board.approvals.ask(
			{
				id: "approval_share",
				bot: CLAUDE,
				for: BEA,
				day: dayOf(at),
				why: "Claude asks to share a design outside this workspace.",
				held: { command: "DesignShare", input: '{"design":"f"}', key: "s1" },
				shown: "Design: Home screen\nShows: The design as it changes\nStops working: In 7 days",
			},
			at,
		)
	})

afterEach(() => {
	vi.unstubAllGlobals()
})

describe("a public link made by a yes", () => {
	it("says what it opens before the yes, then gives the link to copy", async () => {
		const { board, layer } = asked()
		const copied: Array<string> = []
		const answers = AnswerApproval.toLayer(
			Effect.succeed(({ id }) =>
				Effect.sync(() => {
					const approval = board.approvals.get(id) ?? assert.fail("no approval")
					return { ...approval, state: "used" as const, result: "Made a public link.", link: LINK }
				}),
			),
		)
		vi.stubGlobal("navigator", {
			clipboard: {
				writeText: (text: string) => {
					copied.push(text)
					return copied.length > 1 ? Promise.resolve() : Promise.reject(new Error("not allowed"))
				},
			},
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Make a public link to Home screen")).toExist()
			yield* page.expect(Locator.text("In 7 days")).toExist()
			yield* page
				.expect(Locator.text("Anyone with the link sees it, without signing in."))
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Approve" }))
			yield* page.expect(Locator.text("Public link made")).toExist()
			// a browser that refuses the clipboard doesn't cost the link
			yield* page.click(HtmlLocator.role("button", { name: "Copy link" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text(NOT_COPIED)).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Copy link" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Copied the public link")).toExist()
			assert.deepStrictEqual(copied, [LINK, LINK])
		}).pipe(Effect.scoped, Effect.provide([layer, answers]), Effect.runPromise)
	})
})

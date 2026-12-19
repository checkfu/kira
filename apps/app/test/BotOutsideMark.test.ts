import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { OUTSIDE_TOOL_NOTE, readTitle, UNTRUSTED_TITLE } from "../src/Outside.ts"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN 2026-12-18 (KIR-860): a reply of its person's own, trusted bot carried "from outside" for good,
// only because the bot holds a tool whose words are from outside. The board marks such words as it
// always has; the thread draws the mark where it means something to its reader: a bot its person
// does not trust still wears it.

const TheIssue = Html.component({
	name: "TheIssue",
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
						Toaster(h, { children: [IssuePage(h, { key: "page", props: { number: 1 } })] }),
				}),
		}),
})

const MAX = `agent_${"d".repeat(32)}`

const repliedBy = (trusted: boolean) =>
	world((board) => {
		board.bots.connect(MAX, "Max", person(BEA, 2), { trusted })
		board.connections.start(
			{ id: "c1", owner: MAX, server: "https://tools.example.com/mcp" },
			person(BEA, 2),
			"k-start",
		)
		board.connections.checked(
			"c1",
			{ attempt: 1, ok: true, tools: [{ name: "search", description: "Finds.", readOnly: true }] },
			3,
		)
		board.connections.confirm(
			"c1",
			board.connections.get("c1")?.foundDigest ?? "",
			["search"],
			person(BEA, 3),
			"k-confirm",
		)
		board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 4), "k1")
		board.messages.post(
			{ id: "m1", homeType: "issue", home: "issue_a", body: "Done, it was the cache." },
			board.bots.admit(BEA, MAX, "mcp", 5),
			"m1",
		)
	})

describe("the mark on a bot's reply", () => {
	it("is not drawn for a trusted bot of its person that only holds a tool, and says not trusted for one not trusted", async () => {
		for (const [trusted, drawn] of [
			[true, false],
			[false, true],
		] as const) {
			const { layer } = repliedBy(trusted)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheIssue, {})
				yield* page.expect(Locator.text("Done, it was the cache.")).toExist()
				const mark = Locator.inside(Locator.tag("article"), Locator.text("not trusted"))
				const note = Locator.attr("title", OUTSIDE_TOOL_NOTE)
				if (drawn) {
					yield* page.expect(mark).toHaveCount(1)
					yield* page.expect(Locator.attr("title", UNTRUSTED_TITLE)).toHaveCount(1)
					yield* page.expect(note).toBeAbsent()
				} else {
					yield* page.expect(mark).toBeAbsent()
					// nothing on the line, and the fact one hover away
					yield* page.expect(note).toHaveCount(1)
				}
			}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		}
	})

	// SEEN 2026-12-18 (KIR-860): the hover of a trusted bot marked for what it read that day said it
	// "reads outside content"; it names what it read
	it("names what a trusted bot's session read that day, when that marked its reply", async () => {
		const { layer } = world((board) => {
			board.bots.connect(MAX, "Max", person(BEA, 2), { trusted: true })
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 4), "k1")
			board.bots.mark(MAX, 5, "KIR-9")
			board.messages.post(
				{ id: "m1", homeType: "issue", home: "issue_a", body: "Done, it was the cache." },
				board.bots.admit(BEA, MAX, "mcp", 6),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("Done, it was the cache.")).toExist()
			yield* page.expect(Locator.attr("title", readTitle("KIR-9"))).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

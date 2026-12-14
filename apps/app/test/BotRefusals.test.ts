import type { Board } from "@kira/board/Board"
import type { RefusalTag } from "@kira/board/Refused"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { Refused } from "../src/bots/Refused.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The Refused screen of the Bots app on a real board in memory: a list as the others are, a row
// a command, what it tried before why it was refused.

const TheRefused = Html.component({
	name: "TheRefused",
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
							view: () => Refused(h, { key: "page" }),
						}),
				}),
		}),
})

const refused = (board: Board, command: string, tag: RefusalTag) =>
	board.refusals.note(command, tag, { by: BEA, kind: "person", for: null, door: null, at: 1 })

describe("bots: refused", () => {
	it("says so when nothing was refused", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRefused, {})
			yield* page.expect(Locator.text("Nothing has been refused")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lists each refused command as a row: what it tried, why, and who sent it", async () => {
		const { layer } = world((board) => {
			refused(board, "IssueEdit", "NotFound")
			refused(board, "IssueSetStatus", "BadInput")
			refused(board, "AutomationRunRetry", "BadInput")
			refused(board, "TableDiscard", "Changed")
			refused(board, "RowsOpen", "NeedsApproval")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRefused, {})
			yield* page.expect(HtmlLocator.role("treegrid", { name: "Refused commands" })).toExist()
			// the command in words, not as the board names it: a screen's edit says which record
			yield* page.expect(Locator.text("Changing an issue")).toExist()
			// the door's command in the words a chat says it with, naming the field it changes
			yield* page.expect(Locator.text("Changing an issue's status")).toExist()
			// a screen's own command in words of its own
			yield* page.expect(Locator.text("Retrying an automation's run")).toExist()
			yield* page.expect(Locator.text("Discarding a new table")).toExist()
			// any other command's name made into words
			yield* page.expect(Locator.text("Rows open")).toExist()
			yield* page.expect(Locator.text("This waits for a person's approval.")).toExist()
			// each reason twice: the row's note, and the phone's second line, where it leads
			yield* page.expect(Locator.text("That value can't be used here.")).toHaveCount(4)
			yield* page.expect(Locator.text("That isn't here. It may have been removed.")).toHaveCount(2)
			yield* page.expect(Locator.text("Sent by")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

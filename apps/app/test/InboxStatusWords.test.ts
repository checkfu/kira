import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on the stage: someone moved first's issue to In Review, and the row said only "Sam Second
// changed its status". The row says where it went: "Sam Second moved it to In Review".

const ADA = "ada@example.com"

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
							view: () => InboxNotices(h, { key: "inbox", props: { shows: "all", open: null } }),
						}),
				}),
		}),
})

describe("a status change in the inbox", () => {
	it("says where the issue went, in the status's own name", async () => {
		const { layer } = world((board) => {
			board.people.invite(ADA, person(BEA, 2))
			board.people.join(ADA, "Ada", person(ADA, 2))
			board.issues.file(
				{ id: "t", title: "Fix the sign-in page", status: "todo" },
				person(BEA, 3),
				"t",
			)
			board.issues.edit("t", "status", "todo", "in_review", person(ADA, 4), "t-status")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(Locator.text("Ada moved it to In Review", { exact: false })).toExist()
			yield* page.expect(Locator.text("in_review", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("says where a project went, in its own status's name", async () => {
		const { layer } = world((board) => {
			board.people.invite(ADA, person(BEA, 2))
			board.people.join(ADA, "Ada", person(ADA, 2))
			board.projects.create({ id: "p", title: "Launch" }, person(BEA, 3), "p")
			board.projects.edit("p", "status", "backlog", "started", person(ADA, 4), "p-status")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(Locator.text("Ada moved it to In Progress", { exact: false })).toExist()
			yield* page.expect(Locator.text("started", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

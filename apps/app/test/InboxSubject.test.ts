import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { InboxSubject } from "../src/InboxSubject.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// What an inbox row opens beside the inbox, on a real board in memory.

const ADA = "ada@example.com"

/** The panel as the shell draws it, for the notice the test names. */
const stage = (notice: string) =>
	Html.component({
		name: "TheSubject",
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
								view: () =>
									InboxSubject(h, {
										key: "subject",
										props: { notice, shows: "all", site: "https://kira.test" },
									}),
							}),
					}),
			}),
	})

describe("what an inbox row opens", () => {
	it("a notice about a doc opens the doc, and links to the doc's own page", async () => {
		const { board, layer } = world((board) => {
			board.people.invite(ADA, person(BEA, 1))
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.docs.create(
				{ id: `doc_${"a".repeat(32)}`, title: "Plan", text: `Ask @${BEA} first.\n` },
				person(ADA, 2),
				"k1",
			)
		})
		const [notice] = board.notices.inbox(BEA).entries
		assert.deepStrictEqual([notice?.subjectType, notice?.reason], ["doc", "mention"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(String(notice?.id)), {})
			yield* page.expect(HtmlLocator.label("Title")).toHaveValue("Plan")
			yield* page
				.expect(HtmlLocator.role("link", { name: "Open on its own" }))
				.toHaveAttribute("href", `/doc/doc_${"a".repeat(32)}`)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN on the stage: a mention on a table's row opened a panel holding only a link, "Open" and
	// the table's name; the row and the message were one more click away.
	it("a mention on a table's row opens the row beside the inbox, at the message", async () => {
		const { board, layer } = world((board) => {
			board.people.invite(ADA, person(BEA, 1))
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.tables.create({ id: "t1", title: "Launch tasks" }, person(ADA, 2), "k-t1")
			board.tables.addField(
				"t1",
				{ id: "f_name", name: "Name", kind: "text" },
				person(ADA, 3),
				"k-f1",
			)
			board.tables.addRow(
				{ id: "r1", table: "t1", cells: { f_name: "Write the post" } },
				person(ADA, 4),
				"k-r1",
			)
			board.messages.post(
				{ id: "m1", homeType: "row", home: "r1", body: `@${BEA} can you take this?` },
				person(ADA, 5),
				"m1",
			)
		})
		const [notice] = board.notices.inbox(BEA).entries
		assert.deepStrictEqual(
			[notice?.subjectType, notice?.reason, notice?.message],
			["row", "mention", "m1"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(String(notice?.id)), {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Write the post" })).toExist()
			// the panel's own head names the row, as the list does, not its table
			yield* page.expect(Locator.text("Write the post · Launch tasks")).toExist()
			yield* page.expect(Locator.text("can you take this?", { exact: false })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Open Launch tasks" })).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Open on its own" }))
				.toHaveAttribute("href", "/row/r1#message-m1")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN in a bug bash: a mention in a channel opened a panel holding only "Open general", one more
	// press away from the words. The panel shows the message in its thread, to read and answer there
	it("a mention in a channel opens the message in its thread beside the inbox, to answer there", async () => {
		const { board, layer } = world((board) => {
			board.people.invite(ADA, person(BEA, 1))
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.channels.create({ id: "c1", title: "general" }, person(ADA, 2), "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: `@${BEA} can you look?` },
				person(ADA, 2),
				"m1",
			)
		})
		const [notice] = board.notices.inbox(BEA).entries
		assert.deepStrictEqual(
			[notice?.subjectType, notice?.reason, notice?.message],
			["channel", "mention", "m1"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(String(notice?.id)), {})
			yield* page.expect(Locator.text("can you look?", { exact: false })).toExist()
			yield* page.expect(HtmlLocator.label("Write a reply")).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Open general" })).toBeAbsent()
			// the inbox keeps its keys: nothing in the panel takes the caret on its own
			const { host } = yield* TestHost.TestHost
			assert.deepStrictEqual(
				host
					.mounts()
					.filter((m) => m.mount.name === "Composer.FocusDraft")
					.map((m) => m.mount.args),
				[{ focus: false }],
			)
			yield* page
				.expect(HtmlLocator.role("link", { name: "Open on its own" }))
				.toHaveAttribute("href", "/chat/c1?thread=m1#message-m1")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

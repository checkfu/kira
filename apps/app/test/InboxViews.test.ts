import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The list's own tools stand in its heading as small icon buttons: unread only is one button, on or
// off, and the lists (All, Mentions, Assigned, Approvals) are a filter menu whose picks are addresses.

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

/** Ada names Bea in two channels: two unread rows. */
const seeded = () =>
	world((board) => {
		board.people.invite(ADA, person(BEA, 2))
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
		board.channels.create({ id: "c2", title: "launch" }, person(BEA, 2), "c2")
		board.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: `@${BEA} one` },
			person(ADA, 3),
			"m1",
		)
		board.messages.post(
			{ id: "m2", homeType: "channel", home: "c2", body: `@${BEA} two` },
			person(ADA, 4),
			"m2",
		)
	})

const unreadOnly = HtmlLocator.role("button", { name: "Unread only" })
const row = (name: RegExp) => HtmlLocator.role("link", { name })

describe("the inbox's heading", () => {
	it("shows the unread ones alone while its button is on, and every one again when it is off", async () => {
		const { board, layer } = seeded()
		const read = board.notices.inbox(BEA).entries.find((entry) => entry.subject === "c1")
		board.notices.mark(read?.id ?? 0, "read", person(BEA, 5))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(unreadOnly).toHaveAttribute("aria-pressed", "false")
			yield* page.expect(row(/general/u)).toExist()
			yield* page.click(unreadOnly)
			yield* page.expect(unreadOnly).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(row(/general/u)).toBeAbsent()
			yield* page.expect(row(/launch/u)).toExist()
			yield* page.click(unreadOnly)
			yield* page.expect(row(/general/u)).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("opens a list's own address when the filter menu picks it, with its count", async () => {
		const { layer } = seeded()
		const url = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Mentions (2)" }))
			yield* TestHost.settle
			return (yield* Effect.service(Router.Router)).location().url
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.strictEqual(url, "/inbox/mentions")
	})
})

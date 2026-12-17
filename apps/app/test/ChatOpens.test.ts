import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { afterEach, assert, describe, it, vi } from "vitest"
import { ChatPage } from "../src/ChatPage.ts"
import { opening } from "../src/LastChannel.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN by the owner: Chat opened on a list of channels, beside a sidebar listing the same ones.
// It opens in a channel: the last one this browser was in, else #general, else the first.

const Chat = Html.component({
	name: "Chat",
	props: Schema.Struct({ id: Schema.NullOr(Schema.String) }),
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
							view: () => ChatPage(h, { key: "page", props: { id: h.props.id } }),
						}),
				}),
		}),
})

const channels = () =>
	world((board) => {
		board.channels.create({ id: "c1", title: "design" }, person(BEA, 2), "c1")
		board.channels.create({ id: "c2", title: "general" }, person(BEA, 3), "c2")
	})

/** a browser that keeps what it is given, as wide or as narrow as asked */
const browser = (phone: boolean, last?: string) => {
	const kept = new Map<string, string>(last === undefined ? [] : [["chat-last-channel", last]])
	vi.stubGlobal("localStorage", {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => void kept.set(key, value),
	})
	vi.stubGlobal("matchMedia", () => ({ matches: phone }))
	return kept
}
afterEach(() => void vi.unstubAllGlobals())

const landed = (id: string | null) => {
	const { layer } = channels()
	return Effect.gen(function* () {
		const page = yield* HtmlPlay.make(Chat, { id })
		yield* page.expect(Locator.text(id === "c1" ? "design" : "general")).toExist()
		const at = yield* Router.currentRoute(AppRoute)
		return at._tag === "Channel" ? at.params.id : at._tag
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
}

describe("the channel Chat opens", () => {
	const all = [
		{ id: "d", title: "", direct: true },
		{ id: "a", title: "design", direct: false },
		{ id: "g", title: "General", direct: false },
	]
	it("is the last one, else the first, and none when there is none: no channel is favoured by its name", () => {
		assert.strictEqual(opening(all, "a"), "a")
		assert.strictEqual(opening(all, "d"), "d")
		assert.strictEqual(opening(all, "archived since"), "a")
		// a channel someone called general is no better than another
		assert.strictEqual(opening([all[0]!, all[2]!, all[1]!], null), "g")
		assert.strictEqual(opening(all.slice(0, 2), null), "a")
		assert.strictEqual(opening(all.slice(0, 1), null), null)
	})

	it("opens the first channel in a browser that was in no channel yet", async () => {
		browser(false)
		assert.strictEqual(await landed(null), "c1")
	})

	it("opens the channel this browser was last in", async () => {
		browser(false, "c1")
		assert.strictEqual(await landed(null), "c1")
	})

	it("stays on its list on a phone, which has no sidebar beside it", async () => {
		browser(true, "c1")
		assert.notInclude(["c1", "c2"], await landed(null))
	})

	it("keeps the channel a person is in as the one to open next", async () => {
		const kept = browser(false)
		await landed("c1")
		assert.strictEqual(kept.get("chat-last-channel"), "c1")
	})
})

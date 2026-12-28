import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"
import { world } from "./world.ts"

// Words half written are kept in the tab under the place they go to. A box may be told of another
// place while words are in it, as when a project is picked for a new session: they are kept there
// from then on, and no more where they were, or they would be back in that box after being sent.

const field = HtmlLocator.role("textbox", { name: "Start a session" })

/** A page with the box, told where its words go. */
const Page = Html.component({
	name: "ComposerDraftMovesPage",
	props: Schema.Struct({ draftKey: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.div([
			Composer(h, {
				key: "start",
				props: { label: "Start a session", draftKey: h.props.draftKey },
				onEmit: () => undefined,
			}),
		]),
})

/** This tab's session storage. */
const kept = new Map<string, string>()
beforeEach(() => {
	kept.clear()
	vi.stubGlobal("sessionStorage", {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => {
			kept.set(key, value)
		},
		removeItem: (key: string) => {
			kept.delete(key)
		},
	})
})
afterEach(() => {
	vi.unstubAllGlobals()
})

/** Waits out the pause after which words are kept. */
const rested = Effect.promise(
	() =>
		new Promise<void>((done) => {
			setTimeout(done, 400)
		}),
)

describe("words half written in a box that is told of another place", () => {
	it("are kept there, and no more where they were", () =>
		Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, { draftKey: "ada:none" })
			yield* page.type(field, "Fix the login bug")
			yield* rested
			assert.deepStrictEqual([...kept.keys()], ["composer-draft:ada:none"])
			page.root.setProps({ draftKey: "ada:web" })
			yield* TestHost.settle
			yield* rested
			yield* page.expect(field).toHaveValue("Fix the login bug")
			assert.deepStrictEqual([...kept.keys()], ["composer-draft:ada:web"])
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise))
})

it("keeps the latest words on reload before typing rests, and never revives a cleared draft", () =>
	Effect.gen(function* () {
		const tab = new EventTarget()
		vi.stubGlobal("addEventListener", tab.addEventListener.bind(tab))
		vi.stubGlobal("removeEventListener", tab.removeEventListener.bind(tab))
		const page = yield* HtmlPlay.make(Page, { draftKey: "ada:web" })
		yield* page.type(field, "Compare")
		yield* page.type(field, "Compare both replies")
		yield* TestHost.settle
		tab.dispatchEvent(new Event("pagehide"))
		assert.strictEqual(
			kept.get("composer-draft:ada:web"),
			JSON.stringify({ text: "Compare both replies" }),
		)
		yield* page.type(field, "")
		yield* TestHost.settle
		tab.dispatchEvent(new Event("pagehide"))
		assert.strictEqual(kept.size, 0)
	}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise))

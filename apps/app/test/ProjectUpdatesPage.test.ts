import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ProjectUpdates } from "../src/ProjectUpdates.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A project's Updates tab on a real board in memory: the project's bar and column, as on its
// Overview, and the update's field ready when the reader came to write one.

/** The Updates tab as the shell draws it, come to by its tab or by "Post an update". */
const updatesOf = (write: boolean) =>
	Html.component({
		name: "TheUpdates",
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
								view: () => ProjectUpdates(h, { key: "page", props: { id: "p1", write } }),
							}),
					}),
			}),
	})

const seeded = () =>
	world((board) => {
		board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
	})

/** What the update's field was asked as the tab opened: the host records mounts, not runs them. */
const asked = (write: boolean) =>
	Effect.gen(function* () {
		yield* HtmlPlay.make(updatesOf(write), {})
		const { host } = yield* TestHost.TestHost
		return host
			.mounts()
			.filter((m) => m.mount.name === "Composer.FocusDraft")
			.map((m) => m.mount.args)
	}).pipe(Effect.scoped, Effect.provide(withOutside(seeded().layer)), Effect.runPromise)

describe("a project's Updates tab", () => {
	it("keeps the project's actions in the bar, and names the health a choice for the update", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(updatesOf(false), {})
			yield* page.expect(HtmlLocator.role("button", { name: "Copy project link" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Star" })).toExist()
			yield* page.expect(HtmlLocator.role("radiogroup", { name: "Health" })).toExist()
			// Archive is in More, as on every record's bar
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive project" }))
			yield* TestHost.settle
			assert.isTrue(board.projects.get("p1")?.archived)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("gives the update's field the caret when the reader came to write one, and not otherwise", async () => {
		assert.deepStrictEqual(await asked(true), [{ focus: true }])
		assert.deepStrictEqual(await asked(false), [{ focus: false }])
	})
})

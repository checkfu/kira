import { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { Docs, People, UpdatesOf } from "../src/Kira.ts"
import { NowProvider } from "../src/Now.ts"
import { ProjectDocs } from "../src/ProjectDocs.ts"
import { ProjectUpdates } from "../src/ProjectUpdates.ts"
import { Members } from "../src/settings/Members.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The rest of the places whose read can fail: Settings' members, a project's docs and a project's
// updates. Each says its empty words as a plain line, so the check in FailedReads.test.ts does not
// see them; here each is drawn on a real board in memory whose one read fails.

/** A read that fails, as with the workspace away. */
const down = () => Effect.fail(new Refused({ tag: "Unavailable", message: "Not now." }))

// Each place as the shell draws it: under the words, the clock and the toasts.

const TheMembers = Html.component({
	name: "TheMembers",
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
						ToastProvider(h, { props: {}, view: () => Members(h, { key: "members", props: {} }) }),
				}),
		}),
})

const TheProjectDocs = Html.component({
	name: "TheProjectDocs",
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
							view: () => ProjectDocs(h, { key: "docs", props: { id: "p1" } }),
						}),
				}),
		}),
})

const TheProjectUpdates = Html.component({
	name: "TheProjectUpdates",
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
							view: () => ProjectUpdates(h, { key: "updates", props: { id: "p1" } }),
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k-p1")
	})

describe("a read that failed, in the rest of the places", () => {
	it("says it couldn't load the members, and not that no one has joined", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheMembers, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("Couldn't load the members")).toExist()
			yield* page.expect(Locator.text("No one has joined yet.")).toHaveCount(0)
			yield* page.expect(Locator.text("0 people")).toHaveCount(0)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), People.toLayer(Effect.succeed(down)))),
			Effect.runPromise,
		)
	})

	it("says the members when the directory was read", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheMembers, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("1 person")).toExist()
			yield* page.expect(Locator.text("Couldn't load the members")).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("says it couldn't load a project's docs, and not that it has none", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProjectDocs, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("Couldn't load the docs")).toExist()
			yield* page.expect(Locator.text("No docs in this project yet.")).toHaveCount(0)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), Docs.toLayer(Effect.succeed(down)))),
			Effect.runPromise,
		)
	})

	it("says a project has no docs when the read gave none", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProjectDocs, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("No docs in this project yet.")).toExist()
			yield* page.expect(Locator.text("Couldn't load the docs")).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("says it couldn't load a project's updates, and not that it has none", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProjectUpdates, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("Couldn't load the updates")).toExist()
			yield* page.expect(Locator.text("No updates yet.")).toHaveCount(0)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), UpdatesOf.toLayer(Effect.succeed(down)))),
			Effect.runPromise,
		)
	})

	it("says a project has no updates when the read gave none", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProjectUpdates, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("No updates yet.")).toExist()
			yield* page.expect(Locator.text("Couldn't load the updates")).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

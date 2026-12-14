import { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { EditIssue, EditProject } from "../src/Kira.ts"
import { NowProvider } from "../src/Now.ts"
import { ProjectPage } from "../src/ProjectPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A description whose save fails: the words typed are still in its field, with why under it,
// on a real board in memory whose one write is made to fail.

const WHY = "Not now."
const down = () => Effect.fail(new Refused({ tag: "Unavailable", message: WHY }))

/** The first issue's page as the shell draws it: under the words, the clock and the toasts. */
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
						ToastProvider(h, {
							props: {},
							view: () => IssuePage(h, { key: "page", props: { number: 1 } }),
						}),
				}),
		}),
})

/** The project's page, the same way. */
const TheProject = Html.component({
	name: "TheProject",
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
							view: () => ProjectPage(h, { key: "page", props: { id: "p1" } }),
						}),
				}),
		}),
})

const field = Locator.tag("textarea").pipe(Locator.and(Locator.attr("aria-label", "Description")))
const read = Locator.attr("title", "Edit description")

describe("a description whose save failed", () => {
	it("on an issue: the words typed are still in the field, with why, and nothing was kept", async () => {
		const { board, layer } = world((board) => {
			board.issues.file(
				{ id: "issue_a", title: "Ship it", description: "Old words" },
				person(BEA, 2),
				"k1",
			)
		})
		const services = Layer.merge(withOutside(layer), EditIssue.toLayer(Effect.succeed(down)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(read)
			yield* TestHost.settle
			yield* page.type(field, "New words")
			yield* page.blur(field)
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("alert")).toHaveText(WHY)
			yield* page.expect(field).toHaveValue("New words")
			assert.strictEqual(board.issues.get("issue_a")?.description, "Old words")
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it("on an issue whose save is kept: the words are read again, as before", async () => {
		const { board, layer } = world((board) => {
			board.issues.file(
				{ id: "issue_a", title: "Ship it", description: "Old words" },
				person(BEA, 2),
				"k1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(read)
			yield* TestHost.settle
			yield* page.type(field, "New words")
			yield* page.blur(field)
			yield* TestHost.settle
			yield* page.expect(field).toBeAbsent()
			yield* page.expect(read).toHaveText(/New words/u)
			yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
			assert.strictEqual(board.issues.get("issue_a")?.description, "New words")
			// and it opens again, over the words now kept
			yield* page.click(read)
			yield* TestHost.settle
			yield* page.expect(field).toHaveValue("New words")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("on a project: the words typed are still in the field, with why, and nothing was kept", async () => {
		const { board, layer } = world((board) => {
			board.projects.create(
				{ id: "p1", title: "Launch", description: "Old words" },
				person(BEA, 2),
				"k1",
			)
		})
		const services = Layer.merge(withOutside(layer), EditProject.toLayer(Effect.succeed(down)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(read)
			yield* TestHost.settle
			yield* page.type(field, "New words")
			yield* page.blur(field)
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("alert")).toHaveText(WHY)
			yield* page.expect(field).toHaveValue("New words")
			assert.strictEqual(board.projects.get("p1")?.description, "Old words")
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})
})

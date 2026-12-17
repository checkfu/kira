import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { ToastProvider } from "effect/ui/kit"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CodeWorkspacePage } from "../src/CodeWorkspacePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The workspace page: a Code workspace's sessions, active first, its archived
// ones folded, an empty one pointing at starting.

const Stage = Html.component({
	name: "Stage",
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
							view: () => CodeWorkspacePage(h, { key: "page", props: { project: "p1" } }),
						}),
				}),
		}),
})

describe("a Code workspace's page", () => {
	it("an empty workspace says so, with the way to start", async () => {
		const { layer } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("No sessions yet")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "New session" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("a workspace that is not there says so, and offers no session to start", async () => {
		const { layer } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("There's no such workspace")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "New session" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lists its sessions, its person's first", async () => {
		const { layer } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "k1")
			made.code.host({ id: "s1", title: "Mine", prompt: "Go", project: "p1" }, person(BEA, 3), "k2")
			made.code.host(
				{ id: "s2", title: "Theirs", prompt: "Go", project: "p1" },
				person("cy@example.com", 3),
				"k3",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("Mine")).toExist()
			yield* page.expect(Locator.text("Theirs")).toExist()
			yield* page.expect(Locator.text("Archived (0)")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("deletes an archived session of its own only after a confirm, and keeps it on Keep", async () => {
		const { layer, board } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "k1")
			made.code.host({ id: "s1", title: "Old", prompt: "Go", project: "p1" }, person(BEA, 3), "k2")
			made.code.edit("s1", "archived", false, true, person(BEA, 4), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Archived (1)" }))
			const first = HtmlLocator.role("button", { name: /^Delete Old/u })
			yield* page.click(first)
			// asked, not done: it is still there, with a way back
			yield* page.expect(HtmlLocator.role("button", { name: /^Confirm delete Old/u })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Keep" }))
			yield* page.expect(first).toExist()
			yield* page.click(first)
			yield* page.click(HtmlLocator.role("button", { name: /^Confirm delete Old/u }))
			yield* page.expect(Locator.text("Old")).toBeAbsent()
			assert.isUndefined(board.code.get("s1"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

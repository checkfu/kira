import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { ChatPage } from "../src/ChatPage.ts"
import { NowProvider } from "../src/Now.ts"
import { ProjectPage } from "../src/ProjectPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A channel on a real board in memory: muted from its page, and about a project, where the
// project's page lists it.

const TheChannel = Html.component({
	name: "TheChannel",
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
							view: () => ChatPage(h, { key: "page", props: { id: "c1" } }),
						}),
				}),
		}),
})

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

describe("a channel's page", () => {
	it("mutes it for the reader, and sets the project it is about", async () => {
		const { board, layer } = world((made) => {
			made.projects.create({ id: "p1", title: "Billing" }, person(BEA, 2), "p1")
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 3), "c1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* page.click(HtmlLocator.role("button", { name: "Mute" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Unmute" })).toExist()
			assert.isTrue(board.channels.list(BEA).find((each) => each.id === "c1")?.muted)
			yield* page.change(HtmlLocator.label("About"), "p1")
			yield* page.expect(HtmlLocator.label("About")).toHaveValue("p1")
			assert.strictEqual(board.channels.get("c1")?.project, "p1")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a project's page", () => {
	it("lists the channels about it", async () => {
		const { layer } = world((made) => {
			made.projects.create({ id: "p1", title: "Billing" }, person(BEA, 2), "p1")
			made.channels.create({ id: "c1", title: "billing-talk" }, person(BEA, 3), "c1")
			made.channels.edit("c1", "project", null, "p1", person(BEA, 4), "about")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: /billing-talk/u }))
				.toHaveAttribute("href", "/chat/c1")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

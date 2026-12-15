import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { ProjectPage } from "../src/ProjectPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: a project's header was four loose round buttons (star, follow, copy link, archive), where
// an issue's is its star, Copy link and More. One rule for a record's header: its star and Copy
// link as icons, everything else named in one More, Archive in it. The star and More stand beside
// the breadcrumb, the link at the end of the bar.

/** The project's page as the shell draws it: under the words, the clock and the toasts. */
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
						Toaster(h, { children: [ProjectPage(h, { key: "page", props: { id: "p1" } })] }),
				}),
		}),
})

const header = HtmlLocator.role("toolbar", { name: "Project" })
const inHeader = (name: string) => Locator.inside(header, HtmlLocator.role("button", { name }))
const atEnd = HtmlLocator.role("toolbar", { name: "Project link" })

describe("a project's header", () => {
	it("is its star, Copy project link and More, and More names the rest, Archive in it", async () => {
		const { board, layer } = world((made) => {
			made.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "p1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.expect(inHeader("Star")).toExist()
			yield* page.expect(Locator.inside(header, HtmlLocator.role("button"))).toHaveCount(2)
			yield* page
				.expect(Locator.inside(atEnd, HtmlLocator.role("button", { name: "Copy project link" })))
				.toExist()
			yield* page.click(inHeader("More"))
			yield* page.expect(HtmlLocator.role("menuitemcheckbox", { name: "Follow" })).toExist()
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive project" }))
			yield* TestHost.settle
			assert.isTrue(board.projects.get("p1")?.archived)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

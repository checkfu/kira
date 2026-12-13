import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { AppShell } from "../src/ui/uicontext/components/AppShell.ts"
import { world } from "./world.ts"

// A page that is a canvas has the width: the sidebar steps aside while it shows, comes back when
// asked, and what a person keeps for the other pages stays as it was.

const Frame = Html.component({
	name: "Frame",
	model: Schema.Struct({}),
	message: Schema.Never,
	props: Schema.Struct({ wide: Schema.optional(Schema.String) }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		AppShell(h, {
			key: "shell",
			props: {
				label: "Designs",
				title: "App",
				...(h.props.wide !== undefined && { wide: h.props.wide }),
			},
			onEmit: {},
			slots: {
				rail: h.div.children("rail"),
				sidebar: h.nav.attrs({ "aria-label": "The list" }).children("list"),
				main: h.div.children("page"),
			},
		}),
})

// the button on the rail, and either button by its name
const onRail = Locator.attr("data-shell-region", "rail")
const showOnRail = HtmlLocator.role("button", { name: "Show designs" }).pipe(Locator.inside(onRail))
const hide = HtmlLocator.role("button", { name: "Hide designs" })

describe("a wide page in the frame", () => {
	it("starts with the sidebar out of the way, and brings it back when asked", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Frame, { wide: "design-a" })
			// out of the way: nothing offers to hide it
			yield* page.expect(hide).toBeAbsent()
			yield* page.click(showOnRail)
			yield* page.expect(hide).toExist()
			// a page that is not wide, then another design: aside again there
			page.root.setProps({})
			yield* TestHost.settle
			yield* page.expect(hide).toExist()
			page.root.setProps({ wide: "design-b" })
			yield* TestHost.settle
			yield* page.expect(hide).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("leaves the sidebar where it was on a page that is not wide", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Frame, {})
			yield* page.expect(hide).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

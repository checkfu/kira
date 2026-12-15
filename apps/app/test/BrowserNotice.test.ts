import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, describe, it, vi } from "vitest"
import { ShowBrowserNotice } from "../src/kira/Notices.ts"

// The browser's own notice says whether it was pressed, and whoever showed it opens what it is
// about in the app as it stands: the page is not loaded again.

/** The browser's notices, and the ones it has been asked to show. */
const standIn = (permission: NotificationPermission) => {
	const shown: Array<EventTarget> = []
	class Shown extends EventTarget {
		static readonly permission = permission
		constructor() {
			super()
			shown.push(this)
		}
		close() {
			this.dispatchEvent(new Event("close"))
		}
	}
	vi.stubGlobal("Notification", Shown)
	vi.stubGlobal("window", { focus: () => undefined })
	return shown
}

const Message = UiSchema.TaggedEnum({
	ClickedShow: {},
	Answered: { pressed: Schema.Boolean },
})

const Stage = Html.component({
	name: "NoticeStage",
	model: Schema.Struct({ said: Schema.String }),
	message: Message,
}).make({
	init: () => ({ said: "nothing yet" }),
	update: ($, message) =>
		Message.match(message, {
			ClickedShow: () =>
				$.run(
					ShowBrowserNotice.make({ title: "Max needs you", body: "It waits.", tag: "t" }).pipe(
						Command.map((pressed) => Message.Answered({ pressed })),
					),
				),
			Answered: ({ pressed }) => ({ said: pressed ? "pressed" : "let go" }),
		}),
	view: (h, model) =>
		h.main.children(
			h.button.on("click", Message.ClickedShow()).children("Show"),
			h.p.children(model.said),
		),
})

const says = (
	permission: NotificationPermission,
	does: (shown: ReadonlyArray<EventTarget>) => void,
	said: string,
) => {
	const shown = standIn(permission)
	return Effect.gen(function* () {
		const page = yield* HtmlPlay.make(Stage, {})
		yield* page.click(HtmlLocator.role("button", { name: "Show" }))
		does(shown)
		yield* TestHost.settle
		yield* page.expect(Locator.text(said)).toExist()
	}).pipe(
		Effect.scoped,
		Effect.provide([ShowBrowserNotice.layer, TestHost.layer()]),
		Effect.runPromise,
	)
}

describe("a notice the browser shows", () => {
	afterEach(() => vi.unstubAllGlobals())

	it("says it was pressed", () =>
		says("granted", ([one]) => one?.dispatchEvent(new Event("click")), "pressed"))

	it("says it was let go when it is closed", () =>
		says("granted", ([one]) => one?.dispatchEvent(new Event("close")), "let go"))

	it("is not shown where the person has not allowed them", () =>
		says("denied", () => undefined, "let go"))
})

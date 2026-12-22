import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, describe, it, vi } from "vitest"
import { ShowBrowserNotice } from "../src/kira/Notices.ts"

// The browser's own notice says whether it was pressed, and whoever showed it opens what it is
// about in the app as it stands: the page is not loaded again.

/** The browser's notices, and the ones it has been asked to show. */
const standIn = (permission: NotificationPermission, throws = false) => {
	const shown: Array<EventTarget> = []
	class Shown extends EventTarget {
		static readonly permission = permission
		constructor() {
			super()
			if (throws) {
				throw new Error("not available")
			}
			shown.push(this)
		}
		close() {
			this.dispatchEvent(new Event("close"))
		}
	}
	vi.stubGlobal("Notification", Shown)
	const focus = vi.fn()
	vi.stubGlobal("window", { focus })
	return {
		shown,
		focus,
		added: vi.spyOn(Shown.prototype, "addEventListener"),
		removed: vi.spyOn(Shown.prototype, "removeEventListener"),
		closed: vi.spyOn(Shown.prototype, "close"),
	}
}

const Message = UiSchema.TaggedEnum({
	ClickedShow: {},
	Canceled: {},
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
			Canceled: () => $.run(Command.interrupt(ShowBrowserNotice)),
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
	throws = false,
) => {
	const { shown, focus } = standIn(permission, throws)
	return Effect.gen(function* () {
		const page = yield* HtmlPlay.make(Stage, {})
		yield* page.click(HtmlLocator.role("button", { name: "Show" }))
		does(shown)
		yield* TestHost.settle
		yield* page.expect(Locator.text(said)).toExist()
		assert.strictEqual(focus.mock.calls.length, said === "pressed" ? 1 : 0)
	}).pipe(
		Effect.scoped,
		Effect.provide([ShowBrowserNotice.layer, TestHost.layer()]),
		Effect.runPromise,
	)
}

describe("a notice the browser shows", () => {
	afterEach(() => vi.unstubAllGlobals())

	for (const end of ["cancel", "unmount"] as const) {
		it(`disarms and closes a live notification on ${end}`, async () => {
			const { shown, focus, closed, added, removed } = standIn("granted")
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Stage, {})
				yield* page.click(HtmlLocator.role("button", { name: "Show" }))
				if (end === "cancel") {
					page.root.send(Message.Canceled())
					yield* TestHost.settle
					shown[0]?.dispatchEvent(new Event("click"))
				}
				yield* page.expect(Locator.text("nothing yet")).toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide([ShowBrowserNotice.layer, TestHost.layer()]),
				Effect.runPromise,
			)
			shown[0]?.dispatchEvent(new Event("click"))
			assert.strictEqual(focus.mock.calls.length, 0)
			assert.strictEqual(closed.mock.calls.length, 1)
			assert.deepStrictEqual(removed.mock.calls, added.mock.calls)
		})
	}

	it("finishes on error without routing", () =>
		says(
			"granted",
			([one]) => {
				one?.dispatchEvent(new Event("error"))
				one?.dispatchEvent(new Event("click"))
			},
			"let go",
		))
	it("handles a browser that rejects construction", () =>
		says("granted", () => undefined, "let go", true))

	it("says it was pressed", () =>
		says(
			"granted",
			([one]) => {
				one?.dispatchEvent(new Event("click"))
				one?.dispatchEvent(new Event("click"))
			},
			"pressed",
		))

	it("says it was let go when it is closed", () =>
		says(
			"granted",
			([one]) => {
				one?.dispatchEvent(new Event("close"))
				one?.dispatchEvent(new Event("click"))
			},
			"let go",
		))

	it("is not shown where the person has not allowed them", () =>
		says("denied", () => undefined, "let go"))
})

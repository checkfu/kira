import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { FileMenu } from "../src/design/FileMenu.ts"
import { FileTitle, NAME_SHOWN, Naming, NameStep, stepNaming } from "../src/design/FileTitle.ts"
import { showToast, Toaster, ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { BEA, world } from "./world.ts"

// A file's menu and its name over a real board, on a page that holds the name's field as a
// design's or a whiteboard's page does, and reads the file's name again when told: as such a
// page does when someone else renames the file.

const StageMessage = UiSchema.TaggedEnum({
	Read: { title: Schema.String },
	Naming: { step: NameStep },
})

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({ title: Schema.String, naming: Naming }),
	message: StageMessage,
}).make({
	init: () => ({ title: "Launch sketch", naming: NAME_SHOWN }),
	// by a key, not a button: a press elsewhere would take the caret out of the name's field
	subscriptions: () => [
		HtmlSubscription.onDocument("keydown", ({ key }) =>
			key === "F5" ? StageMessage.Read({ title: "Launch map" }) : undefined,
		),
	],
	update: ($, message) =>
		StageMessage.match(message, {
			Read: ({ title }) => $.evolve({ title }),
			Naming: ({ step }) => {
				const next = stepNaming($.model.naming, step, "w", (step) => StageMessage.Naming({ step }))
				const named = $.evolve({ naming: next.naming }).run(...next.commands)
				return next.said === null
					? named
					: named.send(
							ToastProvider,
							showToast({ id: "file:refused", title: next.said, variant: "danger" }),
						)
			},
		}),
	view: (h, model) =>
		h.div.children(
			h.h1.children(
				FileTitle(h, {
					title: model.title,
					archived: false,
					naming: model.naming,
					wrap: (step) => StageMessage.Naming({ step }),
				}),
			),
			FileMenu(h, {
				key: "file",
				props: { id: "w", title: model.title, archived: false, list: "whiteboards" },
				onEmit: (event) =>
					event._tag === "PickedRename"
						? StageMessage.Naming({ step: NameStep.Opened({ was: event.was }) })
						: undefined,
			}),
		),
})

// the toaster around the page, as the app's is, so what is said is on the page
const File = Html.component({
	name: "File",
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ Noop: {} }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => Toaster(h, { children: [Stage(h, { key: "stage" })] }),
})

const seeded = () =>
	world((board) => {
		board.docs.create({ id: "w", kind: "whiteboard", title: "Launch sketch" }, person(BEA, 2), "k1")
	})

describe("a file's menu and its name", () => {
	// SEEN on a phone: Rename opened and left without typing kept the field for good. Only Escape
	// closed it, and a phone has none: Archive and the rest were out of reach.
	it("shows the name again when its field is left as it was, by Enter or by leaving it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Rename" }))
			yield* page.blur(HtmlLocator.label("Name"))
			yield* page.expect(HtmlLocator.role("button", { name: "Launch sketch" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Rename" }))
			yield* page.keydown(HtmlLocator.label("Name"), "Enter")
			yield* page.expect(HtmlLocator.role("button", { name: "Launch sketch" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.docs.get("w")?.title, "Launch sketch")
	})

	// The name the field opened on travels with the save. Sent as the name read at Enter, a
	// teammate's rename that arrived while the field was open was written over with nobody told.
	it("does not write over a name someone else gave while its field was open", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Rename" }))
			// someone else names it, and the page reads the new name while the field is open
			board.docs.edit("w", "title", "Launch sketch", "Launch map", person(BEA, 20), "theirs")
			yield* page.press("F5")
			// the field keeps the name it opened on: what is typed over is what the person saw
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Launch sketch")
			yield* page.change(HtmlLocator.label("Name"), "Launch plan")
			yield* page.expect(HtmlLocator.label("Name")).toBeAbsent()
			// and they are told: the board's own words for a change it did not take
			yield* page.expect(Locator.text("Someone changed this since", { exact: false })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Launch map" }))
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Launch plan")
			yield* page.keydown(HtmlLocator.label("Name"), "Escape")
			yield* page.expect(HtmlLocator.role("button", { name: "Launch map" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.docs.get("w")?.title, "Launch map")
	})

	it("retries a refused name only when the recovered draft is confirmed", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "Launch sketch" }))
			board.docs.edit("w", "title", "Launch sketch", "Launch map", person(BEA, 20), "theirs")
			yield* page.press("F5")
			yield* page.change(HtmlLocator.label("Name"), "Launch plan")
			yield* page.click(HtmlLocator.role("button", { name: "Launch map" }))
			assert.strictEqual(board.docs.get("w")?.title, "Launch map")
			yield* page.keydown(HtmlLocator.label("Name"), "Enter")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.docs.get("w")?.title, "Launch plan")
	})
})

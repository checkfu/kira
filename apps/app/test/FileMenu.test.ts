import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { FileMenu } from "../src/design/FileMenu.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { BEA, world } from "./world.ts"

// A file's menu over a real board, on a page that reads the file's name again when told: as a
// design's or a whiteboard's page does when someone else renames the file.

const StageMessage = UiSchema.TaggedEnum({ Read: { title: Schema.String } })

const File = Html.component({
	name: "File",
	model: Schema.Struct({ title: Schema.String }),
	message: StageMessage,
}).make({
	init: () => ({ title: "Launch sketch" }),
	// by a key, not a button: a press elsewhere would take the caret out of the name's field
	subscriptions: () => [
		HtmlSubscription.onDocument("keydown", ({ key }) =>
			key === "F5" ? StageMessage.Read({ title: "Launch map" }) : undefined,
		),
	],
	update: ($, message) => $.evolve({ title: message.title }),
	view: (h, model) =>
		Toaster(h, {
			children: [
				h.div.children(
					FileMenu(h, {
						key: "file",
						props: { id: "w", title: model.title, archived: false, list: "whiteboards" },
					}),
				),
			],
		}),
})

const seeded = () =>
	world((board) => {
		board.docs.create({ id: "w", kind: "whiteboard", title: "Launch sketch" }, person(BEA, 2), "k1")
	})

describe("a file's menu", () => {
	// SEEN on a phone: Rename opened and left without typing kept the field for good. Only Escape
	// closed it, and a phone has none: Archive and the rest were out of reach.
	it("comes back when the name's field is left as it was, by Enter or by leaving it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(File, {})
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Rename" }))
			yield* page.blur(HtmlLocator.label("Name"))
			yield* page.expect(HtmlLocator.role("button", { name: "File" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Rename" }))
			yield* page.keydown(HtmlLocator.label("Name"), "Enter")
			yield* page.expect(HtmlLocator.role("button", { name: "File" })).toExist()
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
			yield* page.expect(HtmlLocator.role("button", { name: "File" })).toExist()
			// and they are told: the board's own words for a change it did not take
			yield* page.expect(Locator.text("Someone changed this since", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.docs.get("w")?.title, "Launch map")
	})
})

import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import {
	DESCRIPTION_MET,
	DescriptionOn,
	DescriptionSaves,
	NO_SAVES,
	settledSave,
} from "../src/DescriptionOn.ts"
import { only } from "../src/ui/uicontext/components/Emit.ts"
import { filePickerLayer } from "../src/ui/uicontext/components/FilePicker.core.ts"
import { BEA, world } from "./world.ts"

// A record's description is read, or edited: these follow it from one to the other and back,
// on a page that keeps what it is told to write as the record's page does.

const StageMessage = UiSchema.TaggedEnum({
	Changed: { description: Schema.String },
	/** someone else, on another page, wrote the description */
	OtherWrote: {},
})

const THEIRS = "Words by someone else"

/**
 * A description over a text the stage keeps, with how many times it was told to write. Each
 * write is kept at once, as a page's is when the board takes it.
 */
const stage = (text: string) =>
	Html.component({
		name: "Stage",
		model: Schema.Struct({ text: Schema.String, writes: Schema.Int, saves: DescriptionSaves }),
		message: StageMessage,
	}).make({
		init: () => ({ text, writes: 0, saves: NO_SAVES }),
		update: ($, message) =>
			StageMessage.match(message, {
				Changed: ({ description }) =>
					$.evolve({
						text: description,
						writes: $.model.writes + 1,
						saves: settledSave($.model.saves, true),
					}),
				OtherWrote: () => $.evolve({ text: THEIRS }),
			}),
		view: (h, model) =>
			h.div.children(
				h.output.attrs({ "aria-label": "Writes" }).children(String(model.writes)),
				h.output.attrs({ "aria-label": "Kept" }).children(model.text),
				DescriptionOn(h, {
					key: "description",
					props: { homeType: "issue", home: "i1", text: model.text, saves: model.saves },
					onEmit: only({
						Changed: ({ description }) => StageMessage.Changed({ description }),
					}),
				}),
			),
	})

const made = () =>
	world((board) => {
		board.issues.file({ id: "i1", title: "Fix login" }, person(BEA, 2), "i1")
	})

const field = Locator.tag("textarea").pipe(Locator.and(Locator.attr("aria-label", "Description")))
const read = Locator.attr("title", "Edit description")
const writes = HtmlLocator.label("Writes")

const kept = HtmlLocator.label("Kept")

/** The world's services, and a file picker with nothing to pick from, as a browser has. */
const services = () => Layer.merge(made().layer, filePickerLayer({}))

describe("a description", () => {
	it("is read until it is pressed, then edited; left untouched, it writes nothing", () =>
		Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("Old words"), {})
			yield* page.expect(read).toExist()
			yield* page.expect(field).toBeAbsent()
			// pressed: the same words, in a field that has the focus
			yield* page.click(read)
			yield* TestHost.settle
			yield* page.expect(field).toHaveValue("Old words")
			yield* page.expect(read).toBeAbsent()
			// left with nothing typed: read again, and nothing is written
			yield* page.blur(field)
			yield* page.expect(read).toExist()
			yield* page.expect(field).toBeAbsent()
			yield* page.expect(writes).toHaveText("0")
		}).pipe(Effect.scoped, Effect.provide(services()), Effect.runPromise))

	it("writes what was typed when its field is left, once, and is read again", () =>
		Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("Old words"), {})
			yield* page.click(read)
			yield* TestHost.settle
			yield* page.type(field, "New words")
			yield* page.expect(writes).toHaveText("0")
			yield* page.blur(field)
			yield* page.expect(writes).toHaveText("1")
			yield* page.expect(read).toHaveText(/New words/u)
			// edited again and typed back to what is kept: nothing more is written
			yield* page.click(read)
			yield* TestHost.settle
			yield* page.type(field, "Other")
			yield* page.type(field, "New words")
			yield* page.blur(field)
			yield* page.expect(writes).toHaveText("1")
		}).pipe(Effect.scoped, Effect.provide(services()), Effect.runPromise))

	it("with nothing written yet, shows its field at once, and typing there edits it", () =>
		Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(""), {})
			yield* page.expect(field).toExist()
			yield* page.expect(read).toBeAbsent()
			yield* page.focus(field)
			yield* page.type(field, "First words")
			yield* page.blur(field)
			yield* page.expect(writes).toHaveText("1")
			yield* page.expect(read).toHaveText(/First words/u)
		}).pipe(Effect.scoped, Effect.provide(services()), Effect.runPromise))
})

describe("a description two people have open", () => {
	it("typed in, then changed by the other: leaving does not replace theirs, and says so", () =>
		Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("Old words"), {})
			yield* page.click(read)
			yield* TestHost.settle
			yield* page.type(field, "Mine")
			// on their own page: this reader's field keeps the keyboard
			page.root.send(StageMessage.OtherWrote())
			yield* TestHost.settle
			yield* page.expect(Locator.text(DESCRIPTION_MET)).toExist()
			// leaving the field writes nothing: the other's words are still the ones kept
			yield* page.blur(field)
			yield* page.expect(writes).toHaveText("0")
			yield* page.expect(kept).toHaveText(THEIRS)
			yield* page.expect(field).toHaveValue("Mine")
			// the reader chooses theirs to go in: written once, and read again
			yield* page.click(HtmlLocator.role("button", { name: "Save mine" }))
			yield* page.expect(writes).toHaveText("1")
			yield* page.expect(kept).toHaveText("Mine")
			yield* page.expect(Locator.text(DESCRIPTION_MET)).toBeAbsent()
			yield* page.expect(read).toHaveText(/Mine/u)
		}).pipe(Effect.scoped, Effect.provide(services()), Effect.runPromise))

	it("the reader can let theirs go and see the other's", () =>
		Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("Old words"), {})
			yield* page.click(read)
			yield* TestHost.settle
			yield* page.type(field, "Mine")
			// on their own page: this reader's field keeps the keyboard
			page.root.send(StageMessage.OtherWrote())
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Show theirs" }))
			yield* page.expect(writes).toHaveText("0")
			yield* page.expect(read).toHaveText(/Words by someone else/u)
			yield* page.expect(Locator.text(DESCRIPTION_MET)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(services()), Effect.runPromise))

	it("open but not typed in: the other's words just show, and nothing is asked", () =>
		Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("Old words"), {})
			yield* page.click(read)
			yield* TestHost.settle
			// on their own page: this reader's field keeps the keyboard
			page.root.send(StageMessage.OtherWrote())
			yield* TestHost.settle
			yield* page.expect(field).toHaveValue(THEIRS)
			yield* page.expect(Locator.text(DESCRIPTION_MET)).toBeAbsent()
			yield* page.blur(field)
			yield* page.expect(writes).toHaveText("0")
			yield* page.expect(read).toHaveText(/Words by someone else/u)
		}).pipe(Effect.scoped, Effect.provide(services()), Effect.runPromise))
})

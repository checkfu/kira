import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { sampleFilePicker } from "../src/ui/uicontext/components/FilePicker.core.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A picture added to a description while it is being written is named at the caret at once, as a
// line that says it is uploading, and the line becomes the picture once it is stored.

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

const issue = () =>
	world((board) => {
		board.issues.file(
			{ id: "issue_a", title: "Ship it", description: "The words as they were" },
			person(BEA, 2),
			"k1",
		)
	})

const field = HtmlLocator.label("Description").pipe(Locator.and(Locator.tag("textarea")))
const addFiles = HtmlLocator.label("Add files")
const shot = () => new File([new Uint8Array([137, 80, 78, 71])], "shot.png", { type: "image/png" })

describe("a picture added to an issue's description", () => {
	// the stand-in browser holds the file at an address nothing can read, as a refused upload does
	it("leaves no line saying it is uploading when it cannot be stored", async () => {
		const { board, layer } = issue()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* TestHost.settle
			yield* page.click(Locator.attr("title", "Edit description"))
			yield* TestHost.settle
			yield* page.change(addFiles, { files: [shot()] })
			yield* TestHost.settle
			yield* page.expect(field).toHaveValue("The words as they were")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
		assert.lengthOf(board.files.of("issue", "issue_a"), 0)
	})
})

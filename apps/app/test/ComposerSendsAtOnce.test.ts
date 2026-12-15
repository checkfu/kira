import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"
import {
	accepted,
	Outcome,
	pending,
	refused,
} from "../src/ui/uicontext/components/domain/Outcome.ts"

// SEEN: after Send the box kept the words and was read-only, "Sending…", for as long as the send
// took (5–10 s on a stage); what was typed meanwhile went nowhere. The box is empty and takes the
// next words the moment Enter is pressed, the sent words show as on their way, and a refusal loses
// neither the sent words nor the new ones.

const Asked = UiSchema.TaggedEnum({
	Sent: { request: Schema.String },
	Answered: { refusal: Schema.NullOr(Schema.String) },
})

/** A place that sends what its box sends, and answers only when the test presses an answer. */
const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({ request: Schema.String, outcome: Schema.NullOr(Outcome) }),
	message: Asked,
}).make({
	init: () => ({ request: "", outcome: null }),
	update: ($, message) =>
		Asked.match(message, {
			Sent: ({ request }) => $.evolve({ request, outcome: pending(request) }),
			Answered: ({ refusal }) =>
				$.evolve({
					outcome: refusal === null ? accepted($.model.request) : refused($.model.request, refusal),
				}),
		}),
	view: (h, model) =>
		h.div.children(
			Composer(h, {
				key: "box",
				props: { label: "Message the channel", outcome: model.outcome },
				onEmit: (event) =>
					event._tag === "Sent" ? Asked.Sent({ request: event.request ?? "" }) : undefined,
			}),
			h.button
				.key("accept")
				.attrs({ type: "button" })
				.on("click", Asked.Answered({ refusal: null }))
				.children("Answer: taken"),
			h.button
				.key("refuse")
				.attrs({ type: "button" })
				.on("click", Asked.Answered({ refusal: "The channel is archived." }))
				.children("Answer: refused"),
		),
})

const box = HtmlLocator.role("textbox", { name: "Message the channel" })
const refuse = HtmlLocator.role("button", { name: "Answer: refused" })
const accept = HtmlLocator.role("button", { name: "Answer: taken" })
/** The sent words' line, while they are on their way. */
const onItsWay = Locator.text("Sending…")
/** What stands after the textarea: the attached files are before it, and Send's row is after. */
const afterTheWords = Locator.make("what stands after the textarea", (root) => {
	const all = Locator.elements(root)
	return all.slice(all.findIndex((each) => each.tag === "textarea") + 1)
})
const besideSend = Locator.and(onItsWay, afterTheWords)

describe("the message box, while a message is on its way", () => {
	it("is empty and takes the next words at once; the sent words show as on their way", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.type(box, "first words")
			yield* page.keydown(box, "Enter")
			yield* TestHost.settle
			yield* page.expect(box).toHaveValue("")
			yield* page.expect(onItsWay).toExist()
			// its words are not echoed above the box: they show once, where the thread puts them
			yield* page.expect(Locator.text("first words")).toBeAbsent()
			yield* page.type(box, "next")
			yield* TestHost.settle
			yield* page.expect(box).toHaveValue("next")
			// taken: the line goes, and what was typed meanwhile stays
			yield* page.click(accept)
			yield* TestHost.settle
			yield* page.expect(onItsWay).toBeAbsent()
			yield* page.expect(box).toHaveValue("next")
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
	})

	// SEEN: a row of its own above the box came and went with each send, and the box jumped (KIR-530)
	it("says it is on its way in Send's own row, which is there before and after", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.type(box, "first words")
			yield* page.keydown(box, "Enter")
			yield* TestHost.settle
			yield* page.expect(besideSend).toExist()
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
	})

	it("refused with the box still empty, puts the words back in it", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.type(box, "first words")
			yield* page.keydown(box, "Enter")
			yield* TestHost.settle
			yield* page.click(refuse)
			yield* TestHost.settle
			yield* page.expect(box).toHaveValue("first words")
			yield* page.expect(onItsWay).toBeAbsent()
			yield* page.expect(Locator.text("The channel is archived.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
	})

	it("refused with new words written, keeps both, and puts the first back only when asked", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.type(box, "first words")
			yield* page.keydown(box, "Enter")
			yield* TestHost.settle
			yield* page.type(box, "next")
			yield* page.click(refuse)
			yield* TestHost.settle
			yield* page.expect(box).toHaveValue("next")
			yield* page.expect(Locator.text("Couldn't send: The channel is archived.")).toExist()
			yield* page.expect(Locator.text("first words")).toExist()
			const putBack = HtmlLocator.role("button", { name: "Put it back" })
			yield* page.click(putBack)
			yield* TestHost.settle
			// nothing is lost: the first words come back before the new ones
			yield* page.expect(box).toHaveValue("first words\nnext")
			yield* page.expect(putBack).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
	})

	it("Send stays ready while one is on its way: what it sends waits behind it (SendQueue.test.ts)", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const sendButton = HtmlLocator.role("button", { name: "Send" })
			yield* page.type(box, "first words")
			yield* page.keydown(box, "Enter")
			yield* TestHost.settle
			yield* page.type(box, "next")
			yield* TestHost.settle
			yield* page
				.expect(sendButton)
				.toHaveAttributes({ "aria-busy": false, "aria-disabled": false, "data-look": "filled" })
			yield* page.click(sendButton)
			yield* TestHost.settle
			yield* page.expect(box).toHaveValue("")
			yield* page.expect(Locator.text("Waiting to send")).toExist()
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
	})
})

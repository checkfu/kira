import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { earlierWords } from "../src/KiraSaid.ts"
import { FollowPicked, quoted, QuoteSelection } from "../src/QuoteSelection.ts"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"
import { world } from "./world.ts"

// What a message box is given: the person's earlier messages, by Up, and words quoted from a reply.

const StageMessage = UiSchema.TaggedEnum({ Quoted: { text: Schema.String } })

/** A box with earlier messages, and the conversation words are quoted from. */
const Stage = Html.component({
	name: "Stage",
	props: Schema.Struct({ history: Schema.optional(Schema.Array(Schema.String)) }),
	model: Schema.Struct({ quotes: Schema.Int, text: Schema.String }),
	message: StageMessage,
}).make({
	init: () => ({ quotes: 0, text: "" }),
	update: ($, { text }) => $.evolve({ quotes: $.model.quotes + 1, text }),
	view: (h, { quotes, text }) =>
		h.div.children(
			QuoteSelection(h, { key: "quote", onEmit: (event) => StageMessage.Quoted(event) }),
			Composer(h, {
				key: "composer",
				props: {
					label: "Message",
					recall: h.props.history ?? ["fix the tests", "add a login form"],
					given: quotes === 0 ? null : { id: `quote:${quotes}`, text, after: true },
				},
			}),
		),
})

const box = HtmlLocator.role("textbox", { name: "Message" })
const quote = HtmlLocator.role("button", { name: "Quote" })

describe("the message box", () => {
	it("walks back through the earlier messages with Up, and to the empty box with Down", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.keydown(box, "ArrowUp")
			yield* page.expect(box).toHaveValue("fix the tests")
			yield* page.keydown(box, "ArrowUp")
			yield* page.expect(box).toHaveValue("add a login form")
			// the oldest stays
			yield* page.keydown(box, "ArrowUp")
			yield* page.expect(box).toHaveValue("add a login form")
			yield* page.keydown(box, "ArrowDown")
			yield* page.expect(box).toHaveValue("fix the tests")
			yield* page.keydown(box, "ArrowDown")
			yield* page.expect(box).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})

	it("leaves words that were written, or changed after they came back, to their person", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.type(box, "mine")
			yield* page.keydown(box, "ArrowUp")
			yield* page.expectIgnored()
			yield* page.expect(box).toHaveValue("mine")
			yield* page.type(box, "")
			yield* page.keydown(box, "ArrowUp")
			yield* page.type(box, "fix the tests now")
			yield* page.keydown(box, "ArrowUp")
			yield* page.expectIgnored()
			yield* page.expect(box).toHaveValue("fix the tests now")
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})

	it("walks from the prompt in view when newer messages arrive", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.keydown(box, "ArrowUp")
			page.root.setProps({ history: ["new", "fix the tests", "add a login form"] })
			yield* page.keydown(box, "ArrowUp")
			yield* page.expect(box).toHaveValue("add a login form")
			page.root.setProps({ history: ["new"] })
			yield* page.keydown(box, "ArrowDown")
			yield* page.expectIgnored()
			yield* page.expect(box).toHaveValue("add a login form")
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})

	it("leaves an edited draft alone even when it matches the recalled words again", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.keydown(box, "ArrowUp")
			yield* page.type(box, "fix the tests now")
			yield* page.type(box, "fix the tests")
			yield* page.keydown(box, "ArrowDown")
			yield* page.expectIgnored()
			yield* page.expect(box).toHaveValue("fix the tests")
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})

	it("takes the words picked in a reply, one quote after another, after what is written", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(quote).toBeAbsent()
			yield* page.type(box, "Two things.")
			for (const text of ["The form gives up\nafter two seconds", "It never retries"]) {
				yield* page.mounted(FollowPicked, { _tag: "Picked", words: { text, top: 10, left: 10 } })
				yield* page.click(quote)
				yield* page.expect(quote).toBeAbsent()
			}
			yield* page
				.expect(box)
				.toHaveValue(
					"Two things.\n\n> The form gives up\n> after two seconds\n\n> It never retries\n\n",
				)
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})
})

it("quotes an empty line as a mark alone, so two paragraphs stay one quote", () => {
	assert.strictEqual(quoted("one\n\ntwo\n"), "> one\n>\n> two\n\n")
})

it("recalls what the person sent, the newest first and each once, and nothing kira wrote", () => {
	assert.deepStrictEqual(
		earlierWords([
			{ prompt: "build it" },
			{ prompt: "run the tests" },
			{ prompt: "told by kira", kira: { kind: "task", line: "Task" } },
			{ prompt: " run the tests " },
		]),
		["run the tests", "build it"],
	)
})

import { assert, describe, it } from "vitest"
import { fromMarkdown } from "../src/ui/uicontext/components/Blocks.ts"
import { tidied, wrapped } from "../src/ui/uicontext/components/TextMarks.ts"
import type { FieldMark, Wrapped } from "../src/ui/uicontext/components/TextMarks.ts"

// SEEN by a tester: in an issue's description (a plain text box while the caret is in it, drawn
// formatted once left) Cmd+B and Cmd+I did nothing. These are what Mod+B, Mod+I and Mod+K write
// there; the selection is shown in ⟦ ⟧: "a ⟦b⟧ c" has "b" selected, "a ⟦⟧ c" a caret.

/** A text with its selection marked by ⟦ and ⟧, as a field holds it. */
const field = (marked: string) => {
	const start = marked.indexOf("⟦")
	const end = marked.indexOf("⟧") - 1
	return { text: marked.replace("⟦", "").replace("⟧", ""), start, end }
}

/** The result shown as a marked text. */
const shown = ({ text, start, end }: Wrapped) =>
	`${text.slice(0, start)}⟦${text.slice(start, end)}⟧${text.slice(end)}`

const press = (marked: string, mark: FieldMark) => {
	const { text, start, end } = field(marked)
	return shown(wrapped(text, start, end, mark))
}

/** The line as the description draws it once left: each run's text with its marks. */
const drawn = (text: string) =>
	(fromMarkdown(text, () => "a")[0]?.content ?? []).map((inline) => [
		inline.text,
		[...(inline.marks ?? [])].toSorted().join("+"),
		inline.href ?? "",
	])

describe("Mod+B, Mod+I and Mod+K in a plain Markdown field", () => {
	it("wrap the selection and keep it selected", () => {
		assert.strictEqual(press("alpha ⟦beta⟧ gamma", "bold"), "alpha **⟦beta⟧** gamma")
		assert.strictEqual(press("alpha ⟦beta⟧ gamma", "italic"), "alpha _⟦beta⟧_ gamma")
	})

	it("keep a space at either end of the selection outside the marks", () => {
		assert.strictEqual(press("alpha⟦ beta⟧ gamma", "italic"), "alpha _⟦beta⟧_ gamma")
		assert.strictEqual(press("alpha ⟦beta ⟧gamma", "bold"), "alpha **⟦beta⟧** gamma")
		// and the line is drawn with the word marked, the spaces plain
		assert.deepStrictEqual(drawn(field(press("alpha⟦ beta⟧ gamma", "italic")).text), [
			["alpha ", "", ""],
			["beta", "italic", ""],
			[" gamma", "", ""],
		])
	})

	it("write italic inside a word with a star, where an underscore is read as text", () => {
		assert.strictEqual(press("un⟦believ⟧able", "italic"), "un*⟦believ⟧*able")
		assert.deepStrictEqual(drawn("un*believ*able"), [
			["un", "", ""],
			["believ", "italic", ""],
			["able", "", ""],
		])
	})

	it("take the marks off when pressed again on what they wrap", () => {
		assert.strictEqual(press("alpha **⟦beta⟧** gamma", "bold"), "alpha ⟦beta⟧ gamma")
		assert.strictEqual(press("alpha _⟦beta⟧_ gamma", "italic"), "alpha ⟦beta⟧ gamma")
		assert.strictEqual(press("alpha *⟦beta⟧* gamma", "italic"), "alpha ⟦beta⟧ gamma")
		// with the marks selected too
		assert.strictEqual(press("alpha ⟦**beta**⟧ gamma", "bold"), "alpha ⟦beta⟧ gamma")
		assert.strictEqual(press("alpha ⟦_beta_⟧ gamma", "italic"), "alpha ⟦beta⟧ gamma")
	})

	it("tell bold and italic apart when both are on", () => {
		assert.strictEqual(press("***⟦beta⟧***", "italic"), "**⟦beta⟧**")
		assert.strictEqual(press("***⟦beta⟧***", "bold"), "*⟦beta⟧*")
		// bold alone is not italic: Mod+I adds italic inside it
		assert.strictEqual(press("**⟦beta⟧**", "italic"), "**_⟦beta⟧_**")
	})

	it("put the pair in with the caret between when nothing is selected", () => {
		assert.strictEqual(press("alpha ⟦⟧", "bold"), "alpha **⟦⟧**")
		assert.strictEqual(press("alpha ⟦⟧", "italic"), "alpha _⟦⟧_")
		assert.strictEqual(press("alpha ⟦⟧", "link"), "alpha [⟦⟧]()")
	})

	it("make a link of the selection with the caret where its address goes, and undo one", () => {
		assert.strictEqual(press("see ⟦the spec⟧ here", "link"), "see [the spec](⟦⟧) here")
		assert.strictEqual(
			press("see [⟦the spec⟧](https://example.com) here", "link"),
			"see ⟦the spec⟧ here",
		)
		assert.strictEqual(
			press("see ⟦[the spec](https://example.com)⟧ here", "link"),
			"see ⟦the spec⟧ here",
		)
	})

	it("read back as marked once drawn: each wrap the description writes", () => {
		for (const [marked, mark, words] of [
			["alpha ⟦beta⟧ gamma", "bold", "bold"],
			["alpha⟦ beta ⟧gamma", "italic", "italic"],
			["**alpha** ⟦beta⟧", "italic", "italic"],
		] as const) {
			const text = field(press(marked, mark)).text
			assert.isTrue(
				drawn(text).some(([run, marks]) => run === "beta" && marks === words),
				`${text}: ${JSON.stringify(drawn(text))}`,
			)
		}
	})
})

// SEEN by a tester: "start ", Cmd+B, "strong", Cmd+B, " tail" left "start **strong** tail****":
// the second press put a new empty pair in where it should have stepped out of the first.
describe("Mod+B and Mod+I with nothing selected, at the end of a pair of that mark", () => {
	it("step the caret past the closing marks, the text as it was", () => {
		assert.strictEqual(press("start **strong⟦⟧**", "bold"), "start **strong**⟦⟧")
		assert.strictEqual(press("start _strong⟦⟧_", "italic"), "start _strong_⟦⟧")
		assert.strictEqual(press("start *strong⟦⟧* tail", "italic"), "start *strong*⟦⟧ tail")
		assert.strictEqual(press("a **b** c **d⟦⟧** e", "bold"), "a **b** c **d**⟦⟧ e")
	})

	it("take away a pair with nothing in it, or only spaces, keeping the spaces", () => {
		assert.strictEqual(press("start **⟦⟧**", "bold"), "start ⟦⟧")
		assert.strictEqual(press("start _⟦⟧_", "italic"), "start ⟦⟧")
		assert.strictEqual(press("start **  ⟦⟧**", "bold"), "start   ⟦⟧")
	})

	it("move spaces just inside the pair outside it, as a reader reads it", () => {
		assert.strictEqual(press("start ** strong⟦⟧**", "bold"), "start  **strong**⟦⟧")
		assert.strictEqual(press("start ** strong ⟦⟧**", "bold"), "start  **strong** ⟦⟧")
		assert.strictEqual(press("start _ strong⟦⟧_", "italic"), "start  _strong_⟦⟧")
	})

	it("still put a new pair in away from a pair's end, or after a closed pair", () => {
		assert.strictEqual(press("start ⟦⟧", "bold"), "start **⟦⟧**")
		assert.strictEqual(press("a **b** ⟦⟧**c**", "bold"), "a **b** **⟦⟧****c**")
		// a snake_case word's _ is no italic to step out of
		assert.strictEqual(press("snake_case ⟦⟧_", "italic"), "snake_case _⟦⟧__")
	})

	it("step past bold's part of a run that also closes italic, and past all of it for italic", () => {
		assert.strictEqual(press("***both⟦⟧***", "bold"), "***both**⟦⟧*")
		assert.strictEqual(press("***both⟦⟧***", "italic"), "***both***⟦⟧")
	})
})

describe("Mod+K with nothing selected, inside a link", () => {
	it("goes from the end of its text into its address, then past it", () => {
		assert.strictEqual(press("see [the spec⟦⟧]()", "link"), "see [the spec](⟦⟧)")
		assert.strictEqual(
			press("see [the spec](https://a.b⟦⟧) now", "link"),
			"see [the spec](https://a.b)⟦⟧ now",
		)
	})

	it("takes away a link with neither text nor address", () => {
		assert.strictEqual(press("see [⟦⟧]()", "link"), "see ⟦⟧")
	})

	it("still puts a new link in anywhere else", () => {
		assert.strictEqual(press("see ⟦⟧", "link"), "see [⟦⟧]()")
	})
})

describe("a field's text tidied as it is left", () => {
	it("takes away empty pairs and moves spaces just inside a pair outside it", () => {
		assert.strictEqual(tidied("start **** tail"), "start  tail")
		assert.strictEqual(tidied("start **  ** tail"), "start    tail")
		assert.strictEqual(tidied("start ** strong** tail"), "start  **strong** tail")
		assert.strictEqual(tidied("start **strong ** tail"), "start **strong**  tail")
		assert.strictEqual(tidied("start _ strong_ tail"), "start  _strong_ tail")
		assert.strictEqual(tidied("one ** a**\ntwo **b ** c"), "one  **a**\ntwo **b**  c")
	})

	it("leaves what is right, and what is not marks, as it is", () => {
		for (const text of [
			"start **strong** tail",
			"a * b * c",
			"2 ** 3 ** 4",
			"* item one\n* item two",
			"****",
			"snake_case and other_name",
			"***both***",
		]) {
			assert.strictEqual(tidied(text), text)
		}
	})
})

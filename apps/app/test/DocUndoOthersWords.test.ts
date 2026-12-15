import { assert, describe, it } from "vitest"
import type { Block } from "../src/ui/uicontext/components/Blocks.ts"
import { sameWords } from "../src/ui/uicontext/components/Blocks.ts"
import type { Arrival } from "../src/ui/uicontext/components/EditorMount.ts"
import { historyOnArrival } from "../src/ui/uicontext/components/EditorMount.ts"

// Undo never takes another person's saved words out of a doc. SEEN on live: two people in one
// doc, the first typed in line 1 and the second in line 3, both saved; the first pressed Cmd+Z
// three times and the second's words were gone, for both, after a reload too. The editor keeps
// undo as whole pages, and took the other person's change as a step: undoing past it drew a page
// without their words, which was saved as the reader's own edit.
//
// The editor's history runs in its mount, which the test host does not run, so the rule it follows
// (`historyOnArrival`) is checked here, first as a table, then replayed over undo kept as whole
// pages, as the mount keeps it: a typed change pushes the page before it, an arrival goes by the
// rule, and an undo puts back the last page pushed.

const line = (id: string, text: string): Block => ({
	id,
	type: "paragraph",
	content: text === "" ? [] : [{ text }],
})

/** What a doc's lines say, top to bottom. */
const said = (page: ReadonlyArray<Block>) =>
	page.map((block) => block.content.map((run) => run.text).join(""))

/** One thing that happens to the reader's editor. */
type Step =
	| { readonly _tag: "Typed"; readonly page: ReadonlyArray<Block> }
	| { readonly _tag: "Arrived"; readonly arrival: Arrival; readonly page: ReadonlyArray<Block> }
	| { readonly _tag: "Undo" }

/** The page the reader's editor shows after `steps`, from `start`, its undo kept as whole pages. */
const replay = (start: ReadonlyArray<Block>, steps: ReadonlyArray<Step>) => {
	let page = start
	const undo: Array<ReadonlyArray<Block>> = []
	for (const step of steps) {
		if (step._tag === "Typed") {
			undo.push(page)
			page = step.page
		} else if (step._tag === "Arrived") {
			if (historyOnArrival(step.arrival, !sameWords(page, step.page)) === "Clear") {
				undo.length = 0
			}
			page = step.page
		} else {
			page = undo.pop() ?? page
		}
	}
	return page
}

const EMPTY = [line("a", ""), line("b", ""), line("c", "")]

describe("what a document handed to the editor does to its undo", () => {
	const RULE: ReadonlyArray<
		readonly [name: string, arrival: Arrival, wordsChanged: boolean, does: "Keep" | "Clear"]
	> = [
		["another person's change to the words", "replace", true, "Clear"],
		["another person's read that says what the editor says", "replace", false, "Keep"],
		["the reader's own save answered", "acknowledge", true, "Keep"],
		["the reader's own save answered, as the editor says it", "acknowledge", false, "Keep"],
		["the reader's own words coming back", "echo", true, "Keep"],
		["the reader's own words coming back, as the editor says them", "echo", false, "Keep"],
	]
	for (const [name, arrival, wordsChanged, does] of RULE) {
		it(`${name}: ${does}`, () => {
			assert.strictEqual(historyOnArrival(arrival, wordsChanged), does)
		})
	}
})

describe("undo in a doc two people write in", () => {
	it("Cmd+Z after another person's saved words arrive leaves their words in the doc", () => {
		const theirs = [line("a", "Mine"), line("b", ""), line("c", "Theirs")]
		const page = replay(EMPTY, [
			{ _tag: "Typed", page: [line("a", "Mi"), line("b", ""), line("c", "")] },
			{ _tag: "Typed", page: [line("a", "Mine"), line("b", ""), line("c", "")] },
			// the other person's line 3, by the pulse
			{ _tag: "Arrived", arrival: "replace", page: theirs },
			{ _tag: "Undo" },
			{ _tag: "Undo" },
			{ _tag: "Undo" },
		])
		assert.strictEqual(said(page)[2], "Theirs")
		assert.deepStrictEqual(said(page), said(theirs))
	})

	it("Cmd+Z after the reader's own save comes back still undoes their typing", () => {
		const typed = [line("a", "Mine"), line("b", ""), line("c", "")]
		const page = replay(EMPTY, [
			{ _tag: "Typed", page: [line("a", "Mi"), line("b", ""), line("c", "")] },
			{ _tag: "Typed", page: typed },
			// the save's answer, the board's own ids for the same words
			{
				_tag: "Arrived",
				arrival: "acknowledge",
				page: [line("item_1", "Mine"), line("item_2", ""), line("item_3", "")],
			},
			{ _tag: "Undo" },
		])
		assert.strictEqual(said(page)[0], "Mi")
	})
})

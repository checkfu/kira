import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ActionsPalette, labelsAfter, openPalette, paletteEntries } from "../src/ActionsPalette.ts"
import type { PaletteEntry } from "../src/ActionsPalette.ts"
import type { Label } from "../src/Kira.ts"

// What the actions palette offers for the issues it acts on: the list's picked rows, or the
// open issue from ⌘K.

const label = (id: string, name: string, archived = false): Label => ({
	id,
	name,
	color: "red",
	archived,
	createdAt: 0,
})

const LABELS = [label("l_bug", "Bug"), label("l_ui", "UI"), label("l_old", "Old", true)]

const picked = (...issues: ReadonlyArray<{ labels: ReadonlyArray<string>; archived?: boolean }>) =>
	issues.map((issue) => ({ assignee: null, archived: false, ...issue }))

const offered = (step: "commands" | "labels", issues: ReturnType<typeof picked>) =>
	paletteEntries(
		{ ...openPalette(issues.map((_, i) => `i${i}`)), step },
		issues,
		[],
		undefined,
		[],
		LABELS,
	).map((entry) => `${entry.label}${entry.checked === true ? " ✓" : ""}`)

describe("the actions palette", () => {
	it("only removes an archived label from a mixed selection", () => {
		const issues = picked({ labels: ["old"] }, { labels: [] })
		const entries = paletteEntries(
			{ ...openPalette(["a", "b"]), step: "labels" },
			issues,
			[],
			undefined,
			[],
			[label("old", "Bug", true), label("live", "Bug")],
		)
		assert.deepStrictEqual(
			entries.map((entry) => entry.label),
			["Remove Bug (archived)", "Bug"],
		)
		const action = entries[0]?.does
		if (action === undefined || !("label" in action)) {
			assert.fail("Expected a label action")
		}
		const after = labelsAfter(issues, action.label, action.removeOnly)
		assert.deepStrictEqual(
			issues.map((issue) => after(issue.labels)),
			[[], []],
		)
	})

	it("offers copying only for one issue, and archives as many as are picked", () => {
		const one = offered("commands", picked({ labels: [] }))
		const two = offered("commands", picked({ labels: [] }, { labels: [] }))
		assert.includeMembers(one, ["Add label…", "Copy issue link", "Copy issue ID", "Archive issue"])
		assert.includeMembers(two, ["Add label…", "Archive 2 issues"])
		assert.notInclude(two, "Copy issue link")
	})

	it("restores what is all archived", () => {
		assert.include(offered("commands", picked({ labels: [], archived: true })), "Restore issue")
	})

	it("checks a label only every picked issue has; an archived one shows only where held", () => {
		assert.deepStrictEqual(
			offered("labels", picked({ labels: ["l_bug", "l_ui"] }, { labels: ["l_bug"] })),
			["Bug ✓", "UI"],
		)
		assert.deepStrictEqual(offered("labels", picked({ labels: ["l_old"] })), ["Bug", "UI", "Old ✓"])
	})

	it("puts a label on every issue, or takes it off every one when all have it", () => {
		const some = labelsAfter([{ labels: ["l_bug"] }, { labels: [] }], "l_bug")
		assert.deepStrictEqual([some(["l_bug"]), some([])], [["l_bug"], ["l_bug"]])
		const all = labelsAfter([{ labels: ["l_bug"] }, { labels: ["l_bug", "l_ui"] }], "l_bug")
		assert.deepStrictEqual([all(["l_bug"]), all(["l_bug", "l_ui"])], [[], ["l_ui"]])
	})
})

const Pressed = Schema.TaggedUnion({
	Closed: {},
	Typed: { query: Schema.String },
	Moved: { to: Schema.Int },
	Chose: { id: Schema.String },
})

const THREE = ["First", "Second", "Third"].map((label): PaletteEntry => ({
	id: label.toLowerCase(),
	label,
	glyph: undefined,
	key: undefined,
	does: { copy: "link" },
}))

/** The palette with three choices, as a page that opens it draws it. */
const Three = Html.component({
	name: "Three",
	model: Schema.Struct({ query: Schema.String, at: Schema.Int, chose: Schema.String }),
	message: Pressed,
}).make({
	init: () => ({ query: "", at: 0, chose: "" }),
	update: ($, message) => {
		switch (message._tag) {
			case "Typed":
				return { ...$.model, query: message.query, at: 0 }
			case "Moved":
				return { ...$.model, at: message.to }
			case "Chose":
				return { ...$.model, chose: message.id }
			default:
				return $.model
		}
	},
	view: (h, model) =>
		h.div.attrs({ "data-chose": model.chose }).children(
			ActionsPalette(
				h,
				{ ...openPalette(["i1"]), query: model.query, highlight: model.at },
				THREE,
				{
					closed: Pressed.make({ _tag: "Closed" }),
					typed: (query) => Pressed.make({ _tag: "Typed", query }),
					moved: (to) => Pressed.make({ _tag: "Moved", to }),
					chose: (id) => Pressed.make({ _tag: "Chose", id }),
				},
			),
		),
})

// The focus stays in the field while the keys move through the list, which a screen reader only
// follows when the field says it is a combobox and names the choice it is at.
describe("the palette's field", () => {
	it("says it has a list and which choice it is at, as the keys move", async () => {
		const field = HtmlLocator.role("combobox")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Three, {})
			const at = (name: string) =>
				page
					.expect(HtmlLocator.role("option", { name: new RegExp(`${name}$`, "u") }))
					.toHaveAttribute("aria-selected", "true")
			yield* page.expect(field).toHaveAttribute("aria-expanded", "true")
			yield* page.expect(field).toHaveAttribute("aria-autocomplete", "list")
			yield* at("First")
			yield* page.keydown(field, "End")
			yield* at("Third")
			yield* page.keydown(field, "ArrowDown")
			yield* at("First")
			yield* page.keydown(field, "ArrowUp")
			yield* at("Third")
			yield* page.keydown(field, "Home")
			yield* at("First")
			yield* page.type(field, "nothing like it")
			yield* page.expect(field).toHaveAttribute("aria-expanded", "false")
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
	})
})

import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { readDesign } from "../src/DesignReads.ts"
import { SITTING } from "../src/Docs.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

const door = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 1), { trusted: true })
	let ids = 0
	const call: DoorCall = {
		actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_${(ids += 1)}`,
	}
	return { board, call, ...makeDoor(board, false) }
}

/** The words a refusal gave, or undefined for an answer. */
const refusedBy = (work: () => void): string | undefined => {
	const result = answering(work)
	return Result.isFailure(result) ? result.failure.reason : undefined
}

// KIR-804: the components' scenarios as an agent walks them, one command after another through
// the door, each read back from the board as the overview tells an agent to.
describe("a design's components, walked through the door", () => {
	it("keeps line breaks when another design draws the HTML returned by get", () => {
		const { act, get, board, call } = door()
		const draw = (title: string, html: string) => {
			const design = act({ command: "DesignCreate", input: { title } }, call).doc?.id ?? ""
			act({ command: "DesignDraw", input: { design, html } }, call)
			return design
		}
		const first = draw("Original", '<div style="width:200px"><p>Line A<br>Line B</p></div>')
		const copy = draw("Copy", get({ doc: first }, call).doc?.pages?.[0]?.html ?? "")
		for (const design of [first, copy]) {
			const text = [...board.designs.canvas(design).layers.values()].find(
				(layer) => layer.kind === "text",
			)
			assert.strictEqual(text?.content, "Line A\nLine B")
			assert.strictEqual(text?.styles.get("white-space"), "pre-wrap")
		}
	})

	it("keeps hidden inline text in a component when drawn, read back and undone", () => {
		const { act, get, board, call } = door()
		const design = act({ command: "DesignCreate", input: { title: "Labels" } }, call).doc?.id ?? ""
		const html =
			'<div data-component="Label" style="width:200px"><p>Active <strong hidden>Draft</strong></p></div>'
		act({ command: "DesignDraw", input: { design, html }, key: "draw" }, call)
		const page = () => get({ doc: design }, call).doc?.pages?.[0]?.html ?? ""
		assert.include(page(), ">Active</div>")
		assert.match(page(), /hidden=""[^>]*>Draft<\/div>/u)
		const later = { ...call, actor: { ...call.actor, at: call.actor.at + SITTING + 1 } }
		act({ command: "Undo", input: { change: board.lastLine() }, key: "undo" }, later)
		assert.strictEqual(page(), "")
	})

	it("makes, combines, slots, places, sets, overrides, fills, pushes, resets, detaches and undoes", () => {
		const { act, board, call } = door()
		let keys = 0
		const run = (
			command: Parameters<typeof act>[0]["command"],
			input: unknown,
			by: DoorCall = call,
		) => act({ command, input, key: `k${(keys += 1)}` }, by)
		const design = run("DesignCreate", { title: "Kit" }).doc?.id ?? ""
		const layers = () => [...board.designs.canvas(design).layers.values()].filter((l) => !l.deleted)
		const layer = (id: string) => layers().find((each) => each.id === id)
		const tops = () => layers().filter((each) => each.parent === null)
		run("DesignDraw", {
			design,
			html: `<div style="width: 200px; display: flex; flex-direction: column"><p>Title</p><div style="display: flex"><p>Default</p></div></div>`,
		})
		const card = tops()[0]?.id ?? ""
		const title = layers().find((each) => each.content === "Title")?.id ?? ""
		const body = layers().find((each) => each.parent === card && each.kind === "frame")?.id ?? ""

		// 1 make a component, 3 a slot in it
		run("DesignChange", { design, layer: card, component: true, name: "Card" })
		run("DesignChange", { design, layer: body, slot: true, name: "Body" })
		assert.isTrue(layer(card)?.component)
		assert.isTrue(layer(body)?.opening)

		// 3 a text prop: the title's words, set by name on an instance
		run("DesignChange", { design, layer: title, prop: "heading" })
		const heading = layer(card)?.props.find((each) => each.name === "heading")
		assert.strictEqual(heading?._tag, "Text")
		assert.strictEqual(heading?._tag === "Text" ? heading.layer : "", title)
		assert.strictEqual(
			refusedBy(() => {
				run("DesignChange", { design, layer: title, prop: "heading" })
			}),
			"The component " + card + " has a prop named heading already: give another name.",
		)

		// 2 combine two frames as variants: the first the component, the other an instance
		run("DesignDraw", {
			design,
			html: `<div data-name="Primary" style="width: 100px; display: flex; background-color: #0000ff"><p>Go</p></div><div data-name="Ghost" style="width: 100px; display: flex; background-color: #ffffff"><p>Go</p></div>`,
		})
		const [primary = "", ghost = ""] = tops()
			.filter((each) => each.id !== card)
			.toSorted((a, b) => (a.place < b.place ? -1 : 1))
			.map((each) => each.id)
		run("DesignCombineVariants", { design, frames: [primary, ghost] })
		assert.isTrue(layer(primary)?.component)
		assert.strictEqual(layer(ghost)?.master, primary)
		const variant = layer(primary)?.props[0]
		assert.strictEqual(variant?._tag === "Choice" ? variant.name : "", "Variant")

		// 5 set a choice by the option's name, as the overview lists them, its default too
		const read = readDesign(board.designs.canvas(design), { what: "overview" }, "")
		const listed =
			read.what === "overview"
				? read.components.find((each) => each.id === primary)?.props[0]
				: undefined
		assert.deepStrictEqual([listed?.options, listed?.default], [["Primary", "Ghost"], "Primary"])
		run("DesignChange", { design, layer: ghost, given: { Variant: "Primary" } })
		const chosen =
			variant?._tag === "Choice" ? variant.options.find((o) => o.name === "Primary") : undefined
		assert.strictEqual(layer(ghost)?.given.get(variant?.id ?? ""), chosen?.id)

		// 4 place an instance: an empty frame made one
		run("DesignDraw", { design, html: `<div style="width: 200px"></div>` })
		const placed =
			tops().find((each) => !each.component && each.master === null && each.id !== card)?.id ?? ""
		run("DesignChange", { design, layer: placed, instanceOf: card })
		assert.strictEqual(layer(placed)?.master, card)
		run("DesignChange", { design, layer: placed, given: { heading: "Welcome" } })
		assert.strictEqual(layer(placed)?.given.get(heading?.id ?? ""), "Welcome")
		run("DesignChange", { design, layer: placed, given: { heading: null } })
		// SEEN (KIR-1248): a name no prop has was dropped without a word, the rest written
		const noSuch = (name: string) =>
			`The layer ${placed} is no instance of a component with a prop named ${name}: its props are heading.`
		assert.strictEqual(
			refusedBy(() => {
				run("DesignChange", { design, layer: placed, given: { heading: "Mixed", Heading: "x" } })
			}),
			noSuch("Heading"),
		)
		assert.strictEqual(
			refusedBy(() => {
				run("DesignChange", { design, layer: placed, given: { nosuch: "x" } })
			}),
			noSuch("nosuch"),
		)
		assert.isUndefined(layer(placed)?.given.get(heading?.id ?? ""))
		assert.strictEqual(
			refusedBy(() => {
				run("DesignChange", { design, layer: card, given: { heading: "x" } })
			}),
			`The layer ${card} is no instance of a component with a prop named heading.`,
		)

		// 5 override a part's words, and fill a slot with a drawn instance's own layers
		run("DesignChange", { design, layer: placed, parts: { [title]: { text: "Hello" } } })
		assert.deepStrictEqual([...(layer(placed)?.parts.keys() ?? [])], [title])
		run("DesignDraw", {
			design,
			html: `<div data-instance-of="${card}" style="width: 200px"><div data-slot="Body"><p>Mine</p></div></div>`,
		})
		const filled = layers().find((each) => each.master === card && each.id !== placed)?.id ?? ""
		const mine = () => layers().find((each) => each.content === "Mine")
		assert.strictEqual(mine()?.parent, `${filled}~${body}`)

		// 6 push the override to the component: it draws it, the instance holds none
		run("DesignPushToComponent", { design, layer: placed })
		assert.strictEqual(layer(title)?.content, "Hello")
		assert.strictEqual(layer(placed)?.parts.size, 0)

		// 7 reset an instance's override, and a slot's own layers
		run("DesignChange", { design, layer: placed, parts: { [title]: { text: "Again" } } })
		run("DesignResetInstance", { design, layer: placed })
		assert.strictEqual(layer(placed)?.parts.size, 0)
		run("DesignResetSlots", { design, layer: filled })
		assert.isUndefined(mine())

		// 8 detach: a plain frame holding what it drew. Past the sitting, so it is a line of its own:
		// an agent's calls in one sitting are one line, and one undo puts all of them back
		const later = { ...call, actor: { ...call.actor, at: call.actor.at + SITTING + 1 } }
		run("DesignDetach", { design, layer: placed }, later)
		assert.isNull(layer(placed)?.master ?? null)
		const held = layers().filter((each) => each.parent === placed)
		assert.includeMembers(
			held.map((each) => each.content),
			["Hello", ""],
		)

		// 9 one undo of the detach brings the instance back
		run("Undo", { change: board.lastLine() }, later)
		assert.strictEqual(layer(placed)?.master, card)
		assert.lengthOf(
			layers().filter((each) => each.parent === placed),
			0,
		)
	})
})

// SEEN (KIR-1274): DesignRemove took a component off and left its instance an empty frame
// drawing nothing, its prop's words gone from view
describe("a component taken off a design", () => {
	it("detaches each instance first, so it keeps what it drew, and one undo puts all of it back", () => {
		const { act, board, call } = door()
		let keys = 0
		const run = (
			command: Parameters<typeof act>[0]["command"],
			input: unknown,
			by: DoorCall = call,
		) => act({ command, input, key: `k${(keys += 1)}` }, by)
		// past the sitting, so the removal is a line of its own for the undo
		const later = { ...call, actor: { ...call.actor, at: call.actor.at + SITTING + 1 } }
		const design = run("DesignCreate", { title: "Kit" }).doc?.id ?? ""
		const layers = () => [...board.designs.canvas(design).layers.values()].filter((l) => !l.deleted)
		const layer = (id: string) => layers().find((each) => each.id === id)
		run("DesignDraw", { design, html: `<div style="width: 200px"><p>Title</p></div>` })
		const card = layers().find((each) => each.parent === null)?.id ?? ""
		const title = layers().find((each) => each.content === "Title")?.id ?? ""
		run("DesignChange", { design, layer: card, component: true, name: "Card" })
		run("DesignChange", { design, layer: title, prop: "heading" })
		run("DesignDraw", {
			design,
			html: `<div data-instance-of="${card}" data-props='{"heading":"Mixed one"}' style="width: 200px"></div>`,
		})
		const placed = layers().find((each) => each.master === card)?.id ?? ""
		assert.notStrictEqual(placed, "")

		const done = run("DesignRemove", { design, layer: card }, later)
		assert.include(done.done, placed)
		assert.isUndefined(layer(card))
		assert.isNull(layer(placed)?.master ?? null)
		assert.deepStrictEqual(
			layers()
				.filter((each) => each.parent === placed)
				.map((each) => each.content),
			["Mixed one"],
		)

		run("Undo", { change: board.lastLine() }, later)
		assert.isTrue(layer(card)?.component)
		assert.strictEqual(layer(placed)?.master, card)
		assert.lengthOf(
			layers().filter((each) => each.parent === placed),
			0,
		)
	})
})

// SEEN (KIR-1329): a token set on a design with no frame was nowhere in get's answer, and its
// description, which DesignSetToken takes, could be written and never read
describe("a design's tokens at the door", () => {
	it("are listed by get with their values and descriptions, a frame or none", () => {
		const { act, get, call } = door()
		let keys = 0
		const run = (command: Parameters<typeof act>[0]["command"], input: unknown) =>
			act({ command, input, key: `k${(keys += 1)}` }, call)
		const design = run("DesignCreate", { title: "Scratch" }).doc?.id ?? ""
		assert.include(
			run("DesignSetToken", { design, token: "color-brand", value: "#3355ff" }).done,
			"to #3355ff",
		)
		assert.deepStrictEqual(get({ doc: design }, call).doc?.tokens, [
			{ name: "color-brand", value: "#3355ff" },
		])
		assert.strictEqual(
			run("DesignSetToken", { design, token: "color-brand", description: "Buttons and links" })
				.done,
			"Described the token color-brand of Scratch",
		)
		assert.deepStrictEqual(get({ doc: design }, call).doc?.tokens, [
			{ name: "color-brand", value: "#3355ff", description: "Buttons and links" },
		])
		run("DesignSetToken", { design, token: "color-brand" })
		assert.deepStrictEqual(get({ doc: design }, call).doc?.tokens, [])
	})
})

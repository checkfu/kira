import { FIRST_PAGE } from "../src/CanvasStore.ts"
import { layerHtml } from "../src/CanvasHtml.ts"
import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { tokenRenamed } from "../src/TokenEdits.ts"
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

// SEEN (KIR-1268): a token deleted at the door left the frame using it drawing no background,
// a var() of a token never made was taken, and a color- token took "notacolor"
describe("a token deleted or named at the door", () => {
	it("leaves what used it with its value, and refuses a token the design lacks", () => {
		const { act, board, call } = door()
		let keys = 0
		const run = (command: Parameters<typeof act>[0]["command"], input: unknown) =>
			act({ command, input, key: `k${(keys += 1)}` }, call)
		const design = run("DesignCreate", { title: "Scratch" }).doc?.id ?? ""
		run("DesignDraw", { design, html: `<div style="width: 200px; height: 100px"></div>` })
		const card =
			[...board.designs.canvas(design).layers.values()].find((each) => each.parent === null)?.id ??
			""
		const background = () =>
			board.designs.canvas(design).layers.get(card)?.styles.get("background-color")
		run("DesignSetToken", { design, token: "color-brand", value: "#3355ff" })
		run("DesignChange", {
			design,
			layer: card,
			styles: { "background-color": "var(--color-brand)" },
		})
		assert.strictEqual(background(), "var(--color-brand)")

		assert.include(run("DesignSetToken", { design, token: "color-brand" }).done, "#3355ff")
		assert.strictEqual(background(), "#3355ff")

		assert.strictEqual(
			refusedBy(() => {
				run("DesignChange", {
					design,
					layer: card,
					styles: { "background-color": "var(--color-nope)" },
				})
			}),
			"Scratch has no token named color-nope: it has no tokens yet. Make one with DesignSetToken.",
		)
		run("DesignSetToken", { design, token: "spacing-2", value: "8px" })
		assert.strictEqual(
			refusedBy(() => {
				run("DesignChange", { design, layer: card, styles: { padding: "var(--spacing-3)" } })
			}),
			"Scratch has no token named spacing-3: its tokens are spacing-2.",
		)
		// a fallback of its own draws while the token is not there
		run("DesignChange", { design, layer: card, styles: { padding: "var(--spacing-3, 4px)" } })
		assert.strictEqual(background(), "#3355ff")

		assert.include(
			refusedBy(() => {
				run("DesignSetToken", { design, token: "color-brand", value: "notacolor" })
			}) ?? "",
			"A color token's value is a color.",
		)
	})
})

it("follows a token renamed, and keeps its color once it is deleted, in a drawing's stroke", () => {
	const { act, board, call } = door()
	let keys = 0
	const run = (command: Parameters<typeof act>[0]["command"], input: unknown) =>
		act({ command, input, key: `k${++keys}` }, call)
	const design = run("DesignCreate", { title: "Icons" }).doc?.id ?? ""
	run("DesignSetToken", { design, token: "color-line", value: "#123456" })
	run("DesignDraw", {
		design,
		html: '<div style="width: 90px"><svg viewBox="0 0 9 9" stroke="var(--color-line)"></svg></div>',
	})
	const drawn = () =>
		[...board.designs.canvas(design).layers.values()].find((each) => each.kind === "vector")
			?.content ?? ""
	const renamed = tokenRenamed(
		board.designs.edit(design, 0, [], person(ADA, 8)),
		"color-line",
		"color-ink",
	)
	assert(typeof renamed !== "string")
	board.designs.change(
		design,
		renamed.map((change, at) => ({ ...change, id: `r${at}` })),
		person(ADA, 9),
		"r",
	)
	assert.include(drawn(), 'stroke="var(--color-ink)"')
	run("DesignSetToken", { design, token: "color-ink" })
	assert.include(drawn(), 'stroke="#123456"')
})

it("follows a breakpoint renamed, and keeps its width in pixels once it is deleted", () => {
	const { act, board, call } = door()
	let keys = 0
	const run = (command: Parameters<typeof act>[0]["command"], input: unknown) =>
		act({ command, input, key: `k${++keys}` }, call)
	const design = run("DesignCreate", { title: "Prices" }).doc?.id ?? ""
	run("DesignSetToken", { design, token: "breakpoint-tablet", value: "50rem" })
	run("DesignDraw", {
		design,
		html: '<div style="width: 900px; gap: 8px; wide-tablet:gap: 16px; wide-tablet+hover:color: #ffffff"></div>',
	})
	const keysOf = () =>
		[...board.designs.canvas(design).layers.values()].flatMap(({ styles }) =>
			[...styles.keys()].filter((key) => key.includes(":")),
		)
	const renamed = tokenRenamed(
		board.designs.edit(design, 0, [], person(ADA, 8)),
		"breakpoint-tablet",
		"breakpoint-mid",
	)
	assert(typeof renamed !== "string")
	board.designs.change(
		design,
		renamed.map((change, at) => ({ ...change, id: `r${at}` })),
		person(ADA, 9),
		"r",
	)
	assert.sameMembers(keysOf(), ["wide-mid:row-gap", "wide-mid:column-gap", "wide-mid+hover:color"])
	run("DesignSetToken", { design, token: "breakpoint-mid" })
	assert.sameMembers(keysOf(), ["wide-800:row-gap", "wide-800:column-gap", "wide-800+hover:color"])
})

it("updates a dark color alone, preserves it on default edits and clears it separately", () => {
	const { act, board, call } = door()
	let keys = 0
	const run = (command: Parameters<typeof act>[0]["command"], input: unknown) =>
		act({ command, input, key: `k${++keys}` }, call)
	const design = run("DesignCreate", { title: "Modes" }).doc?.id ?? ""
	const token = "color-brand"
	const read = () => board.designs.canvas(design).tokens.get(token)
	run("DesignSetToken", { design, token, value: "#123456" })
	run("DesignSetToken", { design, token, dark: "#abcdef" })
	assert.strictEqual(read()?.value, "#123456")
	run("DesignSetToken", { design, token, value: "#333333" })
	assert.strictEqual(read()?.dark, "#abcdef")
	run("DesignSetToken", { design, token, dark: null })
	assert.isUndefined(read()?.dark)
	assert.strictEqual(read()?.value, "#333333")
	assert.isFalse(read()?.deleted)
	run("DesignSetToken", { design, token, modes: { "brand-b": "#ff0000", dark: "#000000" } })
	assert.deepStrictEqual([read()?.modes, read()?.dark], [{ "brand-b": "#ff0000" }, "#000000"])
	assert.throws(
		() => run("DesignSetToken", { design, token, modes: { "Brand B": "#ff0000" } }),
		/lower case words/u,
	)
	assert.throws(() => run("DesignSetToken", { design, token, modes: { compact: "8px" } }), /color/u)
	run("DesignSetToken", { design, token, modes: { "brand-b": null } })
	assert.isUndefined(read()?.modes)
	assert.isFalse(read()?.deleted)
})

const themed = (rich: boolean, choice = false) => {
	const { act, board, call } = door()
	const design =
		act({ command: "DesignCreate", input: { title: "Colors" }, key: "create" }, call).doc?.id ?? ""
	const color = "var(--color-brand)"
	const result = board.designs.edit(
		design,
		0,
		[
			{ _tag: "SetToken", id: "base", token: "color-brand", value: "#fff", dark: "#333" },
			{ _tag: "SetToken", id: "alias", token: "color-title", value: color },
			{
				_tag: "AddLayer",
				id: "master",
				layer: "master",
				kind: "frame",
				home: { page: FIRST_PAGE },
				place: "a",
				styles: { color },
			},
			{
				_tag: "AddLayer",
				id: "label",
				layer: "label",
				kind: "text",
				home: { parent: "master" },
				place: "a",
				content: "Label",
				styles: { color },
				...(rich && { runs: [{ from: 1, to: 3, styles: { color } }] }),
			},
			{ _tag: "SetLayer", id: "component", layer: "master", slot: "component", value: "1" },
			{
				_tag: "AddLayer",
				id: "frame",
				layer: "dark",
				kind: "frame",
				home: { page: FIRST_PAGE },
				place: "b",
				styles: { "color-scheme": "dark", color },
			},
			{
				_tag: "AddLayer",
				id: "child",
				layer: "child",
				kind: "text",
				home: { parent: "dark" },
				place: "a",
				content: "Title",
				styles: { color, "background-color": "var(--color-title)" },
				runs: [{ from: 1, to: 3, styles: { color } }],
			},
			{
				_tag: "AddLayer",
				id: "copy",
				layer: "use",
				kind: "frame",
				home: { parent: "dark" },
				place: "b",
			},
			{ _tag: "SetLayer", id: "mastered", layer: "use", slot: "master", value: "master" },
		],
		call.actor,
	)
	assert.isTrue(
		result.outcomes.every((outcome) => outcome === "applied"),
		result.outcomes.join(","),
	)
	if (choice) {
		const value = JSON.stringify([
			{
				_tag: "Choice",
				id: "tone",
				name: "Tone",
				default: "normal",
				options: [
					{ id: "normal", name: "Normal", parts: {} },
					{ id: "muted", name: "Muted", parts: { label: { styles: { color } } } },
				],
			},
		])
		const set = board.designs.edit(
			design,
			0,
			[{ _tag: "SetLayer", id: "options", layer: "master", slot: "props", value }],
			call.actor,
		)
		assert.deepStrictEqual(set.outcomes, ["applied"])
	}
	const canvas = () => board.designs.canvas(design)
	const html = (id: string) => layerHtml(canvas(), canvas().layers.get(id)!, { tokens: true })
	return {
		canvas,
		html,
		remove: () =>
			act(
				{ command: "DesignSetToken", input: { design, token: "color-brand" }, key: "delete" },
				call,
			),
	}
}
it("freezes dark and light styles, rich text, aliases and shared component parts on deletion", () => {
	const { html, remove, canvas } = themed(false)
	assert.include(html("dark"), "--color-brand: #333")
	assert.include(html("master"), "--color-brand: #fff")
	remove()
	assert.include(html("dark"), "--color-title: #333")
	assert.include(html("master"), "--color-title: #fff")
	assert.notInclude(html("dark"), "--color-brand")
	assert.notInclude(html("master"), "--color-brand")
	assert.notInclude(html("dark"), "#fff")
	assert.include(html("master"), "color: #fff")
	assert.strictEqual(canvas().layers.get("child")?.runs?.[0]?.styles["color"], "#333")
	assert.strictEqual(canvas().layers.get("use")?.parts.get("label")?.styles?.get("color"), "#333")
})
it("refuses a deletion that would freeze shared rich text as instance content", () => {
	const { html, remove } = themed(true)
	const original = html("dark")
	assert.include(refusedBy(remove) ?? "", "rich text")
	assert.equal(html("dark"), original)
})

it("keeps a token needed by an inactive choice", () => {
	const { remove, canvas } = themed(false, true)
	assert.include(refusedBy(remove) ?? "", "Muted")
	assert.isFalse(canvas().tokens.get("color-brand")?.deleted)
})

import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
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
})

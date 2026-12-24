import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { refusedToken, refusedValue } from "../src/StyleValues.ts"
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
	const { act } = makeDoor(board, false)
	let keys = 0
	const run = (command: Parameters<typeof act>[0]["command"], input: unknown) =>
		act({ command, input, key: `k${(keys += 1)}` }, call)
	return { board, run }
}

/** The words a refusal gave, or undefined for an answer. */
const refusedBy = (work: () => void): string | undefined => {
	const result = answering(work)
	return Result.isFailure(result) ? result.failure.reason : undefined
}

// SEEN (KIR-1394): font size -10, line height -2, letter spacing abc, rotation abc and radius -4
// were saved as typed; the browser dropped each and the design looked the same
describe("what a layer's type, corners and turn take", () => {
	it("is a value the browser draws, and the words say what the property takes", () => {
		const fine: ReadonlyArray<readonly [string, string]> = [
			["font-size", "16px"],
			["font-size", "1.25rem"],
			["font-size", "var(--text-lg)"],
			["line-height", "1.5"],
			["line-height", "24px"],
			["line-height", "normal"],
			["letter-spacing", "-0.02em"],
			["letter-spacing", "0"],
			["font-weight", "700"],
			["font-weight", "bold"],
			["rotate", "-45deg"],
			["rotate", "0.25turn"],
			["border-top-left-radius", "8px"],
			["border-top-left-radius", "50%"],
			["border-top-left-radius", "8px 4px"],
			["padding-top", "calc(1rem + 2px)"],
			["row-gap", "0"],
			["color", "abc"],
			["transition-duration", "150ms, 0.2s"],
			["transition-delay", "-1s"],
			["transition-property", "color, opacity"],
			["transition-timing-function", "ease-out, cubic-bezier(0.2, 0, 0, 1)"],
			["transition-timing-function", "var(--ease-soft)"],
		]
		for (const [prop, value] of fine) {
			assert.isUndefined(refusedValue(prop, value), `${prop}: ${value}`)
		}
		const wrong: ReadonlyArray<readonly [string, string, string]> = [
			["font-size", "-10px", "A font size"],
			["font-size", "abc", "A font size"],
			["line-height", "-2", "A line height"],
			["letter-spacing", "abc", "Letter spacing"],
			["font-weight", "heavy", "A font weight"],
			["font-weight", "1200", "A font weight"],
			["rotate", "abc", "A rotation"],
			["rotate", "45", "A rotation"],
			["border-top-left-radius", "-4px", "A radius"],
			["border-top-left-radius", "x", "A radius"],
			["padding-top", "red", "A radius, padding"],
			["transition-duration", "150", "How long a change"],
			["transition-duration", "-1s", "How long a change"],
			["transition-delay", "soon", "A delay"],
			["transition-property", "1px", "What eases"],
			["transition-timing-function", "bouncy", "An easing"],
		]
		for (const [prop, value, words] of wrong) {
			assert.include(refusedValue(prop, value) ?? "", words, `${prop}: ${value}`)
		}
	})

	it("is refused at the door, and the layer keeps what it had", () => {
		const { board, run } = door()
		const design = run("DesignCreate", { title: "Scratch" }).doc?.id ?? ""
		run("DesignDraw", {
			design,
			html: `<div style="width: 200px"><p style="font-size: 20px">Hello</p></div>`,
		})
		const text =
			[...board.designs.canvas(design).layers.values()].find((each) => each.kind === "text")?.id ??
			""
		const reason = refusedBy(() => {
			run("DesignChange", { design, layer: text, styles: { "font-size": "-10px" } })
		})
		assert.include(reason ?? "", "A font size is a length of 0 or more")
		assert.strictEqual(
			board.designs.canvas(design).layers.get(text)?.styles.get("font-size"),
			"20px",
		)
	})
})

describe("what a token takes", () => {
	it("is a value of its kind, read from its name, that does not come back to itself", () => {
		assert.isUndefined(refusedToken("spacing-4", "8px", []))
		assert.isUndefined(refusedToken("color-brand", "#3355ff", []))
		assert.isUndefined(refusedToken("brand", "#3355ff", []))
		assert.isUndefined(refusedToken("font-body", "Inter, sans-serif", []))
		assert.isUndefined(refusedToken("opacity-half", "0.5", []))
		assert.isUndefined(
			refusedToken("color-b", "var(--color-c)", [{ name: "color-c", value: "#fff" }]),
		)
		assert.include(refusedToken("spacing-4", "#ff0000", []) ?? "", "A radius, padding or gap")
		assert.include(refusedToken("spacing-4", "-8px", []) ?? "", "A radius, padding or gap")
		assert.include(refusedToken("color-brand", "not a color", []) ?? "", "is a color")
		assert.include(refusedToken("brand", "abc", []) ?? "", "starts with its kind")
		assert.include(refusedToken("opacity-half", "50", []) ?? "", "from 0 to 1")
		assert.include(
			refusedToken("color-c", "var(--color-b)", [{ name: "color-b", value: "var(--color-c)" }]),
			"come back to itself",
		)
	})

	// SEEN (KIR-1394): DesignSetToken took spacing-4 = #ff0000 and a var() loop, and
	// DesignSetTextStyle took fontSize -5px and fontWeight heavy, each answered as set
	it("is refused at the door, for tokens and for text styles", () => {
		const { board, run } = door()
		const design = run("DesignCreate", { title: "Scratch" }).doc?.id ?? ""
		const tokens = () =>
			board.designs
				.edit(design, 0, [], { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 0 })
				.tokens.filter((each) => !each.deleted)
				.map((each) => `${each.name}=${each.value}`)
		assert.include(
			refusedBy(() => run("DesignSetToken", { design, token: "spacing-4", value: "#ff0000" })) ??
				"",
			"A radius, padding or gap",
		)
		run("DesignSetToken", { design, token: "color-c", value: "#ffffff" })
		run("DesignSetToken", { design, token: "color-b", value: "var(--color-c)" })
		assert.include(
			refusedBy(() =>
				run("DesignSetToken", { design, token: "color-c", value: "var(--color-b)" }),
			) ?? "",
			"come back to itself",
		)
		assert.sameMembers(tokens(), ["color-c=#ffffff", "color-b=var(--color-c)"])

		const style = {
			design,
			style: "heading",
			fontFamily: "Inter",
			fontSize: "24px",
			fontWeight: "700",
			lineHeight: "1.2",
			letterSpacing: "0",
		}
		assert.include(
			refusedBy(() => run("DesignSetTextStyle", { ...style, fontSize: "-5px" })) ?? "",
			"A font size",
		)
		assert.include(
			refusedBy(() => run("DesignSetTextStyle", { ...style, fontWeight: "heavy" })) ?? "",
			"A font weight",
		)
		assert.include(run("DesignSetTextStyle", style).done, "Set the text style heading")
	})
})

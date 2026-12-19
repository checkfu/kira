import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

// SEEN (KIR-1277): a text style the design lacks was refused "There is no such layer or page in
// this design", though the layer was there: an agent went looking for another layer
describe("a text style named at the door that the design lacks", () => {
	it("is refused by its name, with the styles there are", () => {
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
		const refusedBy = (command: Parameters<typeof act>[0]["command"], input: unknown) => {
			const result = answering(() => {
				run(command, input)
			})
			return Result.isFailure(result) ? result.failure.reason : undefined
		}
		const design = run("DesignCreate", { title: "Probe" }).doc?.id ?? ""
		run("DesignDraw", { design, html: `<div style="width: 200px"><p>Hello</p></div>` })
		const text =
			[...board.designs.canvas(design).layers.values()].find((each) => each.kind === "text")?.id ??
			""
		assert.strictEqual(
			refusedBy("DesignChange", { design, layer: text, textStyle: "nope" }),
			"Probe has no text style named nope: it has none yet. Make one with DesignSetTextStyle.",
		)
		run("DesignSetTextStyle", {
			design,
			style: "big",
			fontFamily: "Inter, sans-serif",
			fontSize: "32px",
			fontWeight: "700",
			lineHeight: "1.2",
			letterSpacing: "0px",
		})
		assert.strictEqual(
			refusedBy("DesignChange", { design, layer: text, textStyle: "nope" }),
			"Probe has no text style named nope: its text styles are big.",
		)
		run("DesignChange", { design, layer: text, textStyle: "big" })
		assert.strictEqual(board.designs.canvas(design).layers.get(text)?.textStyle, "big")
	})
})

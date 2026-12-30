import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { pagesOf } from "../src/Canvas.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

describe("a design's pages at the door", () => {
	const setup = () => {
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
		const design = run("DesignCreate", { title: "Probe" }).doc?.id ?? ""
		run("DesignAddPage", { design, name: "Two" })
		return { board, design, run, pages: () => pagesOf(board.designs.canvas(design)) }
	}

	it("refuses a rename to another page's name but lets a page keep its own", () => {
		const { design, run, pages } = setup()
		const result = answering(() => {
			run("DesignRenamePage", { design, page: "Two", name: "Page 1" })
		})
		assert.strictEqual(
			Result.isFailure(result) ? result.failure.reason : undefined,
			"Probe already has a page named Page 1.",
		)
		const names = () => pages().map((page) => page.name)
		assert.deepStrictEqual(names().toSorted(), ["Page 1", "Two"])
		run("DesignRenamePage", { design, page: "Two", name: "Two" })
		run("DesignRenamePage", { design, page: "Two", name: "Mobile" })
		assert.deepStrictEqual(names().toSorted(), ["Mobile", "Page 1"])
	})

	it("leaves both pages alone until a person gives them distinct names", () => {
		const { board, design, run, pages } = setup()
		const second = pages()[1]
		assert.isDefined(second)
		const rename = (value: string, id: string) =>
			board.designs.change(
				design,
				[{ _tag: "SetPage", id, page: second.id, slot: "name", value }],
				person(ADA, 1_800_000_000_001),
				id,
			)
		rename("Page 1", "duplicate")
		const before = pages()
		assert.deepStrictEqual(
			before.map((page) => page.name),
			["Page 1", "Page 1"],
		)
		for (const command of ["DesignRemovePage", "DesignMovePage"] as const) {
			const result = answering(() => run(command, { design, page: "Page 1" }))
			assert.deepStrictEqual(Result.isFailure(result) ? result.failure : undefined, {
				refused: "BadInput",
				reason:
					"More than one page is named Page 1. Give them distinct names in the design editor first.",
			})
			assert.deepStrictEqual(pages(), before)
		}
		rename("Two", "resolve")
		run("DesignRemovePage", { design, page: "Page 1" })
		run("DesignRenamePage", { design, page: "Two", name: "Page 1" })
		run("DesignRenamePage", { design, page: "Page 1", name: "Mobile" })
		assert.deepStrictEqual(
			pages().map(({ id, name }) => [id, name]),
			[[second.id, "Mobile"]],
		)
	})
})

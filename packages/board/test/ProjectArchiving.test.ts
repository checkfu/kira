import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { SCRIPT_MOST } from "../src/SetupWords.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What a project says is done as an archived session's worktree is put away on a person's machine.

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)

describe("a project's archive settings", () => {
	it("begin as no script and a kept branch, and each change is undone like any", () => {
		const { people, projects, history, undo } = makeBoard(memory())
		people.join(ADA, "Ada", ada(1))
		projects.create({ id: "p1", title: "Web" }, ada(2), "p1")
		const held = () => {
			const project = projects.get("p1")
			return [project?.archive_script, project?.delete_branch]
		}
		assert.deepStrictEqual(held(), [null, false])
		projects.edit("p1", "archive_script", null, "docker compose down", ada(3), "a1")
		projects.edit("p1", "delete_branch", false, true, ada(4), "a2")
		assert.deepStrictEqual(held(), ["docker compose down", true])
		for (const { seq, field } of history("project", "p1")) {
			if (field === "archive_script" || field === "delete_branch") {
				undo(seq, ada(5), `undo-${field}`)
			}
		}
		assert.deepStrictEqual(held(), [null, false])
	})

	it("takes no script too long to read, and no word for yes but yes", () => {
		const { people, projects } = makeBoard(memory())
		people.join(ADA, "Ada", ada(1))
		projects.create({ id: "p1", title: "Web" }, ada(2), "p1")
		assert.throws(() =>
			projects.edit("p1", "archive_script", null, "x".repeat(SCRIPT_MOST + 1), ada(3), "a1"),
		)
		assert.throws(() => projects.edit("p1", "delete_branch", false, "yes", ada(3), "a2"))
		assert.deepStrictEqual(projects.get("p1")?.delete_branch, false)
	})
})

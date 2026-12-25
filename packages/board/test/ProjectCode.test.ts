import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { assert, describe, it } from "vitest"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)

// The migration's backfill marks a project that only has a repository as a Code
// project; one that has issues stays visible in Issues. The filter reads the flag.

describe("a project's Code flag", () => {
	it("applies reviewed scripts together, checks both fields and leaves omitted fields alone", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", ada(1))
		board.projects.create({ id: "p1", title: "web" }, ada(2), "k1")
		const source = {
			folder: "/work",
			revision: "a".repeat(40),
			scripts: {
				setup_script: "echo ready",
				archive_script: "echo done",
				run_script: "echo run",
			},
		}
		const before = { setup_script: null, archive_script: null, run_script: null }
		const change = (
			at: number,
			setup_script: string | null,
			archive_script: string | null,
			scripts: Partial<typeof source.scripts>,
		) =>
			board.projects.importScripts(
				"p1",
				{
					source: { ...source, scripts },
					before: { setup_script, archive_script, run_script: "echo run" },
				},
				ada(at),
				"test" + at,
			)
		assert.throws(
			() =>
				board.projects.importScripts(
					"p1",
					{ source, before },
					{ by: "agent_demo", kind: "agent", for: ADA, at: 3, door: "mcp" },
					"denied",
				),
			"Only a person can do this",
		)
		board.projects.importScripts("p1", { source, before }, ada(3), "first")
		assert.include(board.projects.get("p1"), source.scripts)
		assert.throws(
			() => change(4, "echo ready", null, { setup_script: "echo new" }),
			"The project scripts changed. Review them again.",
		)
		assert.include(board.projects.get("p1"), source.scripts)
		change(5, "echo ready", "echo done", { setup_script: "echo new" })
		const saved = board.projects.get("p1")
		assert.include(saved, { setup_script: "echo new", archive_script: "echo done" })
		change(6, "echo new", "echo done", { setup_script: "echo new" })
		assert.deepStrictEqual(board.projects.get("p1"), saved)
	})
	it("marks a project that only has a repository as one of Code's, and one with issues as not", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", ada(1))
		made.projects.create({ id: "p1", title: "Web" }, ada(2), "k1")
		made.projects.edit("p1", "repo", null, "https://github.com/acme/web", ada(2), "k1r")
		made.projects.create({ id: "p2", title: "Ops" }, ada(2), "k2")
		made.projects.create({ id: "p3", title: "Both" }, ada(2), "k3")
		made.projects.edit("p3", "repo", null, "https://github.com/acme/both", ada(2), "k3r")
		made.issues.file({ id: "i1", title: "One", project: "p3", status: "todo" }, ada(3), "i1")
		// the migration's own backfill, run over what a workspace of before held
		sql.run(
			"UPDATE projects SET code = 1 WHERE repo IS NOT NULL AND id NOT IN " +
				"(SELECT DISTINCT project FROM issues WHERE project IS NOT NULL)",
		)
		const codes = sql.all("SELECT id, code FROM projects ORDER BY id")
		assert.deepStrictEqual(codes, [
			{ id: "p1", code: 1 },
			{ id: "p2", code: 0 },
			{ id: "p3", code: 0 },
		])
		// and the flag reads through the board
		assert.isTrue(made.projects.get("p1")?.code)
		assert.isFalse(made.projects.get("p2")?.code)
		assert.isFalse(made.projects.get("p3")?.code)
	})

	it("lists only Code's projects or only Issues projects, by the filter", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", ada(1))
		made.projects.create({ id: "p1", title: "Web" }, ada(2), "k1")
		made.projects.create({ id: "p2", title: "Ops" }, ada(2), "k2")
		sql.run("UPDATE projects SET code = 1 WHERE id = 'p1'")
		const code = made.projects.list({ code: true, archived: true }, { take: 20 })
		assert.deepStrictEqual(
			code.entries.map((each) => each.id),
			["p1"],
		)
		const issues = made.projects.list({ code: false, archived: true }, { take: 20 })
		assert.deepStrictEqual(
			issues.entries.map((each) => each.id),
			["p2"],
		)
	})
})

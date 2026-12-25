import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { machineServers, toolServersIn, toolServersText } from "../src/ToolServers.ts"
import type { ProjectServer } from "../src/ToolServers.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// The tool servers a project gives its sessions: what is kept, who may say so, and what a machine is told.

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)
const DATABASE: ProjectServer = {
	_tag: "Program",
	name: "database",
	command: "db-mcp",
	args: ["--read-only"],
	values: [{ name: "DATABASE_URL", from: "SHOP_DB" }],
	on: true,
}
const errors = (values: ReadonlyArray<{ header: string; from: string }> = []): ProjectServer => ({
	_tag: "Connection",
	connection: "c1",
	values,
	on: true,
})
const CONNECTION = {
	id: "c1",
	server: "https://mcp.errors.example/v1",
	kind: "mcp",
	state: "working",
	signedInBy: null,
} as const

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.projects.create({ id: "p1", title: "Shop" }, ada(2), "p1")
	return board
}

describe("a project's tool servers", () => {
	it("are a person's to set, are read back, and are undone like any change", () => {
		const { projects, history, undo } = setUp()
		const text = toolServersText([DATABASE])
		assert.throws(
			() =>
				projects.edit(
					"p1",
					"tool_servers",
					null,
					text,
					{ by: "agent_1", kind: "agent", for: ADA, door: "mcp", at: 3 },
					"a1",
				),
			"Only a person can do this",
		)
		projects.edit("p1", "tool_servers", null, text, ada(3), "a2")
		assert.deepStrictEqual(toolServersIn(projects.get("p1")?.tool_servers), [DATABASE])
		assert.deepStrictEqual(
			projects.withToolServers().map(({ id }) => id),
			["p1"],
		)
		const line = history("project", "p1").find(({ field }) => field === "tool_servers")
		undo(line?.seq ?? 0, ada(4), "u1")
		assert.deepStrictEqual(projects.withToolServers(), [])
	})

	it("take no unknown connection, no server twice, no name of kira's own, and no text that is not a list", () => {
		const { projects } = setUp()
		const set = (text: string) => projects.edit("p1", "tool_servers", null, text, ada(3), "a1")
		assert.throws(
			() => set(JSON.stringify([errors()])),
			"That connection isn't one of the workspace's",
		)
		for (const servers of [
			[DATABASE, DATABASE],
			[{ ...DATABASE, name: "kira" }],
			[{ ...DATABASE, command: "two\nlines" }],
			[{ ...DATABASE, values: [{ name: "TOKEN", from: "the secret itself" }] }],
			{},
		]) {
			assert.throws(
				() => set(JSON.stringify(servers)),
				"That can't be the tool_servers of a project",
			)
		}
	})

	it("reach a machine by the connection's own address, and only those of use there", () => {
		assert.deepStrictEqual(machineServers([errors(), DATABASE], [CONNECTION]), [
			{
				_tag: "Http",
				name: "mcp_errors_example",
				url: "https://mcp.errors.example/v1",
				values: [],
			},
			{
				_tag: "Program",
				name: "database",
				command: "db-mcp",
				args: ["--read-only"],
				values: [{ name: "DATABASE_URL", from: "SHOP_DB" }],
			},
		])
		// never by the name kira's own tools have
		assert.deepStrictEqual(
			machineServers([errors()], [{ ...CONNECTION, server: "https://kira/mcp" }]).map(
				({ name }) => name,
			),
			["kira_2"],
		)
		assert.deepStrictEqual(machineServers([{ ...DATABASE, on: false }], []), [])
		assert.deepStrictEqual(machineServers([errors()], []), [])
		assert.deepStrictEqual(
			machineServers([errors()], [{ ...CONNECTION, state: "disconnected" }]),
			[],
		)
		// its key rests with the agent service: a machine needs one of its own
		const signedIn = [{ ...CONNECTION, signedInBy: ADA }]
		assert.deepStrictEqual(machineServers([errors()], signedIn), [])
		assert.lengthOf(machineServers([errors([{ header: "X-Key", from: "KEY" }])], signedIn), 1)
	})
})

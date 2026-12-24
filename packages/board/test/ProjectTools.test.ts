import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { hostedUse, saysYes, useDigest } from "../src/ProjectTools.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Who says a project's hosted sessions may use a connection: whoever signed in to it, or an admin.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const FIND = { name: "find_errors", description: "Finds errors", readOnly: true }

const setUp = (more: { readonly ownAccount?: string } = {}, signedInBy?: string) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.projects.create({ id: "p1", title: "Shop" }, person(BEN, 2), "p1")
	board.connections.start(
		{ id: "c1", owner: "workspace", server: "https://mcp.errors.example/v1", ...more },
		person(ADA, 3),
		"c1",
	)
	board.connections.checked(
		"c1",
		{ attempt: 1, ok: true, tools: [FIND], ...(signedInBy === undefined ? {} : { signedInBy }) },
		4,
	)
	board.connections.confirm(
		"c1",
		board.connections.get("c1")?.foundDigest ?? "",
		["find_errors"],
		person(ADA, 5),
		"ok",
	)
	const list = (key: string, to: string | null) =>
		board.projects.edit(
			"p1",
			"tool_servers",
			board.projects.get("p1")?.tool_servers ?? null,
			to,
			person(BEN, 6),
			key,
		)
	list("t1", JSON.stringify([{ _tag: "Connection", connection: "c1", values: [], on: true }]))
	const connection = () => {
		const found = board.connections.get("c1")
		assert.isDefined(found)
		return found
	}
	const use = () => {
		const project = board.projects.get("p1")
		assert.isDefined(project)
		return hostedUse(project, connection())
	}
	const allow = (by: string, key: string, digest: string | null = useDigest(connection())) =>
		board.projectTools.allow("p1", "c1", digest, person(by, 7), key)
	return { board, list, use, allow }
}

describe("a connection's use by a project's hosted sessions", () => {
	it("waits for an admin's yes, which a member who listed it cannot give", () => {
		const { board, use, allow } = setUp()
		assert.strictEqual(use(), "waiting")
		assert.throws(() => allow(BEN, "no"), /admin|owner/u)
		assert.throws(() => allow(ADA, "stale", "another list"), /changed/u)
		allow(ADA, "yes")
		assert.strictEqual(use(), "given")
		// said again with the same key, it is one line of history
		allow(ADA, "yes")
		assert.strictEqual(
			board.history("project", "p1").filter(({ field }) => field === "tools_allowed").length,
			1,
		)
		// no edit sets it
		assert.throws(() =>
			// @ts-expect-error not a field a person changes
			board.projects.edit("p1", "tools_allowed", null, "[]", person(ADA, 8), "sneak"),
		)
		allow(ADA, "back", null)
		assert.strictEqual(use(), "waiting")
	})

	it("is said by the member who signed in to it", () => {
		const { use, allow } = setUp({}, BEN)
		allow(BEN, "yes")
		assert.strictEqual(use(), "given")
	})

	it("on a person's own account is theirs alone to say, whoever is an admin", () => {
		const { use, allow } = setUp({ ownAccount: ADA })
		assert.throws(() => allow(BEN, "no"), /Ada/u)
		allow(ADA, "yes")
		assert.strictEqual(use(), "given")
	})

	it("is only of one the project lists", () => {
		const { list, allow } = setUp()
		list("t2", null)
		assert.throws(() => allow(ADA, "yes"), /tool servers/u)
	})

	it("tells a yes given, or given again, from one taken back", () => {
		const yes = (connection: string, digest: string) => ({ connection, digest, by: ADA, at: 1 })
		const one = JSON.stringify([yes("c1", "d1")])
		const both = JSON.stringify([yes("c1", "d1"), yes("c2", "d1")])
		assert.isTrue(saysYes(null, one))
		assert.isTrue(saysYes(one, both))
		assert.isTrue(saysYes(one, JSON.stringify([yes("c1", "d2")])))
		assert.isFalse(saysYes(both, one))
		assert.isFalse(saysYes(one, null))
	})
})

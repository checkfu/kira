import { assert, describe, it } from "vitest"
import { Schema } from "effect"
import { makeBoard } from "../src/Board.ts"
import { answering, COMMANDS, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { admitCommand, admitRpc, REACH, roleFor } from "../src/Gate.ts"
import type { Rpc } from "../src/Gate.ts"
import { hasRole, Role } from "../src/People.ts"
import { isRefused } from "../src/Refused.ts"
import { migrate, rows } from "../src/Sql.ts"
import { MIGRATIONS } from "../src/Tables.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory, unmigrated } from "./sqlite.ts"

// What each role may do (People.ts, Gate.ts), held by the lists of calls themselves: every call and
// every command, for each role, for a person and for the agent that acts for them.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const CY = "cy@example.com"
const BOT = `agent_${"b".repeat(32)}`

/** Ada owns it, Ben has the role asked, with an agent of his own; Cy is a member. */
const world = (role: Role = "member") => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 2), true)
	board.people.join(CY, "Cy", person(CY, 3), true)
	board.bots.connect(BOT, "Ben's agent", person(BEN, 4))
	const now = (to: Role) => sql.run("UPDATE people SET role = ? WHERE email = ?", to, BEN)
	now(role)
	return { board, sql, now }
}
/** A bot of Ada's that everyone may write to, and a project: what a chat app is linked to. */
const MAX = `agent_${"d".repeat(32)}`
const shares = (board: ReturnType<typeof world>["board"]) => {
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 4), null)
	board.hosted.edit(MAX, { shared: true }, person(ADA, 4))
	board.projects.create({ id: "p", title: "Launch" }, person(ADA, 4), "p")
}
const agent: Actor = { by: BOT, kind: "agent", for: BEN, door: "mcp", at: 9 }

/** Ben's agent waits for his yes to file an issue. */
const waits = (board: ReturnType<typeof world>["board"], id: string) =>
	board.approvals.ask(
		{
			id,
			bot: BOT,
			for: BEN,
			day: "1970-01-01",
			why: "It is new",
			held: { command: "IssueFile", input: JSON.stringify({ title: "Held" }), key: id },
			shown: "IssueFile",
		},
		8,
	)

/** How a call ended: its refusal's words, or nothing. */
const said = (work: () => void): string | undefined => {
	try {
		work()
		return undefined
	} catch (error) {
		if (isRefused(error)) {
			return `${error.tag}: ${error.message}`
		}
		throw error
	}
}
const isRpc = (name: string): name is Rpc => name in REACH
const RPCS = Object.keys(REACH).filter(isRpc)

describe("roles", () => {
	it("lets each role make the calls its role allows and no other, itself and by its agent", () => {
		for (const role of Role.literals) {
			const { board } = world(role)
			for (const rpc of RPCS) {
				const reach = REACH[rpc]
				const may = hasRole(role, roleFor(reach))
				assert.strictEqual(
					said(() => admitRpc(rpc, person(BEN, 9), board)) === undefined,
					may,
					`${role}: ${rpc}`,
				)
				const persons = typeof reach === "object" && "person" in reach
				assert.strictEqual(
					said(() => admitRpc(rpc, agent, board)) === undefined,
					may && !persons,
					`${role}'s agent: ${rpc}`,
				)
			}
			for (const command of COMMANDS) {
				assert.strictEqual(
					said(() => admitCommand(command, agent, {}, board)) === undefined,
					role !== "viewer",
					`${role}'s agent: ${command}`,
				)
			}
		}
	})

	it("refuses a viewer an edit, at the gate and at the door, and says why", () => {
		const { board } = world("viewer")
		const words = "NotYours: You can look at this workspace, not change it. Ask an admin for more."
		assert.strictEqual(
			said(() => admitRpc("IssueEdit", person(BEN, 9), board)),
			words,
		)
		const call: DoorCall = { actor: agent, link: (path) => path, newId: (type) => `${type}_1` }
		const answered = answering(() =>
			makeDoor(board, false).act(
				{ command: "IssueFile", input: { title: "Ship it" }, key: "k" },
				call,
			),
		)
		assert.include(answered._tag === "Failure" ? answered.failure.reason : "", words.slice(10))
	})

	it("reads the role on each call: an agent signed in before its person was lowered is refused at its next one", () => {
		const { board, now } = world("member")
		assert.isUndefined(said(() => admitCommand("IssueFile", agent, {}, board)))
		now("viewer")
		// still signed in, so it reads
		assert.isTrue(board.bots.signedIn(BEN, BOT))
		assert.isUndefined(said(() => admitRpc("People", agent, board)))
		assert.include(said(() => admitCommand("IssueFile", agent, {}, board)) ?? "", "NotYours")
		now("admin")
		assert.isUndefined(said(() => admitRpc("PersonInvite", person(BEN, 9), board)))
		now("member")
		assert.strictEqual(
			said(() => admitRpc("PersonInvite", person(BEN, 9), board)),
			"NotYours: Only an admin can do that. Ask Ada.",
		)
	})

	it("has an owner make or lower an owner, an admin the rest, and always keeps one owner", () => {
		const { board } = world("admin")
		const { setRole, remove, get } = board.people
		assert.strictEqual(setRole(CY, "admin", person(BEN, 5)).role, "admin")
		setRole(CY, "member", person(BEN, 6))
		for (const work of [
			() => setRole(CY, "owner", person(BEN, 7)),
			() => setRole(BEN, "owner", person(BEN, 7)),
			() => setRole(ADA, "member", person(BEN, 7)),
			() => remove(ADA, person(BEN, 7)),
		]) {
			assert.strictEqual(said(work), "NotYours: Only an owner can do that. Ask Ada.")
		}
		assert.strictEqual(
			said(() => setRole(BEN, "member", person(CY, 7))),
			"NotYours: Only an admin can do that. Ask Ada or Ben.",
		)
		assert.include(said(() => remove(BEN, person(CY, 7))) ?? "", "Only an admin")
		for (const work of [
			() => setRole(ADA, "admin", person(ADA, 8)),
			() => remove(ADA, person(ADA, 8)),
		]) {
			assert.include(said(work) ?? "", "A workspace needs an owner")
		}
		setRole(CY, "owner", person(ADA, 9))
		remove(ADA, person(ADA, 10))
		assert.strictEqual(get(CY)?.role, "owner")
		// who comes back comes back a member, whatever they were
		board.people.invite(ADA, person(CY, 11))
		assert.strictEqual(board.people.join(ADA, "Ada", person(ADA, 12)).role, "member")
	})

	it("has nobody's agent change a role, an owner's neither", () => {
		const { board } = world("owner")
		assert.include(said(() => board.people.setRole(CY, "admin", agent)) ?? "", "PeopleOnly")
		assert.include(said(() => admitRpc("PersonSetRole", agent, board)) ?? "", "PeopleOnly")
	})

	it("stops what works for someone made a viewer, and leaves their issues theirs", () => {
		const { board, sql } = world("member")
		board.issues.file(
			{ id: "issue_1", title: "Ship it", assignee: BEN, delegate: BOT },
			person(BEN, 5),
			"f",
		)
		sql.run(
			`INSERT INTO bot_tasks (id, bot, person, prompt, cron, timezone, next_at, created_at, updated_at)
			VALUES ('t', ?, ?, 'Look', '0 9 * * *', 'UTC', 9, 5, 5)`,
			BOT,
			BEN,
		)
		waits(board, "approval_1")
		board.setRole(BEN, "viewer", person(ADA, 10))
		assert.isFalse(board.bots.signedIn(BEN, BOT))
		assert.deepStrictEqual(board.tasks.due(20), [])
		const issue = board.issues.get("issue_1")
		assert.deepStrictEqual([issue?.assignee, issue?.delegate], [BEN, null])
		assert.strictEqual(board.approvals.get("approval_1")?.state, "withdrawn")
		// nor may they connect another
		const again = `agent_${"c".repeat(32)}`
		assert.include(
			said(() => board.bots.connect(again, "Another", person(BEN, 11))) ?? "",
			"You can look at this workspace",
		)
		assert.isFalse(board.people.works(BEN))
	})

	it("ends the account of their own a person connected for the workspace, once they can't themself", () => {
		for (const leaves of ["viewer", "removed"] as const) {
			const { board } = world("admin")
			board.connections.start(
				{
					id: "connection_own",
					owner: "workspace",
					server: "https://mail.example.com/mcp",
					ownAccount: BEN,
				},
				person(BEN, 10),
				"own",
			)
			if (leaves === "viewer") {
				board.setRole(BEN, "viewer", person(ADA, 11))
			} else {
				board.removePerson(BEN, person(ADA, 11), "gone")
			}
			assert.strictEqual(board.connections.get("connection_own")?.state, "disconnected", leaves)
		}
	})

	it("lets go of the chat app links of someone who does no work here now, and of nobody else's", () => {
		const { board } = world("member")
		shares(board)
		const link = { type: "chatapp", sender: "U0", path: "/p", application: "A0", team: "T0" }
		board.chatChannels.made({ ...link, id: "inc_ben", bot: MAX, person: BEN }, 5)
		board.chatChannels.made({ ...link, id: "inc_cy", bot: MAX, person: CY }, 5)
		const inProject = { ...link, project: "p", agent: "agent_code" }
		board.projectChat.made({ ...inProject, id: "inc_ben_p", person: BEN }, 5)
		board.projectChat.made({ ...inProject, id: "inc_cy_p", person: CY }, 5)
		assert.deepStrictEqual([board.chatChannels.over(9), board.projectChat.over(9)], [[], []])
		board.setRole(BEN, "viewer", person(ADA, 10))
		assert.deepStrictEqual(board.chatChannels.over(9), ["inc_ben"])
		assert.deepStrictEqual(board.projectChat.over(9), ["inc_ben_p"])
		// and a session it starts meanwhile is taken up for nobody
		assert.deepStrictEqual(
			board.projectChat.onAgent("agent_code").map(({ id }) => id),
			["inc_cy_p"],
		)
		board.chatChannels.revoked("inc_ben", 11)
		assert.deepStrictEqual(board.chatChannels.over(9), [])
	})

	it("lets go of a chat app link once its bot is out of its person's reach, or its project archived", () => {
		for (const leaves of ["unshared", "retired"] as const) {
			const { board } = world("member")
			shares(board)
			const link = { type: "chatapp", sender: "U0", path: "/p", application: "A0", team: "T0" }
			board.chatChannels.made({ ...link, id: "inc_ada", bot: MAX, person: ADA }, 5)
			board.chatChannels.made({ ...link, id: "inc_ben", bot: MAX, person: BEN }, 5)
			const inProject = { ...link, project: "p", agent: "agent_code" }
			board.projectChat.made({ ...inProject, id: "inc_ben_p", person: BEN }, 5)
			assert.deepStrictEqual([board.chatChannels.over(9), board.projectChat.over(9)], [[], []])
			if (leaves === "unshared") {
				board.hosted.edit(MAX, { shared: false }, person(ADA, 10))
			} else {
				board.disconnectBot(MAX, person(ADA, 10))
			}
			// shared no longer, it is its own person's still; retired, nobody writes to it
			assert.deepStrictEqual(
				board.chatChannels.over(9),
				leaves === "unshared" ? ["inc_ben"] : ["inc_ada", "inc_ben"],
			)
			board.projects.edit("p", "archived", false, true, person(ADA, 11), "archive-p")
			assert.deepStrictEqual(board.projectChat.over(9), ["inc_ben_p"])
			// and a session it starts meanwhile is taken up for nobody
			assert.deepStrictEqual(board.projectChat.onAgent("agent_code"), [])
		}
	})

	it("reads again, as a held command runs, what its agent may do now", () => {
		const { board } = world("member")
		waits(board, "approval_1")
		// made read-only while its question waited
		board.bots.set(BOT, "mayWrite", false, person(BEN, 10))
		const answered = makeDoor(board, false).answer("approval_1", true, person(BEN, 11))
		assert.strictEqual(answered.state, "failed")
		assert.include(answered.result ?? "", "This agent may read and post messages")
	})

	it("invites someone with a role, an owner by an owner, and withdraws an admin's invitations as they stop being one", () => {
		const { board } = world("admin")
		const DEE = "dee@example.com"
		assert.include(said(() => board.people.invite(DEE, person(CY, 5))) ?? "", "Only an admin")
		assert.include(
			said(() => board.people.invite(DEE, person(BEN, 5), "owner")) ?? "",
			"Only an owner",
		)
		board.people.invite(DEE, person(ADA, 5), "viewer")
		assert.strictEqual(board.people.join(DEE, "Dee", person(DEE, 6)).role, "viewer")
		const EVE = "eve@example.com"
		board.people.invite(EVE, person(BEN, 7), "admin")
		board.imports.start("import_1", "tracker", person(BEN, 7))
		board.setRole(BEN, "member", person(ADA, 8))
		assert.include(said(() => board.people.join(EVE, "Eve", person(EVE, 9))) ?? "", "NotInvited")
		assert.strictEqual(board.imports.get("import_1")?.state, "stopped")
	})

	it("withdraws an owner's invitation of an owner as they stop being one, and no other of theirs", () => {
		const { board } = world("owner")
		const DEE = "dee@example.com"
		const EVE = "eve@example.com"
		board.people.invite(DEE, person(BEN, 5), "owner")
		board.people.invite(EVE, person(BEN, 5), "admin")
		board.setRole(BEN, "admin", person(ADA, 6))
		assert.include(said(() => board.people.join(DEE, "Dee", person(DEE, 7))) ?? "", "NotInvited")
		assert.strictEqual(board.people.join(EVE, "Eve", person(EVE, 7)).role, "admin")
	})

	it("lets anyone leave by themself", () => {
		const { board } = world("viewer")
		assert.isUndefined(said(() => board.removePerson(BEN, person(BEN, 9), "leave")))
		assert.strictEqual(board.people.get(BEN)?.state, "removed")
	})

	it("keeps the workspace's connections an admin's and an agent's own its person's", () => {
		const { board, now } = world("member")
		const start = (id: string, owner: string, at: number) =>
			board.connections.start(
				{ id, owner, server: "https://mcp.example.com/mcp" },
				person(BEN, at),
				id,
			)
		assert.include(said(() => start("connection_w", "workspace", 10)) ?? "", "Only an admin")
		assert.isUndefined(said(() => start("connection_b", BOT, 11)))
		now("admin")
		assert.isUndefined(said(() => start("connection_w", "workspace", 12)))
		now("member")
		const { attach, bringsOutside, disconnect } = board.connections
		// a member's own agent takes it, and lets it go
		assert.isUndefined(said(() => attach("connection_w", BOT, true, person(BEN, 13), "take")))
		for (const work of [
			() => bringsOutside("connection_w", true, false, person(BEN, 14), "outside"),
			() => disconnect("connection_w", person(BEN, 14), "end"),
		]) {
			assert.include(said(work) ?? "", "Only an admin")
		}
		assert.isUndefined(said(() => disconnect("connection_b", person(BEN, 15), "endown")))
	})

	it("leaves a person's own account, connected for the workspace, theirs to end once they are no admin", () => {
		const { board, now } = world("admin")
		board.connections.start(
			{
				id: "connection_own",
				owner: "workspace",
				server: "https://mail.example.com/mcp",
				ownAccount: BEN,
			},
			person(BEN, 10),
			"own",
		)
		now("member")
		const end = (who: string, at: number) =>
			board.connections.disconnect("connection_own", person(who, at), `end:${who}`)
		assert.include(said(() => end(ADA, 11)) ?? "", "NotYourAccount")
		assert.include(said(() => end(CY, 12)) ?? "", "Only an admin")
		assert.isUndefined(said(() => end(BEN, 13)))
	})
})

describe("the roles of a workspace from before them", () => {
	const before = MIGRATIONS.findIndex((entry) => entry.includes("people DROP COLUMN owner"))
	const upgraded = (people: ReadonlyArray<readonly [string, string, number, number]>) => {
		const sql = unmigrated()
		migrate(sql, MIGRATIONS.slice(0, before))
		for (const [email, state, joined, owner] of people) {
			sql.run(
				"INSERT INTO people (email, name, joined_at, state, owner) VALUES (?, ?, ?, ?, ?)",
				email,
				email,
				joined,
				state,
				owner,
			)
		}
		migrate(sql, MIGRATIONS)
		return Object.fromEntries(
			rows(
				sql,
				Schema.Struct({ email: Schema.String, role: Schema.String }),
				"SELECT email, role FROM people",
			).map(({ email, role }) => [email, role]),
		)
	}

	it("makes who started it the owner and everyone else a member", () => {
		assert.deepStrictEqual(
			upgraded([
				[BEN, "active", 1, 0],
				[ADA, "active", 2, 1],
				[CY, "invited", 3, 0],
			]),
			{ [ADA]: "owner", [BEN]: "member", [CY]: "member" },
		)
	})

	it("makes whoever is here longest the owner where who started it has left", () => {
		assert.deepStrictEqual(
			upgraded([
				[ADA, "removed", 1, 0],
				[CY, "active", 3, 0],
				[BEN, "active", 2, 0],
			]),
			{ [ADA]: "member", [BEN]: "owner", [CY]: "member" },
		)
		assert.deepStrictEqual(upgraded([]), {})
	})
})

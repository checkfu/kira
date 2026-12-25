import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { appNameOf, isAppServer, isServerOf, serverNameOf, WORKSPACE } from "../src/Connections.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const SERVER = "https://mail.example.com/mcp"

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	const connect = (id: string, label: string | null) =>
		board.connections.start(
			{ id, owner: WORKSPACE, server: SERVER, label },
			person(ADA, 2),
			`k-${id}`,
		)
	return { board, connect }
}
const refused = (work: () => void): string => {
	try {
		work()
		return "ran"
	} catch (error) {
		if (isRefused(error)) {
			return error.tag
		}
		throw error
	}
}

describe("two accounts of one app", () => {
	it("are told apart by what a person calls them, on a screen and in the server names a bot sees", () => {
		const { board, connect } = setUp()
		const work = connect("connection_aaaaaaaaaaaa", "Work")
		const plain = connect("connection_bbbbbbbbbbbb", null)
		assert.deepStrictEqual([work, plain].map(appNameOf), [
			"mail.example.com · Work",
			"mail.example.com",
		])
		const named = board.connections.label(plain.id, null, "Élodie's club", person(ADA, 3), "k-n")
		assert.strictEqual(appNameOf(named), "mail.example.com · Élodie's club")
		assert.deepStrictEqual([work, plain, named].map(serverNameOf), [
			"app_aaaaaaaaaaaa_work",
			"app_bbbbbbbbbbbb",
			"app_bbbbbbbbbbbb_elodie-s-club",
		])
		// a call asked for before it was named is still known as its own, and as no other's
		assert.isTrue(isServerOf(named, serverNameOf(plain)))
		assert.isFalse(isServerOf(work, serverNameOf(named)))
	})

	it("keep to the names the agent service takes, whatever they are called", () => {
		const { connect } = setUp()
		const names = ["x".repeat(60), "工作", "a -- b", "_-_", "1234567890123-- 5"].map((label, at) =>
			serverNameOf(connect(`connection_${String(at).repeat(12)}`, label)),
		)
		for (const name of names) {
			assert.match(name, /^[A-Za-z0-9-]+(?:_[A-Za-z0-9-]+)*$/u)
			assert.isAtMost(name.length, 32)
			assert.isTrue(isAppServer(name))
		}
	})

	it("are named by who may change the connection, in words of at most sixty characters", () => {
		const { board, connect } = setUp()
		const { id } = connect("connection_aaaaaaaaaaaa", "Work")
		const { label } = board.connections
		assert.strictEqual(
			refused(() => void label(id, "Work", "Mine", person(BEN, 3), "k1")),
			"NotYours",
		)
		assert.notStrictEqual(
			refused(() => void label(id, "Work", "x".repeat(61), person(ADA, 4), "k2")),
			"ran",
		)
		assert.strictEqual(label(id, "Work", null, person(ADA, 5), "k3").label, null)
	})
})

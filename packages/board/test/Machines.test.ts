import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const ada = (at = 10) => person(ADA, at)
const bob = (at = 30) => person(BOB, at)
const claude = actorOf(ADA, `agent_${"c".repeat(32)}`, "mcp", 20)
const MINI = { id: `machine_${"a".repeat(32)}`, name: "Studio Mac mini" } as const
const LAPTOP = { id: `machine_${"b".repeat(32)}`, name: "Laptop" } as const

const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		return
	}
	assert.fail(`expected ${tag}`)
}
const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, person(ADA, 1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	return made
}

describe("machines", () => {
	it("connects once for its person, and connecting it again answers the same machine", () => {
		const { machines } = board()
		const connected = machines.connect(MINI, ada())
		assert.deepStrictEqual(connected, {
			...MINI,
			owner: ADA,
			connectedAt: 10,
			lastSeenAt: null,
			revokedAt: null,
			canAcp: 0,
			runsBots: 0,
			connector: null,
		})
		assert.deepStrictEqual(machines.connect({ ...MINI, name: "Other" }, ada(50)), connected)
		refused("IdTaken", () => machines.connect(MINI, bob()))
		refused("BadInput", () => machines.connect({ id: "mini", name: "Mini" }, ada()))
		refused("BadInput", () => machines.connect({ ...LAPTOP, name: " " }, ada()))
	})

	it("is seen by everyone, and changed only by its owner", () => {
		const { machines } = board()
		machines.connect(MINI, ada())
		machines.connect(LAPTOP, bob())
		assert.deepStrictEqual(
			machines.all(bob()).map((machine) => [machine.id, machine.owner]),
			[
				[LAPTOP.id, BOB],
				[MINI.id, ADA],
			],
		)
		assert.strictEqual(machines.get(MINI.id, bob()).owner, ADA)
		refused("NotYours", () => machines.rename(MINI.id, "Mine now", bob()))
		refused("NotYours", () => machines.revoke(MINI.id, bob()))
		refused("NotFound", () => machines.get(`machine_${"f".repeat(32)}`, bob()))
	})

	it("lets anyone watch a terminal on it, and only its owner type", () => {
		const { machines } = board()
		machines.connect(MINI, ada())
		assert.strictEqual(machines.open(MINI.id, ada()).steer, true)
		assert.strictEqual(machines.open(MINI.id, bob()).steer, false)
		refused("PeopleOnly", () => machines.open(MINI.id, claude))
		// its own line is its owner's alone
		refused("NotFound", () => machines.admit(MINI.id, BOB))
		assert.strictEqual(machines.admit(MINI.id, ADA).name, "Studio Mac mini")
		machines.revoke(MINI.id, ada())
		refused("NotFound", () => machines.open(MINI.id, ada()))
	})

	it("is a person's to connect, look at, rename and revoke, never a bot's", () => {
		const { machines } = board()
		machines.connect(MINI, ada())
		refused("PeopleOnly", () => machines.connect(LAPTOP, claude))
		refused("PeopleOnly", () => machines.get(MINI.id, claude))
		refused("PeopleOnly", () => machines.all(claude))
		refused("PeopleOnly", () => machines.rename(MINI.id, "Bot's", claude))
		refused("PeopleOnly", () => machines.revoke(MINI.id, claude))
		assert.strictEqual(machines.rename(MINI.id, "Mini", ada()).name, "Mini")
		refused("BadInput", () => machines.rename(MINI.id, "", ada()))
	})

	it("refuses a revoked machine's next connect, and keeps when it was revoked", () => {
		const { machines } = board()
		machines.connect(MINI, ada())
		assert.strictEqual(machines.revoke(MINI.id, ada(40)).revokedAt, 40)
		assert.strictEqual(machines.revoke(MINI.id, ada(60)).revokedAt, 40)
		refused("NotFound", () => machines.admit(MINI.id, ADA))
		refused("NotFound", () => machines.connect(MINI, ada(70)))
		assert.deepStrictEqual(machines.of(ADA), [])
		assert.deepStrictEqual(
			machines.of(ADA, { revoked: true }).map((machine) => machine.id),
			[MINI.id],
		)
	})

	it("revokes a person's machines when they are removed from the workspace", () => {
		const { machines, removePerson } = board()
		machines.connect(MINI, ada())
		machines.connect(LAPTOP, bob())
		removePerson(BOB, ada(90), "k1")
		refused("NotFound", () => machines.admit(LAPTOP.id, BOB))
		assert.strictEqual(machines.of(BOB, { revoked: true })[0]?.revokedAt, 90)
		assert.strictEqual(machines.admit(MINI.id, ADA).revokedAt, null)
	})

	it("marks when its line came up without a line of history or a new pulse", () => {
		const { machines, pulse, history } = board()
		machines.connect(MINI, ada())
		const before = pulse()
		machines.seen(MINI.id, 500)
		assert.strictEqual(machines.get(MINI.id, ada()).lastSeenAt, 500)
		assert.strictEqual(pulse(), before)
		assert.deepStrictEqual(history("machine", MINI.id), [])
	})

	it("comes back from a backup", () => {
		const first = board()
		first.machines.connect(MINI, ada())
		const second = makeBoard(memory())
		second.restore(first.backup())
		assert.strictEqual(second.machines.admit(MINI.id, ADA).name, "Studio Mac mini")
	})
})

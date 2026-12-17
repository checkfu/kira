import { assert, describe, it } from "vitest"
import type { Definition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// The value a webhook's check signs deliveries with is kept by the automation and the name its
// check gives it: given in the trigger card before the draft with that name is saved, and dropped
// once no version checks by the name any more.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`

const checked = (name: string): Definition => ({
	trigger: {
		kind: "webhook",
		verification: { _tag: "GitHub", secretRef: `{{secrets.${name}}}` },
	},
	start: "say",
	steps: { say: { kind: "agent", prompt: "Look at it.", next: null } },
	bot: BOT,
	budget: 0,
})

const setUp = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(BOT, "Claude", person(ADA, 2))
	for (const name of ["FIRST", "SECOND"]) {
		board.secrets.added(
			{ name, site: "https://sender.example", header: "authorization", before: "" },
			{ vault: `v_${name}`, credential: `c_${name}` },
			person(ADA, 3),
		)
	}
	board.automations.create({ id: "a1", title: "Hooked" }, person(ADA, 4), "a1")
	return { board, sql }
}

describe("a webhook check's signing secret", () => {
	// SEEN: the card says to keep the value, then save the draft; a value kept before the draft that
	// names it was saved was dropped as the check of no version, and the first delivery had none
	it("is kept when it is given before the draft that names it is saved", () => {
		const { board } = setUp()
		board.automations.saveDraft("a1", 0, checked("FIRST"), person(ADA, 5), "d1")
		board.webhookVerifySecrets.keptFor("a1", "SECOND", "the-value")
		assert.strictEqual(board.webhookVerifySecrets.valueOf("a1", "SECOND"), "the-value")
		board.automations.saveDraft("a1", 1, checked("SECOND"), person(ADA, 6), "d2")
		assert.strictEqual(board.webhookVerifySecrets.valueOf("a1", "SECOND"), "the-value")
	})

	it("goes when neither the live nor the newest version checks by its name", () => {
		const { board } = setUp()
		board.webhookVerifySecrets.keptFor("a1", "FIRST", "first-value")
		const first = board.automations.saveDraft("a1", 0, checked("FIRST"), person(ADA, 5), "d1")
		board.automations.turnOn("a1", 1, first.digest, {}, person(ADA, 6), "on1")
		board.automations.saveDraft("a1", 1, checked("SECOND"), person(ADA, 7), "d2")
		// the live version still checks by FIRST
		assert.strictEqual(board.webhookVerifySecrets.valueOf("a1", "FIRST"), "first-value")
		const second = board.automations.saveDraft("a1", 2, checked("SECOND"), person(ADA, 8), "d3")
		board.automations.turnOn("a1", 3, second.digest, {}, person(ADA, 9), "on2")
		// said at the next draft with a webhook that is saved
		board.automations.saveDraft("a1", 3, checked("SECOND"), person(ADA, 10), "d4")
		assert.isUndefined(board.webhookVerifySecrets.valueOf("a1", "FIRST"))
	})
})

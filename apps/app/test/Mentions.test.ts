import { assert, describe, it } from "vitest"
import {
	mentionablesOf,
	mentionedAgentsOf,
	mentionRuns,
	storedMentions,
	typedMentions,
} from "../src/Mentions.ts"

const ADA = { email: "ada@example.com", name: "Ada" }
const BOB = { email: "bob@example.com", name: "Bob" }
const CLAUDE = `agent_${"c".repeat(32)}`
const GONE = `agent_${"d".repeat(32)}`
const agents = [
	{ id: CLAUDE, client: "Claude", owner: ADA.email, connected: true, connectedAt: 1 },
	{ id: GONE, client: "Codex", owner: BOB.email, connected: false, connectedAt: 2 },
]
const AGAIN = `agent_${"e".repeat(32)}`
const named = [ADA, BOB, ...mentionedAgentsOf([ADA, BOB], agents)]

describe("mentions", () => {
	it("offers members and connected agents, each agent with whose it is", () => {
		assert.deepStrictEqual(mentionablesOf(named), [
			{ id: ADA.email, name: "Ada", kind: "person" },
			{ id: BOB.email, name: "Bob", kind: "person" },
			{ id: CLAUDE, name: "Claude · Ada's", kind: "agent" },
		])
	})

	it("stores a typed name as the email or the agent's id, and shows it by name again", () => {
		const typed = "@Claude · Ada's can you help @Bob with this?"
		const stored = storedMentions(typed, mentionablesOf(named))
		assert.strictEqual(stored, `@${CLAUDE} can you help @${BOB.email} with this?`)
		assert.strictEqual(typedMentions(stored, named), typed)
		assert.deepStrictEqual(
			mentionRuns(stored, named).flatMap((run) => (run._tag === "Mention" ? [run.name] : [])),
			["Claude · Ada's", "Bob"],
		)
	})

	it("numbers a person's second sign-in of one app, so each name is one agent's", () => {
		const twice = [
			ADA,
			...mentionedAgentsOf(
				[ADA],
				[
					{ id: AGAIN, client: "Claude", owner: ADA.email, connected: true, connectedAt: 9 },
					...agents,
				],
			),
		]
		assert.deepStrictEqual(
			twice.map((each) => each.name),
			["Ada", "Claude · Ada's", "Claude · Ada's 2"],
		)
		assert.strictEqual(
			storedMentions("@Claude · Ada's 2 and @Claude · Ada's", mentionablesOf(twice)),
			`@${AGAIN} and @${CLAUDE}`,
		)
	})

	it("leaves an agent that is no longer connected as the text it was stored as", () => {
		const stored = `@${GONE} are you there?`
		assert.deepStrictEqual(mentionRuns(stored, named), [{ _tag: "Text", text: stored }])
	})
})

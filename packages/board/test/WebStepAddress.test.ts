import { assert, describe, it } from "vitest"
import type { Definition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A web request step names its host outright. An address that reads as one host and goes to another
// (a sign-in written before the host, a backslash, a host that runs on into a query) is not named:
// a person reading what an automation sends, or approving it, must be able to trust the host shown.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`

const sending = (url: string): Definition => ({
	trigger: { kind: "manual" },
	start: "call",
	steps: { call: { kind: "web", method: "GET", url, next: null } },
	bot: BOT,
	budget: 0,
})

const problemsOf = (url: string) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(BOT, "Claude", person(ADA, 2))
	board.automations.create({ id: "a1", title: "Sends" }, person(ADA, 3), "a1")
	return board.automations
		.saveDraft("a1", 0, sending(url), person(ADA, 4), "d1")
		.problems.map((problem) => problem.why)
}

describe("the host of a web request", () => {
	it("is named outright when it is a host, with a port or a path or query after", () => {
		for (const url of [
			"https://api.example.com/v1/{{trigger.body.id}}",
			"https://api.example.com",
			"https://api.example.com:8443/x",
			"https://api.example.com?id=1",
			"https://münchen.example/x",
		]) {
			assert.deepStrictEqual(problemsOf(url), [], url)
		}
	})

	it("is not named when the address reads as one host and goes to another, or fills the host in", () => {
		for (const url of [
			"https://trusted.example@evil.example/x",
			"https://trusted.example:pw@evil.example/x",
			String.raw`https://evil.example\@trusted.example/x`,
			String.raw`https://trusted.example\.evil.example/x`,
			"https://{{trigger.body.host}}/x",
			"https://trusted.example@{{trigger.body.host}}/x",
			"http://api.example.com/x",
			"https://api.example.com:99999999/x",
			"https:///x",
			// the agent service refuses an address with a fragment
			"https://api.example.com#top",
		]) {
			assert.strictEqual(problemsOf(url).length > 0, true, url)
		}
	})
})

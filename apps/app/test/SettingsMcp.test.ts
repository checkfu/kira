import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { ConnectAgent } from "../src/design/ConnectAgent.ts"
import { Effect } from "effect"
import { describe, it } from "vitest"
import {
	DOOR_LOCAL_COMMAND,
	DOOR_LOCAL_PRINTED,
	DOOR_LOCAL_SETS,
	DOOR_UNKNOWN,
	Mcp,
} from "../src/settings/Mcp.ts"

// Settings' "Connect an AI app": the address an AI app connects to, with a copy button, whenever
// this Kira knows it; one plain line when it does not. Nothing on it speaks to a developer.

const DOOR = "https://door.example.com"
const ANY_OTHER_APP = "Any other app that connects by MCP: give it the server address above."
const start = () => HtmlScene.make(Mcp, {})
const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))

describe("settings: connect an AI app", () => {
	// SEEN by the captain: a deployed workspace was told about `bun run dev`
	it("shows the address with its copy button when the door's address is known", () => {
		scene((s) => {
			s.loaded("door", { url: DOOR })
				.expect(Locator.text(`${DOOR}/mcp`))
				.toExist()
				.expect(HtmlLocator.role("button", { name: "Copy" }))
				.toHaveCount(2)
				.expect(Locator.text("bun", { exact: false }))
				.toBeAbsent()
				.expect(Locator.text(DOOR_UNKNOWN))
				.toBeAbsent()
		})
	})

	// SEEN: the only client offered was one command-line client, named; any other app had no word
	it("tells any other app that connects by MCP to use the address, under the command", () => {
		scene((s) => {
			s.loaded("door", { url: DOOR }).expect(Locator.text(ANY_OTHER_APP)).toExist()
		})
		scene((s) => {
			// with no address above, there is nothing to give it
			s.loaded("door", { url: null }).expect(Locator.text(ANY_OTHER_APP)).toBeAbsent()
		})
	})

	// SEEN by a newcomer on a fresh clone: they are whoever set it up, and were told to ask them
	it("tells a run on this machine where the address is, with the command's gap and the setting", () => {
		scene((s) => {
			s.loaded("door", { url: null, local: true })
				.expect(Locator.text(DOOR_LOCAL_PRINTED))
				.toExist()
				.expect(Locator.text(DOOR_LOCAL_COMMAND))
				.toExist()
				.expect(Locator.text(DOOR_LOCAL_SETS))
				.toExist()
				.expect(Locator.text(DOOR_UNKNOWN))
				.toBeAbsent()
				// a command with a gap in it is not one to copy
				.expect(HtmlLocator.role("button", { name: "Copy" }))
				.toBeAbsent()
		})
		// told its door, a local run shows it as any run does; and a deployed one is as it was
		scene((s) => {
			s.loaded("door", { url: "http://localhost:1337", local: true })
				.expect(Locator.text("http://localhost:1337/mcp"))
				.toExist()
				.expect(Locator.text(DOOR_LOCAL_PRINTED))
				.toBeAbsent()
		})
		scene((s) => {
			s.loaded("door", { url: null, local: false })
				.expect(Locator.text(DOOR_UNKNOWN))
				.toExist()
				.expect(Locator.text(DOOR_LOCAL_PRINTED))
				.toBeAbsent()
		})
	})

	it("says who knows the address when this kira has not said it", () => {
		scene((s) => {
			s.loaded("door", { url: null })
				.expect(Locator.text(DOOR_UNKNOWN))
				.toExist()
				.expect(HtmlLocator.role("button", { name: "Copy" }))
				.toBeAbsent()
				.expect(Locator.text("bun", { exact: false }))
				.toBeAbsent()
				// nothing a person on a deployed workspace cannot act on: no README, no commands
				.expect(Locator.text("README", { exact: false }))
				.toBeAbsent()
				.expect(HtmlLocator.role("status"))
				.toHaveText(
					"This workspace hasn't said where AI apps connect. Ask whoever set it up for the address.",
				)
		})
	})
})

describe("a design's Connect your agent", () => {
	const startAgent = () => HtmlScene.make(ConnectAgent, {})
	const agent = (work: (s: Effect.Success<ReturnType<typeof startAgent>>) => void) =>
		Effect.runSync(Effect.scoped(Effect.map(startAgent(), work)))

	it("says the same to a run on this machine, and what it always said elsewhere", () => {
		agent((s) => {
			s.loaded("door", { url: null, local: true })
				.expect(Locator.text(DOOR_LOCAL_PRINTED))
				.toExist()
				.expect(Locator.text(DOOR_LOCAL_COMMAND))
				.toExist()
				.expect(Locator.text(DOOR_UNKNOWN))
				.toBeAbsent()
		})
		agent((s) => {
			s.loaded("door", { url: null }).expect(Locator.text(DOOR_UNKNOWN)).toExist()
		})
	})
})

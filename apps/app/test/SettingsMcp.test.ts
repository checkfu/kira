import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator, Scene } from "effect/ui/testing"
import { ConnectAgent } from "../src/design/ConnectAgent.ts"
import { BotListed } from "@kira/board/ApiPeople"
import { Effect, Schema } from "effect"
import { assert, describe, it } from "vitest"
import { Mcp } from "../src/settings/Mcp.ts"
import {
	ConnectClients,
	DOOR_LOCAL_COMMAND,
	DOOR_LOCAL_PRINTED,
	DOOR_UNKNOWN,
} from "../src/settings/McpClients.ts"

// Settings' "Connect an AI app": the address an AI app connects to and how each common app is given
// it (the blocks are ConnectClients, tested in McpClients.test.ts), above the apps connected now.

describe("settings: connect an AI app", () => {
	it("places the address and the apps' blocks above the apps connected", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Mcp, {}), (s) => {
					s.expect(HtmlLocator.role("heading", { name: "Connect an AI app" }))
						.toExist()
						.expect(HtmlLocator.role("heading", { name: "Connected apps" }))
						.toExist()
					assert.lengthOf(Scene.children(s.view, ConnectClients), 1)
				}),
			),
		)
	})
})

describe("a design's Connect your agent", () => {
	const startAgent = () => HtmlScene.make(ConnectAgent, {})
	const agent = (work: (s: Effect.Success<ReturnType<typeof startAgent>>) => void) =>
		Effect.runSync(Effect.scoped(Effect.map(startAgent(), work)))

	it("says the same to a run on this machine, and what it always said elsewhere", () => {
		agent((s) => {
			s.loaded("bots", [])
				.loaded("hosted", [])
				.loaded("door", { url: null, local: true })
				.expect(Locator.text(DOOR_LOCAL_PRINTED))
				.toExist()
				.expect(Locator.text(DOOR_LOCAL_COMMAND))
				.toExist()
				.expect(Locator.text(DOOR_UNKNOWN))
				.toBeAbsent()
		})
		agent((s) => {
			s.loaded("bots", [])
				.loaded("hosted", [])
				.loaded("door", { url: null })
				.expect(Locator.text(DOOR_UNKNOWN))
				.toExist()
		})
	})

	// SEEN (KIR-1398): the steps took a third of the inspector on every design, while the person's
	// own agent had just drawn on it
	it("leaves out the steps for a person whose own app is connected, and says where they are", () => {
		const bot = (connected: boolean) =>
			Schema.decodeSync(BotListed)({
				id: `agent_${"c".repeat(32)}`,
				client: "Claude Code",
				owner: "ada@example.com",
				connected,
				connectedAt: 1,
				disconnectedAt: connected ? null : 2,
				paused: false,
				mayWrite: true,
				trusted: true,
				mayStartCode: false,
				memory: null,
			})
		agent((s) => {
			s.loaded("bots", [bot(true)])
				.loaded("hosted", [])
				.loaded("door", { url: null, local: true })
				.expect(Locator.text(DOOR_LOCAL_PRINTED))
				.toBeAbsent()
				.expect(HtmlLocator.role("link", { name: "Connect another" }))
				.toHaveAttribute("href", "/settings/mcp")
		})
		// one signed out is no agent connected: the steps are back
		agent((s) => {
			s.loaded("bots", [bot(false)])
				.loaded("hosted", [])
				.loaded("door", { url: null, local: true })
				.expect(Locator.text(DOOR_LOCAL_PRINTED))
				.toExist()
		})
	})
})

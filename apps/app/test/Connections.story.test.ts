import { ToastProvider } from "effect/ui/kit"
import { Story } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Effect } from "effect"
import { refusal } from "@kira/board/Refused"
import { Connections } from "../src/bots/Connections.ts"
import { ConnectionsMessage } from "../src/bots/ConnectionsParts.ts"
import { BotConnections, BotConnectionsMessage } from "../src/bots/BotConnections.ts"
import { ConnectionAttach, DisconnectTool } from "../src/Kira.ts"
import { failureOf, IDLE } from "../src/Asked.ts"
import { showToast } from "../src/ui/uicontext/components/Toast.ts"

// What stands open on the Connections page, and on a bot's page: one union each, every path of it
// taken here by a message. The forms and drawers as a person sees them are the Plays'
// (Connections.test.ts, BotConnections.test.ts).

const BOT = `agent_${"c".repeat(32)}`
const C1 = "c1"
const APP = "app-made-up"

/** One Story, its scope closed when the test ends. */
const story = (name: string, run: () => Promise<void>) => it(name, run)

describe("what stands open on the Connections page", () => {
	story(
		"is one thing at a time: an app's form, the form for a server by its address, or a connection's drawer",
		() =>
			Effect.gen(function* () {
				const s = yield* Story.make(Connections, {})
				s.keepPending("me")
					.keepPending("keys")
					.keepPending("bots")
					.keepPending("people")
					.keepPending("connections")
				s.send(ConnectionsMessage.PickedAppWall({ id: APP }))
				assert.deepStrictEqual(s.model.open, { _tag: "App", id: APP })
				s.send(ConnectionsMessage.ClickedCustomWall())
				assert.deepStrictEqual(s.model.open, { _tag: "Custom" })
				s.send(ConnectionsMessage.ClickedCard({ id: C1 }))
				assert.deepStrictEqual(s.model.open, { _tag: "Drawer", id: C1 })
				// shut, or either form connected one: nothing stands open
				s.send(ConnectionsMessage.ClosedSheet())
				assert.strictEqual(s.model.open, null)
				s.send(ConnectionsMessage.ClickedCustomWall()).send(
					ConnectionsMessage.ConnectedCustomServerForm(),
				)
				assert.strictEqual(s.model.open, null)
				s.send(ConnectionsMessage.PickedAppWall({ id: APP })).send(
					ConnectionsMessage.ConnectedConnectForm(),
				)
				assert.strictEqual(s.model.open, null)
			}).pipe(Effect.scoped, Effect.runPromise),
	)

	story("a disconnect shuts the drawer, and says so when the server says it is done", () =>
		Effect.gen(function* () {
			const s = yield* Story.make(Connections, {})
			s.keepPending("me")
				.keepPending("keys")
				.keepPending("bots")
				.keepPending("people")
				.keepPending("connections")
			s.send(ConnectionsMessage.ClickedCard({ id: C1 }))
			// asked first, and kept: its drawer is open again
			const leave = ConnectionsMessage.ClickedDisconnect({
				id: C1,
				server: "https://tools.example.com",
			})
			s.send(leave)
			s.send(ConnectionsMessage.CanceledDisconnect())
			assert.deepStrictEqual(s.model.open, { _tag: "Drawer", id: C1 })
			s.send(leave)
			s.send(ConnectionsMessage.ConfirmedDisconnect()).expectExact(DisconnectTool)
			assert.deepStrictEqual(s.pending[0]?.command.args, { id: C1 })
			assert.strictEqual(s.model.open, null)
			s.resolve(DisconnectTool, undefined)
			s.sent(
				ToastProvider,
				showToast({
					id: "bot-connections:disconnected",
					title: "Disconnected https://tools.example.com.",
					variant: "success",
				}),
			)
			assert.deepStrictEqual(s.model.asked, IDLE)
			// refused: said under the wall, and the drawer stays shut
			s.send(leave)
			s.send(ConnectionsMessage.ConfirmedDisconnect())
			s.fail(DisconnectTool, refusal("NotYours", "That connection isn't yours."))
			assert.strictEqual(failureOf(s.model.asked), "That connection isn't yours.")
		}).pipe(Effect.scoped, Effect.runPromise),
	)
})

describe("the sheet on a bot's page", () => {
	story(
		"shows the wall, an app's form or the form for a server by its address, and goes back to the wall after a connect",
		() =>
			Effect.gen(function* () {
				const s = yield* Story.make(BotConnections, {
					bot: BOT,
					name: "Max",
				})
				s.keepPending("connections").keepPending("hosted").keepPending("me").keepPending("people")
				s.send(BotConnectionsMessage.ClickedConnect())
				assert.deepStrictEqual(s.model.shown, { _tag: "Wall" })
				s.send(BotConnectionsMessage.PickedAppWall({ id: APP }))
				assert.deepStrictEqual(s.model.shown, { _tag: "App", id: APP })
				s.send(BotConnectionsMessage.ConnectedConnectForm())
				assert.deepStrictEqual(s.model.shown, { _tag: "Wall" })
				s.send(BotConnectionsMessage.ClickedCustomWall())
				assert.deepStrictEqual(s.model.shown, { _tag: "Custom" })
				s.send(BotConnectionsMessage.ConnectedCustomServerForm())
				assert.deepStrictEqual(s.model.shown, { _tag: "Wall" })
				s.send(BotConnectionsMessage.ClosedSheet())
				assert.strictEqual(s.model.shown, null)
			}).pipe(Effect.scoped, Effect.runPromise),
	)

	story("takes a workspace connection for the bot once, and says why when the server refuses", () =>
		Effect.gen(function* () {
			const s = yield* Story.make(BotConnections, {
				bot: BOT,
				name: "Max",
			})
			s.keepPending("connections").keepPending("hosted").keepPending("me").keepPending("people")
			s.send(BotConnectionsMessage.ToggledTake({ id: C1, on: true })).expectExact(ConnectionAttach)
			assert.deepStrictEqual(s.pending[0]?.command.args, { id: C1, bot: BOT, on: true })
			s.resolve(ConnectionAttach, undefined)
			assert.deepStrictEqual(s.model.asked, IDLE)
			s.send(BotConnectionsMessage.ToggledTake({ id: C1, on: false }))
			s.fail(ConnectionAttach, refusal("NotFound", "That connection is gone."))
			assert.strictEqual(failureOf(s.model.asked), "That connection is gone.")
		}).pipe(Effect.scoped, Effect.runPromise),
	)
})

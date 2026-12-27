import { WRONG_SIGNING } from "@kira/board/SecretRefs"
import { Deferred, Effect, Layer, Redacted, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import {
	ChatApp,
	ChatAppsOf,
	LinkChatApp,
	linkWords,
	UnlinkChatApp,
	WRONG_ID,
	WRONG_TOKEN,
} from "../src/bots/ChatApp.ts"
import type { LinkState } from "../src/bots/ChatApp.ts"
import { ChatAppOf } from "../src/kira/ChatApps.ts"
import { beaIsMember, StageMessage, world } from "./world.ts"

// A member's own private conversation in the team's chat app, linked to a bot: said as linked or not;
// given in fields that keep nothing; sent by the bot's id; taken away. A group is never linked.

const TOKEN = "xoxb-9f3a71-token-never-shown"
const SIGNING = "sign-5c11-secret-never-shown"
const BOT = `agent_${"a".repeat(32)}`
const none: LinkState = { link: null, conversations: [], steps: [], groups: false }
const linked: LinkState = {
	link: { type: "chatapp", sender: "U0BEN", path: "/v1/incoming/inc_1", at: 1 },
	conversations: [{ at: "2026-12-15T09:00:00.000Z" }],
	steps: [],
	groups: false,
}
const button = (name: string) => HtmlLocator.role("button", { name })

const Stage = Html.component({
	name: "ChatAppStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		ChatApp(h, { key: "app", props: { where: `/api/bots/${BOT}`, name: "Max", kind: "bot" } }),
})

/** What the server says of the link, what it was sent, and what it answers a send with. */
const server = (answers: {
	state: LinkState
	error?: string | null
	/** the chat apps the agent service lists: by default one */
	apps?: ReadonlyArray<{ readonly id: string; readonly name: string }>
}) => {
	const sent: Array<{
		readonly where: string
		readonly app: string
		readonly application: string
		readonly team: string
		readonly sender: string
		readonly token: string
		readonly signing: string
	}> = []
	const removed: Array<string> = []
	const layer = Layer.mergeAll(
		ChatAppOf.toLayer(Effect.succeed(() => Effect.succeed(answers.state))),
		ChatAppsOf.toLayer(
			Effect.succeed(() =>
				Effect.succeed({ apps: answers.apps ?? [{ id: "chatapp", name: "Chat App" }] }),
			),
		),
		LinkChatApp.toLayer(
			Effect.succeed((given) =>
				Effect.sync(() => {
					sent.push({
						...given,
						token: Redacted.value(given.token),
						signing: Redacted.value(given.signing),
					})
					if ((answers.error ?? null) === null) {
						answers.state = linked
					}
					return { error: answers.error ?? null }
				}),
			),
		),
		UnlinkChatApp.toLayer(
			Effect.succeed(({ where }) =>
				Effect.sync(() => {
					removed.push(where)
					answers.state = none
					return { error: null }
				}),
			),
		),
	)
	return { layer, sent, removed }
}

describe("a member's chat app linked to a bot", () => {
	it("says what linking does and that a group is out, or who is heard, never a secret", () => {
		assert.include(linkWords(none, "Max"), "never a group conversation")
		assert.include(linkWords(none, "Max"), "one app can't serve two links")
		assert.include(linkWords(none, "Launch", "project"), "starts a coding session in Launch")
		// a session costs money, and who pays is said before anything is linked
		assert.include(
			linkWords(none, "Launch", "project"),
			"a session costs money: this workspace pays for it",
		)
		assert.notInclude(linkWords(none, "Max"), "costs money")
		assert.include(linkWords(none, "Max"), "your own sign-ins")
		assert.include(linkWords(linked, "Max"), "U0BEN")
		assert.include(linkWords(linked, "Max"), "never shown again")
		assert.include(linkWords(linked, "Max"), "Last message from the app: ")
		assert.notInclude(linkWords(none, "Max"), "Last message")
		assert.include(
			linkWords({ ...linked, rests: "paused" }, "Max"),
			"Max is paused, so what you write there isn't read",
		)
		assert.include(linkWords({ ...linked, rests: "limit" }, "Max"), "Max is at its monthly limit")
		assert.notInclude(linkWords(linked, "Max"), "isn't read")
	})

	it("says a paused bot may still answer until the agent service was told, and the same way round once it goes on", () => {
		const pausing = linkWords({ ...linked, rests: "paused", untold: true }, "Max")
		assert.include(pausing, "Max may still answer there for a moment")
		assert.notInclude(pausing, "isn't read")
		assert.include(
			linkWords({ ...linked, rests: "limit", untold: true }, "Max"),
			"Max is at its monthly limit. The agent service is being told",
		)
		assert.include(linkWords({ ...linked, untold: true }, "Max"), "may not be read")
	})

	it("says no chat app is set up, and where to set one up, when the agent service lists none", async () => {
		const { layer } = server({ state: none, apps: [] })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.click(button("Link my chat"))
			yield* page
				.expect(Locator.text("The agent service lists no chat app yet", { exact: false }))
				.toExist()
			yield* page
				.expect(Locator.text("someone on your team adds one there", { exact: false }))
				.toExist()
			// a form that cannot be sent is not offered to fill
			yield* page.expect(HtmlLocator.label("Bot token")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(layer, world().layer)),
			Effect.runPromise,
		)
	})

	it("waits for the catalog before asking for credentials", async () => {
		const { layer } = server({ state: none })
		const reading = ChatAppsOf.toLayer(Effect.succeed(() => Effect.never))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.click(button("Link my chat"))
			yield* page.expect(HtmlLocator.label("Bot token")).toBeAbsent()
			yield* page.expect(Locator.text("Reading…")).toExist()
			yield* page.click(button("Close"))
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(Layer.merge(layer, reading), world().layer)),
			Effect.runPromise,
		)
	})

	it("holds the submitted fields until a refusal lets the person correct them", async () => {
		const { layer } = server({ state: none })
		const gate = Deferred.makeUnsafe<void>()
		const delayed = LinkChatApp.toLayer(
			Effect.succeed(() => Deferred.await(gate).pipe(Effect.as({ error: "Try again." }))),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(button("Take my link away")).toBeAbsent()
			yield* page.click(button("Link my chat"))
			yield* page.change(HtmlLocator.label("Chat app"), "chatapp")
			yield* page.type(HtmlLocator.label("App ID"), "A0APP")
			yield* page.type(HtmlLocator.label("Workspace ID"), "T0TEAM")
			yield* page.type(HtmlLocator.label("Your user ID"), "U0BEN")
			yield* page.type(HtmlLocator.label("Bot token"), TOKEN)
			yield* page.type(HtmlLocator.label("Signing secret"), SIGNING)
			yield* page.submit(HtmlLocator.label("Bot token"))
			yield* TestHost.settle
			for (const field of [
				"Chat app",
				"App ID",
				"Workspace ID",
				"Your user ID",
				"Bot token",
				"Signing secret",
			]) {
				yield* page.expect(HtmlLocator.label(field)).toHaveAttribute("disabled", "")
			}
			yield* Deferred.succeed(gate, undefined)
			yield* TestHost.settle
			yield* page.expect(Locator.text("Try again.")).toExist()
			yield* page.expect(HtmlLocator.label("Your user ID")).toHaveValue("U0BEN")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(Layer.merge(layer, delayed), world().layer)),
			Effect.runPromise,
		)
	})

	it("is linked with the bot's id and the member's own user ID, and keeps neither secret on the page", async () => {
		const { layer, sent } = server({ state: none })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(button("Take my link away")).toBeAbsent()
			yield* page.click(button("Link my chat"))
			yield* page.change(HtmlLocator.label("Chat app"), "chatapp")
			yield* page.type(HtmlLocator.label("App ID"), "A0APP")
			yield* page.type(HtmlLocator.label("Workspace ID"), "T0TEAM")
			yield* page.type(HtmlLocator.label("Your user ID"), "U0BEN")
			yield* page.type(HtmlLocator.label("Bot token"), TOKEN)
			yield* page.type(HtmlLocator.label("Signing secret"), SIGNING)
			yield* page.submit(HtmlLocator.label("Bot token"))
			yield* TestHost.settle
			assert.deepStrictEqual(sent, [
				{
					where: `/api/bots/${BOT}`,
					app: "chatapp",
					application: "A0APP",
					team: "T0TEAM",
					sender: "U0BEN",
					token: TOKEN,
					signing: SIGNING,
				},
			])
			yield* page.expect(Locator.text(TOKEN)).toBeAbsent()
			yield* page.expect(Locator.text(SIGNING)).toBeAbsent()
			yield* page.expect(button("Take my link away")).toExist()
			yield* page.expect(HtmlLocator.label("Bot token")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(layer, world().layer)),
			Effect.runPromise,
		)
	})

	it("refuses a secret too short or an ID with a space without sending, and says why a send failed", async () => {
		const { layer, sent } = server({
			state: none,
			error: "The agent service wouldn't link it.",
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.click(button("Link my chat"))
			yield* page.change(HtmlLocator.label("Chat app"), "chatapp")
			yield* page.type(HtmlLocator.label("App ID"), "A0APP")
			yield* page.type(HtmlLocator.label("Workspace ID"), "T0TEAM")
			yield* page.type(HtmlLocator.label("Your user ID"), "U0BEN")
			yield* page.type(HtmlLocator.label("Bot token"), "short")
			yield* page.type(HtmlLocator.label("Signing secret"), SIGNING)
			yield* page.submit(HtmlLocator.label("Bot token"))
			yield* TestHost.settle
			assert.deepStrictEqual(sent, [])
			yield* page.expect(Locator.text(WRONG_TOKEN)).toExist()
			yield* page.type(HtmlLocator.label("Bot token"), TOKEN)
			// as long as a token may be, and too short for a signing secret: said here, not by the service
			yield* page.type(HtmlLocator.label("Signing secret"), "fifteen-letters")
			yield* page.submit(HtmlLocator.label("Bot token"))
			yield* TestHost.settle
			assert.deepStrictEqual(sent, [])
			yield* page.expect(Locator.text(WRONG_SIGNING)).toExist()
			yield* page.type(HtmlLocator.label("Signing secret"), SIGNING)
			yield* page.type(HtmlLocator.label("App ID"), "A 0")
			yield* page.submit(HtmlLocator.label("Bot token"))
			yield* TestHost.settle
			assert.deepStrictEqual(sent, [])
			yield* page.expect(Locator.text(WRONG_ID)).toExist()
			yield* page.type(HtmlLocator.label("App ID"), "A0APP")
			yield* page.submit(HtmlLocator.label("Bot token"))
			yield* TestHost.settle
			assert.strictEqual(sent.length, 1)
			// refused: the form stays as it was, with why
			yield* page.expect(Locator.text("The agent service wouldn't link it.")).toExist()
			yield* page.expect(HtmlLocator.label("Bot token")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(layer, world().layer)),
			Effect.runPromise,
		)
	})

	it("says what is left to do in the app until a message has come in", async () => {
		const step = "Enter this address as the Request URL: https://host.test/in"
		const { layer } = server({ state: { ...linked, conversations: [], steps: [step] } })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("No message has come in yet", { exact: false })).toExist()
			yield* page.expect(Locator.text(step)).toExist()
			yield* page.expect(button("Take my link away")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(layer, world().layer)),
			Effect.runPromise,
		)
	})

	it("is taken away by the bot's id, and then offered again", async () => {
		const { layer, removed } = server({ state: linked })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(button("Link my chat")).toBeAbsent()
			yield* page.click(button("Take my link away"))
			// asked first: the token can't be had back
			assert.deepStrictEqual(removed, [])
			yield* page.click(button("Take it away"))
			yield* TestHost.settle
			assert.deepStrictEqual(removed, [`/api/bots/${BOT}`])
			yield* page.expect(button("Link my chat")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(layer, world().layer)),
			Effect.runPromise,
		)
	})

	it("has a member take their own link away, and says who can link one instead of offering it", async () => {
		const { layer, removed } = server({ state: linked })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.click(button("Take my link away"))
			// asked first: the token can't be had back
			assert.deepStrictEqual(removed, [])
			yield* page.click(button("Take it away"))
			yield* TestHost.settle
			assert.deepStrictEqual(removed, [`/api/bots/${BOT}`])
			yield* page.expect(Locator.text("Only an admin can do that. Ask Ada.")).toExist()
			yield* page.expect(button("Link my chat")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(layer, world(beaIsMember).layer)),
			Effect.runPromise,
		)
	})
})

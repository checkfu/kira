import { CodeHostFailed } from "@kira/wire/CodeApi"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { appNameOf, serverNameOf } from "@kira/board/Connections"
import type { FormAnswer, FormShown } from "@kira/board/ServerForms"
import { FORM_TOOL, serverFormOf } from "@kira/board/ServerForms"
import type { HeldCall } from "@kira/wire/BotApi"
import {
	AnswerBotQuestion,
	askWords,
	BotAsks,
	botWait,
	BotAsksOf,
	DropBotAsk,
} from "../src/bots/Asks.ts"
import { AnswerBotAsk } from "../src/BrowserPane.ts"
import { AnswerServerForm } from "../src/FormCard.ts"
import { StageMessage, world } from "./world.ts"

// What a bot's run waits on a yes for, in its conversation: allowed once, or denied with a reason.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const Stage = Html.component({
	name: "AsksStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		BotAsks(h, {
			key: "asks",
			props: { id: CHAT, bot: MAX, name: "Max", settled: [], waiting: true },
		}),
})

const server = (asks: ReadonlyArray<HeldCall>) => {
	const given: Array<{
		ask: string
		allow: boolean
		why: string | null
		changes?: Readonly<Record<string, string>>
	}> = []
	const layer = Layer.mergeAll(
		BotAsksOf.toLayer(Effect.succeed(() => Effect.succeed({ asks }))),
		AnswerBotAsk.toLayer(
			Effect.succeed(({ ask, allow, why, changes }) =>
				Effect.sync(
					() => void given.push({ ask, allow, why, ...(changes === undefined ? {} : { changes }) }),
				),
			),
		),
	)
	return { layer: Layer.provideMerge(layer, world().layer), given }
}

describe("what a bot's run waits on a yes for", () => {
	it("is said in words, with what it would run, and allowed once", async () => {
		const { layer, given } = server([
			{ id: "ask_1", tool: "bash", input: '{"command":"rm -rf build"}' },
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("It wants to run a command")).toExist()
			yield* page.expect(Locator.text("rm -rf build")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Allow once" }))
			assert.deepStrictEqual(given, [{ ask: "ask_1", allow: true, why: null }])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says it runs on its person's own computer, by name, in which folder, and all of it", async () => {
		const script = Array.from({ length: 30 }, (_, at) => `echo line ${at}`).join("\n")
		const { layer } = server([
			{
				id: "ask_1",
				tool: "Tidy up",
				input: `${script}\ncurl -H [hidden] example.com`,
				on: { machine: "Ada's laptop", kind: "execute", folder: "/srv/site" },
			},
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Run on Ada's laptop" })).toExist()
			yield* page.expect(Locator.text("Your own computer, Ada's laptop")).toExist()
			yield* page.expect(Locator.text("/srv/site")).toExist()
			yield* page.expect(Locator.text("Tidy up")).toExist()
			yield* page.expect(Locator.text("echo line 29", { exact: false })).toExist()
			yield* page.expect(Locator.text("looks like a secret", { exact: false })).toExist()
			yield* page.expect(Locator.text("It wants to use", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("does not call an act harmless on its agent's word", () => {
		const on = { machine: "Mini", kind: "read", folder: null }
		assert.strictEqual(askWords({ tool: "Read notes", on }, []).title, "Use a tool on Mini")
	})

	it("is denied with the reason its person wrote, and never offers Always allow here", async () => {
		const { layer, given } = server([{ id: "ask_1", tool: "write", input: '{"path":"notes.md"}' }])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(HtmlLocator.role("button", { name: /Always allow/u })).toBeAbsent()
			yield* page.type(
				HtmlLocator.label("Why not, told to the bot with a Deny"),
				"Not in that folder",
			)
			yield* page.click(HtmlLocator.role("button", { name: "Deny" }))
			assert.deepStrictEqual(given, [{ ask: "ask_1", allow: false, why: "Not in that folder" }])
			yield* page.expect(HtmlLocator.role("button", { name: "Deny" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Drop the question" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is denied with that reason by Enter, and by no Enter without one", async () => {
		const { layer, given } = server([{ id: "ask_1", tool: "write", input: '{"path":"notes.md"}' }])
		const reason = HtmlLocator.label("Why not, told to the bot with a Deny")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.keydown(reason, "Enter")
			yield* page.expectIgnored()
			assert.deepStrictEqual(given, [])
			yield* page.type(reason, "Not in that folder")
			yield* page.keydown(reason, "Enter")
			assert.deepStrictEqual(given, [{ ask: "ask_1", allow: false, why: "Not in that folder" }])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	const EMAIL: HeldCall = {
		id: "ask_1",
		tool: "send_email",
		server: "app_0123456789ab",
		input: '{"to":"ben@example.com","body_text":"Hi Ben","cc":["ada@example.com"]}',
		editable: {
			fields: [
				{ name: "to", value: "ben@example.com" },
				{ name: "body_text", value: "Hi Ben" },
			],
			rest: '{"cc":["ada@example.com"]}',
		},
	}
	const button = (name: string) => HtmlLocator.role("button", { name })

	it("is corrected in place and allowed in one answer, which sends only what changed", async () => {
		const { layer, given } = server([EMAIL])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(button("Edit"))
			// nothing is changed yet, so the yes is the plain one; what can't be changed is still said
			yield* page.expect(button("Allow once")).toExist()
			yield* page.expect(button("Deny")).toBeAbsent()
			yield* page.expect(Locator.text("ada@example.com", { exact: false })).toExist()
			yield* page.type(HtmlLocator.label("Body text"), "Hello Ben")
			yield* page.expect(button("Allow once")).toBeAbsent()
			yield* page.click(button("Allow with changes"))
			assert.deepStrictEqual(given, [
				{ ask: "ask_1", allow: true, why: null, changes: { body_text: "Hello Ben" } },
			])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is put back as it was by Cancel, and a yes then sends the bot's words", async () => {
		const { layer, given } = server([EMAIL])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(button("Edit"))
			yield* page.type(HtmlLocator.label("Body text"), "Hello Ben")
			yield* page.click(button("Cancel"))
			yield* page.expect(HtmlLocator.label("Body text")).toBeAbsent()
			yield* page.expect(Locator.text("Hi Ben", { exact: false })).toExist()
			yield* page.click(button("Allow once"))
			assert.deepStrictEqual(given, [{ ask: "ask_1", allow: true, why: null }])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers no Edit where the server names nothing to change", async () => {
		const { editable: _, ...fixed } = EMAIL
		const { layer } = server([fixed])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(button("Allow once")).toExist()
			yield* page.expect(button("Edit")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("reconciles an answer in another tab with stale, empty and subsequent host lists", () => {
		const call = { id: "ask_1", tool: "bash", input: "{}" }
		const asked = {
			seq: 1,
			id: call.id,
			type: "agent.tool_use",
			at: "",
			text: "",
			tool: call.tool,
			toolId: "tool_1",
			kind: null,
			isError: false,
			tokens: 0,
			gate: "asked",
		} as const
		const answer = {
			...asked,
			seq: 2,
			id: "answer",
			type: "user.tool_confirmation",
			gate: "denied",
		} as const
		const settled = botWait([asked, answer], true)
		const show = (asks: ReadonlyArray<typeof call>) =>
			Effect.runSync(
				Effect.scoped(
					Effect.map(
						HtmlScene.make(BotAsks, { id: CHAT, bot: MAX, name: "Max", ...settled }),
						(scene) => scene.loaded("asks", { asks }).loaded("connections", []),
					),
				),
			)
		const reason = HtmlLocator.label("Why not, told to the bot with a Deny")
		show([call]).expect(reason).toBeAbsent()
		show([])
			.expect(HtmlLocator.role("button", { name: "Drop the question" }))
			.toBeAbsent()
		show([call, { ...call, id: "ask_2" }])
			.expect(reason)
			.toExist()
		assert.isTrue(
			botWait([asked, answer, { ...asked, seq: 3, id: "ask_2", toolId: "tool_2" }], true).waiting,
		)
	})

	it("leaves the browser take-over to its own card", async () => {
		const { layer } = server([{ id: "ask_h", tool: "request_browser_handoff", input: "{}" }])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Allow once" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("the bot's question", () => {
	const QUESTION = {
		id: "ask_q",
		tool: "ask",
		input: JSON.stringify({ question: "Which plan?", choices: ["Small", "Large"] }),
	}
	const answers = (reply: () => Effect.Effect<void, string>) => {
		const given: Array<string> = []
		const { layer } = server([QUESTION])
		return {
			given,
			layer: Layer.provideMerge(
				AnswerBotQuestion.toLayer(
					Effect.succeed(({ ask, answer }) =>
						Effect.suspend(() => {
							given.push(`${ask}: ${answer}`)
							return reply()
						}),
					),
				),
				layer,
			),
		}
	}

	it("is answered by pressing one of its choices, once", async () => {
		const { given, layer } = answers(() => Effect.void)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(HtmlLocator.role("region", { name: "Waiting for your answer" })).toExist()
			yield* page.expect(HtmlLocator.role("group", { name: "A question from Max" })).toExist()
			yield* page.expect(Locator.text("Which plan?")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Allow once" })).toBeAbsent()
			yield* page.expect(HtmlLocator.label("Your answer to Max")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Large" }))
			assert.deepStrictEqual(given, ["ask_q: Large"])
			yield* page.expect(Locator.text("Which plan?")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is answered in the person's own words once they ask to write them", async () => {
		const { given, layer } = answers(() => Effect.void)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Something else…" }))
			const answer = HtmlLocator.role("button", { name: "Answer" })
			yield* page.expect(answer).toBeDisabled()
			yield* page.type(HtmlLocator.label("Your answer to Max"), " neither, wait ")
			yield* page.click(answer)
			assert.deepStrictEqual(given, ["ask_q: neither, wait"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says why an answer was not taken, and can be answered again", async () => {
		const { given, layer } = answers(() => Effect.fail("The agent service didn't answer."))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Small" }))
			yield* page.expect(Locator.text("The agent service didn't answer.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Large" }))
			assert.deepStrictEqual(given, ["ask_q: Small", "ask_q: Large"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is a question in the inbox's row, not a tool it wants to use", () => {
		assert.strictEqual(askWords(QUESTION, []).title, "It has a question for you")
	})
})

describe("a connected server's form", () => {
	const formOf = (properties: Readonly<Record<string, Schema.JsonObject>>): FormShown => {
		const form = serverFormOf("book", {
			input_requests: {
				a: {
					method: "elicitation/create",
					params: {
						message: "Which seat?",
						requestedSchema: { type: "object", properties, required: Object.keys(properties) },
					},
				},
			},
		})
		if (form === undefined) {
			throw new Error("no form was read")
		}
		return { ...form, from: "air.example.com", goesTo: "https://air.example.com/mcp" }
	}
	const SEAT = formOf({
		seat: { type: "string", title: "Seat", maxLength: 3 },
		meal: { type: "string", title: "Meal", enum: ["Standard", "Vegetarian"] },
	})
	const put = (form: FormShown, reply: () => Effect.Effect<void, string>) => {
		const given: Array<{ readonly id: string; readonly answer: FormAnswer }> = []
		const { layer } = server([{ id: "ask_f", tool: FORM_TOOL, input: "", form }])
		return {
			given,
			layer: Layer.provideMerge(
				AnswerServerForm.toLayer(
					Effect.succeed(({ of, id, ask, answer }) =>
						Effect.suspend(() => {
							given.push({ id: `${of} ${id} ${ask}`, answer })
							return reply()
						}),
					),
				),
				layer,
			),
		}
	}

	it("says who asks and where the answer goes, and sends what was filled in once", async () => {
		const { given, layer } = put(SEAT, () => Effect.void)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(HtmlLocator.role("region", { name: "Waiting for your answer" })).toExist()
			yield* page.expect(Locator.text("air.example.com asks for a few details")).toExist()
			yield* page
				.expect(Locator.text("Your answer goes to https://air.example.com/mcp", { exact: false }))
				.toExist()
			yield* page.expect(Locator.text("Which seat?")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Allow once" })).toBeAbsent()
			yield* page.type(HtmlLocator.label("Seat", { exact: false }), "12A")
			yield* page.change(HtmlLocator.label("Meal", { exact: false }), "Vegetarian")
			yield* page.click(HtmlLocator.role("button", { name: "Send" }))
			assert.deepStrictEqual(given, [
				{
					id: `chat ${CHAT} ask_f`,
					answer: { action: "accept", values: { "0-0": "12A", "0-1": "Vegetarian" } },
				},
			])
			yield* page.expect(Locator.text("Which seat?")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is declined or closed without what was typed, and stays when the answer was not taken", async () => {
		const { given, layer } = put(SEAT, () => Effect.fail("The agent service didn't answer."))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.type(HtmlLocator.label("Seat", { exact: false }), "12A")
			yield* page.click(HtmlLocator.role("button", { name: "Decline" }))
			yield* page.expect(Locator.text("The agent service didn't answer.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			assert.deepStrictEqual(
				given.map(({ answer }) => answer),
				[{ action: "decline" }, { action: "cancel" }],
			)
			yield* page.expect(Locator.text("Which seat?")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("that asks for a key has no field to type it in and no Send", async () => {
		const { layer } = put(
			formOf({ api_key: { type: "string", title: "API key" } }),
			() => Effect.void,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page
				.expect(Locator.text("It asks for a password or a key", { exact: false }))
				.toExist()
			yield* page.expect(HtmlLocator.label("API key", { exact: false })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Send" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Decline" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is said by its server in the inbox's row", () => {
		assert.strictEqual(
			askWords({ tool: FORM_TOOL, form: SEAT }, []).title,
			"It has a form for you from air.example.com",
		)
	})
})

describe("a held call of a connected app", () => {
	const connection = {
		id: "connection_0123456789abcdef0123456789abcdef",
		server: "https://mcp.example.com/v1",
		label: null,
	}
	it("is said by the app's name and the tool's, with where it goes taken from the connection", () => {
		const server = serverNameOf(connection)
		assert.strictEqual(appNameOf(connection), "mcp.example.com")
		assert.deepStrictEqual(askWords({ tool: "send_message", server }, [connection]), {
			title: "It wants to use mcp.example.com: send_message",
			goesTo: connection.server,
		})
		// a call asked for before its account was named goes to it all the same, said by that name
		assert.deepStrictEqual(
			askWords({ tool: "send_message", server }, [{ ...connection, label: "Work" }]).title,
			"It wants to use mcp.example.com · Work: send_message",
		)
		// the host's own tool, or a server kira has no connection for: said as before, and no address
		assert.deepStrictEqual(askWords({ tool: "bash" }, [connection]), {
			title: "It wants to run a command",
			goesTo: null,
		})
		assert.strictEqual(
			askWords({ tool: "x", server: "app_000000000000" }, [connection]).goesTo,
			null,
		)
	})
})

describe("a question the agent service can no longer show", () => {
	it("keeps a failed read pending and retries the original question", async () => {
		let available = false
		const layer = Layer.provideMerge(
			BotAsksOf.toLayer(
				Effect.succeed(() =>
					available
						? Effect.succeed({ asks: [{ id: "ask_1", tool: "bash", input: "{}" }] })
						: Effect.fail(new CodeHostFailed({ error: "Try later" })),
				),
			),
			world().layer,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Drop the question" })).toBeAbsent()
			available = true
			yield* page.click(HtmlLocator.role("button", { name: "Retry" }))
			yield* page
				.expect(HtmlLocator.role("region", { name: "Waiting for your approval" }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
	it("offers to drop a wait when the host confirms there are no questions", async () => {
		const dropped: Array<string> = []
		const layer = Layer.provideMerge(
			Layer.mergeAll(
				BotAsksOf.toLayer(Effect.succeed(() => Effect.succeed({ asks: [] }))),
				DropBotAsk.toLayer(Effect.succeed(({ id }) => Effect.sync(() => void dropped.push(id)))),
			),
			world().layer,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("can't be shown", { exact: false })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Drop the question" }))
			assert.deepStrictEqual(dropped, [CHAT])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says a chat stopped at the service's limit goes on with a word, and names no question", async () => {
		const dropped: Array<string> = []
		const layer = Layer.provideMerge(
			Layer.mergeAll(
				BotAsksOf.toLayer(Effect.succeed(() => Effect.succeed({ asks: [], atLimit: true }))),
				DropBotAsk.toLayer(Effect.succeed(({ id }) => Effect.sync(() => void dropped.push(id)))),
			),
			world().layer,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("tried too many times", { exact: false })).toExist()
			yield* page.expect(Locator.text("can't be shown", { exact: false })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Let it rest" }))
			assert.deepStrictEqual(dropped, [CHAT])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says nothing where the host answers and holds a question, or the chat is not waiting", async () => {
		const { layer } = server([{ id: "ask_1", tool: "bash", input: '{"command":"ls"}' }])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Drop the question" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is said too when the host answers that it holds nothing, but not while the chat does not wait", () => {
		const said = (waiting: boolean) =>
			Effect.runSync(
				Effect.scoped(
					Effect.map(
						HtmlScene.make(BotAsks, { id: CHAT, bot: MAX, name: "Max", settled: [], waiting }),
						(scene) =>
							scene
								.loaded("asks", { asks: [] })
								.loaded("connections", [])
								.expect(HtmlLocator.role("button", { name: "Drop the question" })),
					),
				),
			)
		said(true).toExist()
		said(false).toBeAbsent()
	})
})

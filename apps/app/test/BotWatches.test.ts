import type { BotWatch } from "@kira/board/BotWatches"
import type { Connection } from "@kira/board/Connections"
import { Refused } from "@kira/board/Refused"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { botSettingsHref } from "../src/routes.ts"
import {
	AddBotWatch,
	CheckWatchedPage,
	MakeWatchAddress,
	PauseBotWatch,
	RemoveBotWatch,
	SetWatchRunsIn,
} from "../src/Kira.ts"
import { Watches } from "../src/bots/Watches.ts"
import { SCENE_ME } from "./scene.ts"

// What a bot does when someone says something, on its page: set with a phrase and what to do.

const DOOR = "https://door.example"
const MAX = `agent_${"d".repeat(32)}`
const WATCH = `watch_${"1".repeat(32)}`

const watch: BotWatch = {
	id: WATCH,
	bot: MAX,
	person: "bea@example.com",
	prompt: "Look into it.",
	phrase: "outage",
	paused: false,
	runsIn: "chat",
	kind: "phrase",
	event: null,
	filters: [],
	hook: false,
	page: null,
	lastChat: null,
	runs: 0,
	createdAt: 1,
}

/** What an ask comes back with is left aside: a scene matches it by its arguments. */
const asked = Command.match({ onSuccess: () => "done", onFailure: () => "failed" })
const addressed = Command.match({ onSuccess: () => "made", onFailure: () => "failed" })

const set = HtmlLocator.role("button", { name: "Set watch" })
// the one form, for each kind, opens in place at one Add button and closes once a watch is set
const add = HtmlLocator.role("button", { name: "Add a watch" })

describe("a bot's watches on its page", () => {
	// SEEN: "Nothing yet" stood for seconds beside a bot that had some, while they were being read
	it("says it has none only once that has been read", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("door", { url: DOOR })
						.expectMount(DialogFrame({}))
						.expect(Locator.text("Reading…"))
						.toExist()
						.expect(Locator.text("Nothing yet.", { exact: false }))
						.toBeAbsent()
						.loaded("watches", [])
						.expect(Locator.text("Nothing yet.", { exact: false }))
						.toExist()
						.expect(Locator.text("Reading…"))
						.toBeAbsent()
				}),
			),
		)
	})

	// SEEN: "with 1 task and 2 watches", and the word said nowhere what a watch is
	it("says what a watch is, before and after there are any", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
					const said = Locator.text(
						"A watch starts Max when someone writes words you choose in a channel Max can read, when something you pick happens in kira, when a webhook is delivered to its address, when a web page changes, or when a connected app answers something new. What it answers waits under Bots, unread.",
					)
					s.loaded("me", SCENE_ME)
						.loaded("door", { url: DOOR })
						.expectMount(DialogFrame({}))
						.expect(said)
						.toExist()
						.loaded("watches", [])
						.expect(said)
						.toExist()
				}),
			),
		)
	})

	it("sets one once it has a phrase and what to do, and says why when it can't", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("door", { url: DOOR })
						.loaded("watches", [])
						.expectMount(DialogFrame({}))
						.click(add)
						.resolve(HtmlCommand.Focus, { found: true })
						.expect(set)
						.toBeDisabled()
						.type(HtmlLocator.label("When a message says"), "outage")
						.click(HtmlLocator.role("button", { name: "Discard" }))
						.expect(HtmlLocator.label("When a message says"))
						.toHaveValue("")
						.click(HtmlLocator.role("button", { name: "Undo" }))
						.expect(HtmlLocator.label("When a message says"))
						.toHaveValue("outage")
						.type(HtmlLocator.label("What to do"), "Look into it.")
						.click(set)
						.expectExact(
							AddBotWatch.make({
								bot: MAX,
								prompt: "Look into it.",
								phrase: "outage",
								runsIn: "conversation",
							}).pipe(asked),
						)
						.expect(HtmlLocator.role("textbox", { name: "What to do" }))
						.toBeAbsent()
						.fail(AddBotWatch, new Refused({ tag: "BadInput", message: "A bot keeps at most 10." }))
						.expect(HtmlLocator.role("textbox", { name: "What to do" }))
						.toHaveValue("Look into it.")
						.expect(Locator.text("A bot keeps at most 10."))
						.toExist()
				}),
			),
		)
	})

	it("lists each with its phrase, and pauses it when asked", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("door", { url: DOOR })
						.loaded("watches", [watch])
						.expectMount(DialogFrame({}))
						.expect(Locator.text('When a message says "outage"'))
						.toExist()
						.click(HtmlLocator.role("button", { name: "Pause" }))
						.expectExact(PauseBotWatch.make({ id: WATCH, paused: true }).pipe(asked))
						.fail(PauseBotWatch, new Refused({ tag: "Unavailable", message: "Not now." }))
						.expect(Locator.text("Not now."))
						.toExist()
				}),
			),
		)
	})

	it("moves a watch set before into the conversation, and back, one press each", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("door", { url: DOOR })
						.loaded("watches", [watch])
						.expectMount(DialogFrame({}))
						.expect(Locator.text("in chats of its own", { exact: false }))
						.toExist()
						.click(HtmlLocator.role("button", { name: "Run in your conversation: outage" }))
						.expectExact(SetWatchRunsIn.make({ id: WATCH, runsIn: "conversation" }).pipe(asked))
						.fail(SetWatchRunsIn, new Refused({ tag: "Unavailable", message: "Not now." }))
						.expect(Locator.text("Not now."))
						.toExist()
				}),
			),
		)
	})

	it("sets one on something that happens in kira, picked by name, with the lines that narrow it", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("door", { url: DOOR })
						.loaded("watches", [])
						.expectMount(DialogFrame({}))
						.click(add)
						.resolve(HtmlCommand.Focus, { found: true })
						.change(HtmlLocator.label("Starts when"), "event")
						.expect(HtmlLocator.label("When a message says"))
						.toBeAbsent()
						.expect(HtmlLocator.label("What happens"))
						.toExist()
						.change(HtmlLocator.label("What happens"), "issue.status")
						.type(HtmlLocator.label("Only when (optional)"), "priority = urgent\n\nstatus = done")
						.type(HtmlLocator.label("What to do"), "Look into it.")
						.click(set)
						.expectExact(
							AddBotWatch.make({
								bot: MAX,
								prompt: "Look into it.",
								runsIn: "conversation",
								kind: "event",
								event: "issue.status",
								filters: ["priority = urgent", "status = done"],
							}).pipe(asked),
						)
						.fail(AddBotWatch, new Refused({ tag: "BadInput", message: "Not now." }))
				}),
			),
		)
	})

	it("sets one on a webhook, and makes its address on the watch: shown once, where the door is", () => {
		const hook = { ...watch, kind: "hook", phrase: "a webhook is delivered", hook: false } as const
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("door", { url: DOOR })
						.loaded("watches", [])
						.expectMount(DialogFrame({}))
						.click(add)
						.resolve(HtmlCommand.Focus, { found: true })
						.change(HtmlLocator.label("Starts when"), "webhook")
						.type(HtmlLocator.label("What to do"), "Read it.")
						.click(set)
						.expectExact(
							AddBotWatch.make({
								bot: MAX,
								prompt: "Read it.",
								runsIn: "conversation",
								kind: "hook",
							}).pipe(asked),
						)
						.resolve(AddBotWatch, hook)
						.loaded("watches", [hook])
						.expect(Locator.text("When a webhook is delivered", { exact: false }))
						.toExist()
						.click(HtmlLocator.role("button", { name: "Make its address" }))
						.expectExact(MakeWatchAddress.make({ id: WATCH, door: DOOR }).pipe(addressed))
						.expect(HtmlLocator.role("button", { name: "Make its address" }))
						.toBeDisabled()
						.resolve(MakeWatchAddress, `${DOOR}/api/hooks/automation/${WATCH}/${"a".repeat(64)}`)
						.expect(HtmlLocator.role("button", { name: "Make its address" }))
						.toBeDisabled(false)
						.expect(HtmlLocator.role("textbox", { name: "Its webhook address" }))
						.toHaveValue(`${DOOR}/api/hooks/automation/${WATCH}/${"a".repeat(64)}`)
						.expect(Locator.text("Copy it now", { exact: false }))
						.toExist()
				}),
			),
		)
	})

	it("sets one on a page with what to do, what to look at and how often, and checks it when asked", () => {
		const page = {
			url: "https://example.com/pricing",
			call: null,
			pick: "per month",
			every: 360,
			checkedAt: null,
			changedAt: null,
			fault: null,
			blank: false,
		}
		const paged: BotWatch = {
			...watch,
			kind: "page",
			phrase: "https://example.com/pricing changes",
			page,
		}
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("door", { url: DOOR })
						.loaded("watches", [])
						.expectMount(DialogFrame({}))
						.click(add)
						.resolve(HtmlCommand.Focus, { found: true })
						.change(HtmlLocator.label("Starts when"), "page")
						.type(HtmlLocator.label("What to do"), "Tell me the new price.")
						// nothing to read yet: its address comes first
						.expect(set)
						.toBeDisabled()
						.type(HtmlLocator.label("Page address"), "https://example.com/pricing")
						.type(HtmlLocator.label("Only lines that say (optional)"), "per month")
						.change(HtmlLocator.label("Read it"), "360")
						.click(set)
						.expectExact(
							AddBotWatch.make({
								bot: MAX,
								prompt: "Tell me the new price.",
								runsIn: "conversation",
								kind: "page",
								page: { url: "https://example.com/pricing", every: 360, pick: "per month" },
							}).pipe(asked),
						)
						.resolve(AddBotWatch, paged)
						.loaded("watches", [paged])
						.expect(
							Locator.text(
								'When https://example.com/pricing changes · lines that say "per month", every 6 hours, not checked yet',
								{ exact: false },
							),
						)
						.toExist()
						.click(HtmlLocator.role("button", { name: `Check now: ${paged.phrase}` }))
						.expectExact(CheckWatchedPage.make({ id: WATCH }).pipe(asked))
						.fail(CheckWatchedPage, new Refused({ tag: "Unavailable", message: "Not now." }))
						.expect(Locator.text("Not now."))
						.toExist()
						// read, with nothing on it to watch: said, or a mistyped filter waits for ever
						.loaded("watches", [{ ...paged, page: { ...page, checkedAt: 1, blank: true } }])
						.expect(Locator.text("and no line says that", { exact: false }))
						.toExist()
						.loaded("watches", [
							{ ...paged, page: { ...page, pick: null, checkedAt: 1, blank: true } },
						])
						.expect(Locator.text("and no words were on it", { exact: false }))
						.toExist()
				}),
			),
		)
	})

	it("sets one on a connected app: one of its tools that reads, and what that tool takes", () => {
		const tool = { description: "Lists rows.", readOnly: true, policy: "ask" } as const
		const sheets: Connection = {
			id: "sheets",
			owner: "workspace",
			server: "https://sheets.example.com/mcp",
			label: null,
			kind: "mcp",
			catalogId: null,
			signedInBy: null,
			bringsOutside: true,
			ownAccount: null,
			state: "working",
			why: null,
			found: [],
			foundDigest: null,
			tools: [
				{
					...tool,
					name: "list_rows",
					inputSchema: {
						type: "object",
						properties: { sheet: { type: "string" }, most: { type: "integer" } },
						required: ["sheet"],
					},
				},
				{ ...tool, name: "add_row", readOnly: false },
				{ ...tool, name: "read_all", policy: "each" },
			],
			attached: [MAX],
			createdBy: "bea@example.com",
			createdAt: 1,
			updatedAt: 1,
		}
		const phrase = "the answer of list_rows on sheets.example.com changes"
		const asks: BotWatch = {
			...watch,
			kind: "app",
			phrase,
			page: {
				url: "",
				call: { connection: "sheets", tool: "list_rows", input: { sheet: "Sign-ups", most: 5 } },
				pick: null,
				every: 60,
				checkedAt: null,
				changedAt: null,
				fault: null,
				blank: false,
			},
		}
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("door", { url: DOOR })
						.loaded("watches", [])
						.expectMount(DialogFrame({}))
						.click(add)
						.resolve(HtmlCommand.Focus, { found: true })
						.change(HtmlLocator.label("Starts when"), "app")
						// one the bot was not given is not offered
						.loaded("connections", [{ ...sheets, attached: [] }])
						.expect(Locator.text("Max has no app with such a tool yet", { exact: false }))
						.toExist()
						.expect(HtmlLocator.role("link", { name: "its settings" }))
						.toHaveAttribute("href", botSettingsHref(MAX, "may-use"))
						.loaded("connections", [sheets])
						.type(HtmlLocator.label("What to do"), "Tell me who signed up.")
						.change(HtmlLocator.label("App"), "sheets")
						// it can change things, or asks for a yes each time: neither is asked on its own
						.expect(Locator.text("add_row"))
						.toBeAbsent()
						.expect(Locator.text("read_all"))
						.toBeAbsent()
						.change(HtmlLocator.label("What to ask it"), "list_rows")
						.expect(set)
						.toBeDisabled()
						.type(HtmlLocator.label("Sheet"), "Sign-ups")
						.type(HtmlLocator.label("Most", { exact: false }), "5")
						.change(HtmlLocator.label("Ask it"), "15")
						.expect(Locator.text("a read-only tool every 15 minutes", { exact: false }))
						.toExist()
						.change(HtmlLocator.label("Starts when"), "webhook")
						.expect(HtmlLocator.label("Ask it"))
						.toBeAbsent()
						.change(HtmlLocator.label("Starts when"), "app")
						.expect(HtmlLocator.label("Sheet"))
						.toHaveValue("Sign-ups")
						.change(HtmlLocator.label("Ask it"), "60")
						.click(set)
						.expectExact(
							AddBotWatch.make({
								bot: MAX,
								prompt: "Tell me who signed up.",
								runsIn: "conversation",
								kind: "app",
								app: {
									connection: "sheets",
									tool: "list_rows",
									input: { sheet: "Sign-ups", most: 5 },
									every: 60,
								},
							}).pipe(asked),
						)
						.resolve(AddBotWatch, asks)
						.loaded("watches", [asks])
						.expect(
							Locator.text(
								`When ${phrase} · asked with sheet: Sign-ups, most: 5, every hour, not checked yet`,
								{ exact: false },
							),
						)
						.toExist()
						.click(HtmlLocator.role("button", { name: `Check now: ${phrase}` }))
						.expectExact(CheckWatchedPage.make({ id: WATCH }).pipe(asked))
						.fail(CheckWatchedPage, new Refused({ tag: "Unavailable", message: "Not now." }))
						.expect(Locator.text("Not now."))
						.toExist()
				}),
			),
		)
	})

	it("asks before removing one, and removes it on a yes", () => {
		const question = HtmlLocator.role("dialog", { name: 'Remove the watch for "outage"?' })
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("door", { url: DOOR })
						.loaded("watches", [watch])
						.expectMount(DialogFrame({}))
						.click(HtmlLocator.role("button", { name: 'Remove the watch for "outage"' }))
						.expect(question)
						.toExist()
						// says what ends, in words about the watch and not about "it"
						.expect(
							Locator.text(
								"It stops for good: a message with those words won't start Max again. What Max already answered stays.",
							),
						)
						.toExist()
						.click(HtmlLocator.role("button", { name: "Remove watch" }))
						.expectExact(RemoveBotWatch.make({ id: WATCH }).pipe(asked))
						.resolve(RemoveBotWatch, undefined)
						.expect(question)
						.toBeAbsent()
				}),
			),
		)
	})

	it("says what ends in the words of the kind of watch it is", () => {
		for (const [kind, ends] of [
			["event", "when this happens, Max won't start again."],
			["hook", "what is sent to its address won't start Max again, and the address stops working."],
			["page", "kira won't read the page again, and a change on it won't start Max."],
			["app", "kira won't ask the app again, and a new answer from it won't start Max."],
		] as const) {
			Effect.runSync(
				Effect.scoped(
					Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
						s.loaded("me", SCENE_ME)
							.loaded("door", { url: DOOR })
							.loaded("watches", [{ ...watch, kind, phrase: "An issue is filed" }])
							.expectMount(DialogFrame({}))
							.click(
								HtmlLocator.role("button", { name: 'Remove the watch for "An issue is filed"' }),
							)
							.expect(Locator.text(`It stops for good: ${ends} What Max already answered stays.`))
							.toExist()
					}),
				),
			)
		}
	})
})

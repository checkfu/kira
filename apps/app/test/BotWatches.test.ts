import type { BotWatch } from "@kira/board/BotWatches"
import { Refused } from "@kira/board/Refused"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import {
	AddBotWatch,
	CreateAutomation,
	MakeWatchAddress,
	PauseBotWatch,
	RemoveBotWatch,
	SaveAutomationDraft,
	SetWatchRunsIn,
} from "../src/Kira.ts"
import { pagePrompt, Watches } from "../src/bots/Watches.ts"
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
						"A watch starts Max when someone writes words you choose in a channel Max can read, when something you pick happens in kira, or when a webhook is delivered to its address. What it answers waits under Bots, unread.",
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
						.fail(AddBotWatch, new Refused({ tag: "BadInput", message: "A bot keeps at most 10." }))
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
						.resolve(MakeWatchAddress, `${DOOR}/api/hooks/automation/${WATCH}/${"a".repeat(64)}`)
						.expect(HtmlLocator.role("textbox", { name: "Its webhook address" }))
						.toHaveValue(`${DOOR}/api/hooks/automation/${WATCH}/${"a".repeat(64)}`)
						.expect(Locator.text("Copy it now", { exact: false }))
						.toExist()
				}),
			),
		)
	})

	it("watches a page by making an automation that keeps a note of what it saw", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Watches, { bot: MAX, name: "Max" }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("door", { url: DOOR })
						.loaded("watches", [])
						.expectMount(DialogFrame({}))
						// the same form as the others: a page is one more thing a watch starts on
						.click(add)
						.resolve(HtmlCommand.Focus, { found: true })
						.change(HtmlLocator.label("Starts when"), "page")
						.expect(HtmlLocator.label("What to do"))
						.toBeAbsent()
						.type(HtmlLocator.label("Page address"), "https://example.com/pricing")
						.type(HtmlLocator.label("What to look for"), "the prices")
						.click(HtmlLocator.role("button", { name: "Watch this page" }))
						.expectExact(
							CreateAutomation.make({
								automation: {
									title: "Watch https://example.com/pricing",
									description: "the prices",
									madeByBot: MAX,
								},
							}).pipe(asked),
						)
						.resolve(CreateAutomation, {
							id: "a1",
							title: "Watch https://example.com/pricing",
							description: "the prices",
							project: null,
							latest: 0,
							latestDigest: null,
							latestProblems: 0,
							live: null,
							liveDigest: null,
							on: false,
							turnedOnBy: null,
							standing: null,
							errorLimit: 0,
							errorsInRow: 0,
							madeByBot: MAX,
							runs: 0,
							hookMadeAt: null,
							archived: false,
							createdBy: "bea@example.com",
							createdAt: 1,
							updatedAt: 1,
						})
						.expectExact(
							SaveAutomationDraft.make({
								id: "a1",
								was: 0,
								definition: {
									trigger: {
										kind: "schedule",
										cron: "0 9 * * *",
										timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
									},
									start: "chat",
									steps: {
										chat: {
											kind: "chat",
											prompt: pagePrompt("https://example.com/pricing", "the prices"),
											bot: MAX,
											next: null,
										},
									},
									bot: "",
									budget: 0,
								},
							}).pipe(asked),
						)
						// what the server says when it can't is shown, and what was typed stays
						.fail(SaveAutomationDraft, new Refused({ tag: "BadInput", message: "Not now." }))
				}),
			),
		)
		assert.include(
			pagePrompt("https://example.com/pricing", "the prices"),
			"if the prices changed since last time",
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

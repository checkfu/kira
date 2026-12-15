import type { BotTask } from "@kira/board/BotTasks"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Refused } from "@kira/board/Refused"
import { assert, describe, it } from "vitest"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { scheduleWords, Tasks, tookWords, whenWords } from "../src/bots/Tasks.ts"
import { momentIn } from "../src/bots/TaskTimes.ts"
import { AddBotTask, EditBotTask, RemoveBotTask, RunBotTask } from "../src/Kira.ts"
import { SCENE_ME } from "./scene.ts"

// What a bot does on its own, on its page: each task can be run now, and shows the times it ran.

const MAX = `agent_${"d".repeat(32)}`
const TASK = `task_${"1".repeat(32)}`

const task = (runs: number): BotTask => ({
	id: TASK,
	bot: MAX,
	person: "bea@example.com",
	prompt: "What is due?",
	cron: "0 9 * * 1-5",
	timezone: "UTC",
	paused: false,
	runsIn: "chat",
	once: false,
	catchUp: false,
	nextAt: null,
	lastChat: null,
	runs,
	createdAt: 1,
})

/** The ask to run it, with what comes back left aside: a scene matches it by its arguments. */
const asked = Command.match({ onSuccess: () => "ran", onFailure: () => "failed" })

const run = HtmlLocator.role("button", { name: "Try it: What is due?" })
const history = HtmlLocator.role("button", { name: "History" })

describe("a bot's tasks on its page", () => {
	// SEEN: "Nothing yet" stood for seconds beside a bot that had some, while they were being read
	it("says it has none only once that has been read", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Tasks, { bot: MAX, name: "Max", spends: [] }), (s) => {
					s.loaded("me", SCENE_ME)
						.expectMount(DialogFrame({}))
						.expect(Locator.text("Reading…"))
						.toExist()
						.expect(Locator.text("Nothing yet.", { exact: false }))
						.toBeAbsent()
						.loaded("tasks", [])
						.expect(Locator.text("Nothing yet.", { exact: false }))
						.toExist()
						.expect(Locator.text("Reading…"))
						.toBeAbsent()
				}),
			),
		)
	})

	it("runs one now when asked, and offers its history only once it has run", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Tasks, { bot: MAX, name: "Max", spends: [] }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("tasks", [task(0)])
						.expectMount(DialogFrame({}))
						.expect(history)
						.toBeAbsent()
						.click(run)
						.expectExact(RunBotTask.make({ id: TASK }).pipe(asked))
						// SEEN: the button said nothing for half a minute while the chat was started. It
						// says so until the answer, and is not pressed twice
						.expect(run)
						.toHaveText("Starting…")
						.expect(run)
						.toBeDisabled()
						// what the server says when it can't is shown, and it can be asked again
						.fail(RunBotTask, new Refused({ tag: "BadInput", message: "Max is paused." }))
						.expect(Locator.text("Max is paused."))
						.toExist()
						.expect(run)
						.toHaveText("Try it")
				}),
			),
		)
	})

	it("offers the history of one that ran", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Tasks, { bot: MAX, name: "Max", spends: [] }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("tasks", [task(2)])
						.expectMount(DialogFrame({}))
						.expect(history)
						.toHaveAttribute("aria-expanded", "false")
				}),
			),
		)
	})

	it("asks before removing one: a cancel leaves it, a yes removes it for good", () => {
		const remove = HtmlLocator.role("button", { name: "Remove the task: What is due?" })
		const question = HtmlLocator.role("dialog", { name: "Remove this task?" })
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Tasks, { bot: MAX, name: "Max", spends: [] }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("tasks", [task(0)])
						.expectMount(DialogFrame({}))
						.click(remove)
						.expect(question)
						.toExist()
						.expect(
							Locator.text(
								'It stops for good: "What is due?" won\'t run again. The chats it started stay.',
							),
						)
						.toExist()
						.click(HtmlLocator.role("button", { name: "Cancel" }))
						.expect(question)
						.toBeAbsent()
						.click(remove)
						.click(HtmlLocator.role("button", { name: "Remove task" }))
						.expectExact(RemoveBotTask.make({ id: TASK }).pipe(asked))
						.resolve(RemoveBotTask, undefined)
				}),
			),
		)
	})
})

describe("changing a task from its row", () => {
	const change = HtmlLocator.role("button", { name: "Change the task: What is due?" })
	const words = HtmlLocator.label("What to do")
	const at = HtmlLocator.label("At")
	const save = HtmlLocator.role("button", { name: /^Sav/u })
	const setForm = HtmlLocator.role("form", { name: "Set a task" })
	// the form for a new task opens in place at one Add button, and closes once a task is set
	const addTask = HtmlLocator.role("button", { name: "Add a task" })

	// SEEN: a task could be paused or removed, but its words and time not changed
	it("opens the form with its words and time, saves what was changed, and says why when it can't", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Tasks, { bot: MAX, name: "Max", spends: [] }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("tasks", [task(0)])
						.expectMount(DialogFrame({}))
						.click(change)
						.resolve(HtmlCommand.Focus, { found: true })
						.expect(HtmlLocator.role("form", { name: "Change the task" }))
						.toExist()
						.expect(setForm)
						.toBeAbsent()
						.expect(words)
						.toHaveValue("What is due?")
						.expect(at)
						.toHaveValue("09:00")
						.type(words, "What is stuck?")
						.type(at, "10:30")
						.click(save)
						.expectExact(
							EditBotTask.make({
								id: TASK,
								edit: {
									prompt: "What is stuck?",
									cron: "30 10 * * 1-5",
									timezone: "UTC",
									runsIn: "chat",
									catchUp: false,
								},
							}).pipe(asked),
						)
						.expect(save)
						.toHaveText("Saving…")
						.expect(save)
						.toBeDisabled()
						// what the server says is shown, and what was written stays to try again
						.fail(EditBotTask, new Refused({ tag: "BadInput", message: "That is too often." }))
						.expect(Locator.text("That is too often."))
						.toExist()
						.expect(words)
						.toHaveValue("What is stuck?")
						.click(save)
						.resolve(EditBotTask, { ...task(0), prompt: "What is stuck?", cron: "30 10 * * 1-5" })
						.expect(setForm)
						.toBeAbsent()
						.expect(addTask)
						.toExist()
				}),
			),
		)
	})

	it("changes only the words of one whose schedule was set in a chat, and says so", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Tasks, { bot: MAX, name: "Max", spends: [] }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("tasks", [{ ...task(0), cron: "0 9 1,15 * *" }])
						.expectMount(DialogFrame({}))
						.click(change)
						.resolve(HtmlCommand.Focus, { found: true })
						.expect(at)
						.toBeAbsent()
						.expect(
							Locator.text("It runs 0 9 1,15 * *, as set in a chat: ask Max there to change when."),
						)
						.toExist()
						.type(words, "What is stuck?")
						.click(save)
						.expectExact(
							EditBotTask.make({
								id: TASK,
								edit: { prompt: "What is stuck?", runsIn: "chat", catchUp: false },
							}).pipe(asked),
						)
						.resolve(EditBotTask, { ...task(0), prompt: "What is stuck?", cron: "0 9 1,15 * *" })
				}),
			),
		)
	})

	it("sets a new task to run in the conversation unless it is set to a chat of its own, and says where each runs", () => {
		const runsIn = HtmlLocator.label("Runs in")
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Tasks, { bot: MAX, name: "Max", spends: [] }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("tasks", [
							task(0),
							{ ...task(0), id: `task_${"2".repeat(32)}`, runsIn: "conversation" },
						])
						.expectMount(DialogFrame({}))
						// each row says where it runs: what was set before runs in chats of its own
						.expect(Locator.text("in chats of its own", { exact: false }))
						.toExist()
						.expect(Locator.text("in your conversation", { exact: false }))
						.toExist()
						// a new one starts in the conversation
						.click(addTask)
						.resolve(HtmlCommand.Focus, { found: true })
						.expect(runsIn)
						.toExist()
						.expect(HtmlLocator.role("option", { name: "Your conversation with it" }))
						.toHaveAttribute("selected", "")
						.expect(HtmlLocator.role("option", { name: "A chat of its own" }))
						.toExist()
				}),
			),
		)
	})

	it("sets a task to run every few minutes, monthly, or once at a date and time, in a zone picked", () => {
		const everyMinutes = (n: string) => `*/${n} * * * *`
		assert.strictEqual(everyMinutes("5"), "*/5 * * * *")
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Tasks, { bot: MAX, name: "Max", spends: [] }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("tasks", [])
						.expectMount(DialogFrame({}))
						.click(addTask)
						.resolve(HtmlCommand.Focus, { found: true })
						.change(HtmlLocator.label("When"), "minutes")
						.expect(HtmlLocator.label("At"))
						.toBeAbsent()
						.type(HtmlLocator.label("Every (minutes)"), "5")
						.type(words, "Watch the queue.")
						.click(HtmlLocator.role("button", { name: "Set task" }))
						.expectExact(
							AddBotTask.make({
								bot: MAX,
								prompt: "Watch the queue.",
								cron: "*/5 * * * *",
								timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
								runsIn: "conversation",
							}).pipe(asked),
						)
						.fail(AddBotTask, new Refused({ tag: "BadInput", message: "Not now." }))
						// a day of the month
						.change(HtmlLocator.label("When"), "monthly")
						.type(HtmlLocator.label("On day"), "15")
						.expect(HtmlLocator.label("Time zone"))
						.toExist()
						// the time zone is shown, with a way to change it, and a missed run is caught up on ask
						.expect(
							HtmlLocator.role("switch", { name: "If a run was missed, run it once when back" }),
						)
						.toExist()
				}),
			),
		)
	})

	it("says one set for a date, or every few minutes, in words; and how long a run took", () => {
		assert.strictEqual(scheduleWords("*/15 * * * *"), "Every 15 minutes")
		assert.strictEqual(scheduleWords("0 */2 * * *"), "Every 2 hours")
		assert.strictEqual(scheduleWords("0 9 5 * *"), "Monthly on day 5 at 9:00 AM")
		assert.strictEqual(scheduleWords("30 14 20 12 *", true), "Once, Dec 20 at 2:30 PM")
		assert.deepStrictEqual(
			[tookWords(400), tookWords(42_000), tookWords(125_000), tookWords(3_900_000)],
			["under a second", "42 s", "2 min", "1 h 5 min"],
		)
		// a date and time in a zone is the moment on its clock, wherever it is read
		assert.strictEqual(momentIn("2026-12-20", "14:30", "UTC"), Date.UTC(2026, 11, 20, 14, 30))
		assert.strictEqual(
			momentIn("2026-12-20", "14:30", "America/New_York"),
			Date.UTC(2026, 11, 20, 19, 30),
		)
		assert.isUndefined(momentIn("tomorrow", "14:30", "UTC"))
	})

	it("brings back when a task runs, and where, with the words a cancel let go of", () => {
		const day = HtmlLocator.label("On day")
		const undo = HtmlLocator.role("button", { name: "Undo" })
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Tasks, { bot: MAX, name: "Max", spends: [] }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("tasks", [{ ...task(0), cron: "0 9 15 * *" }])
						.expectMount(DialogFrame({}))
						.click(change)
						.resolve(HtmlCommand.Focus, { found: true })
						.expect(day)
						.toHaveValue("15")
						.type(day, "20")
						.type(words, "What is stuck?")
						.click(HtmlLocator.role("button", { name: "Discard" }))
						.expect(day)
						.toBeAbsent()
						.click(undo)
						.expect(day)
						.toHaveValue("20")
						.click(save)
						.expectExact(
							EditBotTask.make({
								id: TASK,
								edit: {
									prompt: "What is stuck?",
									cron: "0 9 20 * *",
									timezone: "UTC",
									runsIn: "chat",
									catchUp: false,
								},
							}).pipe(asked),
						)
						.resolve(EditBotTask, { ...task(0), prompt: "What is stuck?", cron: "0 9 20 * *" })
				}),
			),
		)
	})

	it("puts the form back as it was on a cancel", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(Tasks, { bot: MAX, name: "Max", spends: [] }), (s) => {
					s.loaded("me", SCENE_ME)
						.loaded("tasks", [task(0)])
						.expectMount(DialogFrame({}))
						.click(change)
						.resolve(HtmlCommand.Focus, { found: true })
						.click(HtmlLocator.role("button", { name: "Cancel" }))
						.expect(setForm)
						.toBeAbsent()
						.expect(addTask)
						.toExist()
						.expect(change)
						.toExist()
				}),
			),
		)
	})
})

describe("a moment on a task's row", () => {
	// Mon 14 Dec 2026, 13:00 UTC
	const now = Date.UTC(2026, 11, 14, 13, 0)
	const hour = 3_600_000

	// SEEN: on a Monday, a run due that night read "next Mon"
	it("names the day when it is near: today, tomorrow, yesterday", () => {
		assert.strictEqual(whenWords(now + 8 * hour, now, "UTC"), "today, 9:00 PM")
		assert.strictEqual(whenWords(now + 20 * hour, now, "UTC"), "tomorrow, 9:00 AM")
		assert.strictEqual(whenWords(now - 24 * hour, now, "UTC"), "yesterday, 1:00 PM")
	})

	it("says the day and date past that, in the same form", () => {
		assert.strictEqual(whenWords(now + 7 * 24 * hour, now, "UTC"), "Mon, Dec 21, 1:00 PM")
	})

	it("takes its day from the zone it is read in", () => {
		// 13:00 UTC Monday is still Monday in Tokyo (22:00); nine hours on is Tuesday there
		assert.strictEqual(whenWords(now + 3 * hour, now, "Asia/Tokyo"), "tomorrow, 1:00 AM")
	})

	it("says a schedule's hour the same way", () => {
		assert.strictEqual(scheduleWords("0 9 * * 1-5"), "Weekdays at 9:00 AM")
	})
})

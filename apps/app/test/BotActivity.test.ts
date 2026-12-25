import { automationRunHref, botChatHref } from "../src/routes.ts"
import { person } from "@kira/board/Values"
import type { Actor } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay, TestFiles } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotActivity, spanOf } from "../src/bots/Activity.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A bot's Activity: everything it did on one line of time, narrowed by kind and by day, with Undo on
// each change that still stands (KIR-479).

const OWL = `agent_${"e".repeat(32)}`
const MAX = `agent_${"d".repeat(32)}`
const TASK = `task_${"1".repeat(32)}`
/** Two of the reader's days, at noon. */
const MONDAY = new Date(2026, 11, 14, 12).getTime()
const TUESDAY = new Date(2026, 11, 15, 12).getTime()
const max = (at: number): Actor => ({ by: MAX, kind: "agent", for: BEA, door: "mcp", at })

const pageOf = (id: string | null) =>
	Html.component({
		name: "ThePage",
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					NowProvider(h, {
						key: "now",
						view: () =>
							ToastProvider(h, {
								props: {},
								view: () => BotActivity(h, { key: "page", props: { id } }),
							}),
					}),
			}),
	})

const ThePage = pageOf(MAX)

/** Max, who on Monday ran a task and changed an issue, and on Tuesday was refused and asked. */
const busy = () =>
	world((made) => {
		made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
		made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		made.issues.file(
			{ id: "inv", title: "Sort the invoices", status: "todo" },
			person(BEA, 5),
			"inv",
		)
		made.tasks.add(
			{
				id: TASK,
				bot: MAX,
				prompt: "Summarise my day",
				cron: "*/5 * * * *",
				timezone: "UTC",
				runsIn: "chat",
			},
			person(BEA, MONDAY),
		)
		made.tasks.due(MONDAY + 300_000)
		made.tasks.edit(TASK, { paused: true }, person(BEA, MONDAY + 300_001))
		made.issues.edit("inv", "priority", "none", "high", max(MONDAY + 400_000), "m1")
		made.refusals.note("IssueArchive", "NotFound", max(TUESDAY))
		made.approvals.ask(
			{
				id: "approval_1",
				bot: MAX,
				for: BEA,
				day: "2026-12-15",
				why: "More than 20 in a day.",
				held: { command: "IssueFile", input: "{}", key: "k1" },
				shown: "IssueFile",
			},
			TUESDAY + 60_000,
		)
	})

const pill = (name: string) => HtmlLocator.role("radio", { name })
const RAN = "Summarise my day"
const CHANGED = "Sort the invoices"
const REFUSED = "Refused:"
const ASKED = "Asked for a yes:"

describe("a bot's activity", () => {
	it("shows every kind by day, and one kind at a time", async () => {
		const { layer } = busy()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			for (const each of [RAN, CHANGED, REFUSED, ASKED]) {
				yield* page.expect(Locator.text(each)).toExist()
			}
			yield* page.expect(Locator.text("Set the priority to High")).toExist()
			yield* page.click(pill("Refused"))
			yield* page.expect(Locator.text(REFUSED)).toExist()
			for (const each of [RAN, CHANGED, ASKED]) {
				yield* page.expect(Locator.text(each)).toHaveCount(0)
			}
			yield* page.click(pill("Runs"))
			yield* page.expect(Locator.text(RAN)).toExist()
			yield* page.expect(Locator.text(REFUSED)).toHaveCount(0)
			yield* page.click(pill("Asked"))
			yield* page.expect(Locator.text(ASKED)).toExist()
			yield* page.expect(Locator.text(RAN)).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: a bot shared with someone, opened at its Activity, said "Couldn't load this. Try again", for ever
	it("says of a teammate's bot whose this is to see, and of one not shared that there is none", async () => {
		const CY = "cy@example.com"
		const theirs = (shared: boolean) =>
			world((made) => {
				made.people.join(CY, "Cy", person(CY, 2), true)
				made.hosted.make(
					{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
					person(CY, 3),
					null,
				)
				made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
				if (shared) {
					made.hosted.edit(MAX, { sharing: { _tag: "Everyone" } }, person(CY, 5))
				}
			}).layer
		const saying = (shared: boolean, words: string) =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(ThePage, {})
				yield* page.expect(Locator.text(words)).toExist()
				yield* page.expect(HtmlLocator.role("button", { name: "Try again" })).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(theirs(shared)), Effect.runPromise)
		await saying(true, "Only the person Max belongs to can see what it did.")
		await saying(false, "There's no such bot")
	})

	it("puts a change back, and offers Undo for it no more", async () => {
		const { board, layer } = busy()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			const undo = HtmlLocator.role("button", { name: /^Undo:/u })
			yield* page.click(undo)
			yield* page.expect(undo).toHaveCount(0)
			yield* page.expect(Locator.text(CHANGED)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.issues.get("inv")?.priority, "none")
	})

	it("says what it did on the reader's computer, and has a file it wrote there put back", async () => {
		const machine = `machine_${"1".repeat(32)}`
		const { board, layer } = world((made) => {
			made.hosted.make({ id: MAX, name: "Max", emoji: "M", instructions: "" }, person(BEA, 3), null)
			made.projects.create({ id: "p_app", title: "App" }, person(BEA, 4), "p")
			made.machines.connect({ id: machine, name: "Mini" }, person(BEA, 5))
			made.hosted.edit(
				MAX,
				{ machineFolder: { machine, project: "p_app", writes: "always" } },
				person(BEA, 6),
			)
			const wrote = made.machineActs.ask(
				"k",
				{ folder: "App", act: { _tag: "Write", path: "notes.md", text: "New" } },
				max(MONDAY),
			)
			made.machineActs.begin(wrote, MONDAY)
			made.machineActs.settled(wrote, { _tag: "Done", said: "" }, MONDAY)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.expect(Locator.text("App on Mini", { exact: false })).toExist()
			const undo = HtmlLocator.role("button", { name: "Undo: wrote notes.md" })
			yield* page.click(undo)
			yield* page.expect(undo).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.lengthOf(board.machineActs.wanted(), 1)
	})

	it("says none of the reader's bots has done a thing, and calls a bot it changed a bot", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(pageOf(null), {})
			yield* page.expect(Locator.text("None of your bots has done anything yet.")).toExist()
			yield* page.click(pill("Runs"))
			yield* page.expect(Locator.text("started any of your bots yet.", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(world(() => {}).layer), Effect.runPromise)
		const { board, layer } = busy()
		board.hosted.setSelf(MAX, { name: "Maxine" }, max(TUESDAY + 1), "m2")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.expect(Locator.text("Renamed a bot to “Maxine”", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows every bot's lines with whose each is, narrows them to one, and saves them as a sheet", async () => {
		// a file holds the last thirty days
		const recent = Date.now() - 3_600_000
		const { layer } = world((made) => {
			for (const [id, name] of [
				[MAX, "Max"],
				[OWL, "Owl"],
			] as const) {
				made.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(BEA, 3), null)
			}
			made.refusals.note("IssueArchive", "NotFound", max(recent - 1))
			made.refusals.note("DocWrite", "NotFound", { ...max(recent), by: OWL })
		})
		const when = new Date(recent).toISOString()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(pageOf(null), {})
			yield* page.expect(Locator.text(REFUSED)).toHaveCount(2)
			yield* page.expect(HtmlLocator.role("link", { name: "Max" })).toExist()
			yield* page.change(HtmlLocator.role("combobox", { name: "Bot" }), OWL)
			yield* page.expect(Locator.text(REFUSED)).toHaveCount(1)
			yield* page.expect(HtmlLocator.role("link", { name: "Max" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Download as CSV" }))
			const [file] = yield* TestFiles.downloads
			const text = yield* Effect.promise(async () => file?.text())
			const [, line = ""] = (text ?? "").split("\r\n")
			assert.include(line, `${when},Owl,Refused,`)
			assert.notInclude(text, "Max")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestFiles.layer)), Effect.runPromise)
	})

	it("asks for the reader's own day, from its midnight to the next", () => {
		const { from, until } = spanOf("2026-12-14")
		assert.strictEqual(new Date(from).getHours(), 0)
		assert.isTrue(from <= MONDAY && MONDAY < until && until <= TUESDAY)
	})
})
it("keeps repeated visits to the same chat distinct after later replies", async () => {
	const { board, layer } = busy()
	const chat = "chat_adamax00"
	board.hosted.startChat({ id: chat, bot: MAX, text: "Hi" }, person(BEA, MONDAY))
	for (const number of [1, 2, 3]) {
		const id = "delivery-" + number
		board.conversationRuns.tried(
			{
				id,
				source: "automation",
				sourceId: "a1",
				bot: MAX,
				person: BEA,
				title: "Same title",
				chat,
				outside: false,
				origin: { automation: "a1", run: "a1." + number, number, step: "ask", visit: 1 },
			},
			TUESDAY + number,
		)
		if (number !== 3) {
			board.conversationRuns.answered(
				chat,
				"answered",
				null,
				TUESDAY + number,
				"Private answer",
				number * 10,
			)
		}
	}
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(ThePage, {})
		for (const number of [1, 2, 3]) {
			yield* page
				.expect(HtmlLocator.role("link", { name: "Run #" + number }))
				.toHaveAttribute("href", automationRunHref("a1", number))
			yield* page
				.expect(
					Locator.make("chat target", (root) =>
						Locator.elements(root).filter(
							(node) =>
								node.attrs?.["href"] === botChatHref(chat, number === 3 ? undefined : number * 10),
						),
					),
				)
				.toExist()
		}
		yield* page.expect(Locator.text("Private answer")).toBeAbsent()
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
})

import type { Definition } from "@kira/board/Automations"
import { ranStep } from "@kira/board/AutomationTrace"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AutomationPage } from "../src/AutomationPage.ts"
import { NowProvider } from "../src/Now.ts"
import {
	COULD_NOT_REACH,
	endedWith,
	failedAt,
	NO_STEP_FAILED,
	STEP_FAILED,
	stepRows,
	tryingAgain,
} from "../src/RunSteps.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A run's steps on its automation's page: what started it, each step with what it is as written,
// what it gave back and what went wrong, and the steps it never came to.

const BOT = `agent_${"c".repeat(32)}`

const triage: Definition = {
	trigger: { kind: "manual" },
	start: "read",
	steps: {
		read: { kind: "agent", prompt: "Read {{trigger.body.title}}.", next: "file" },
		file: {
			kind: "web",
			method: "POST",
			url: "https://hooks.example.com/bugs",
			body: "{{nodes.read.output.text}}",
			next: "done",
		},
		done: { kind: "end", result: "Filed." },
	},
	bot: BOT,
	budget: 100,
}

const TheAutomation = Html.component({
	name: "TheAutomation",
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
					view: () => AutomationPage(h, { key: "page", props: { id: "a1" } }),
				}),
		}),
})

type Held = Parameters<typeof ranStep>[0]

/** A workspace whose automation a1 has one started run, with the host answering `held` for it. */
const withRun = (held: ReadonlyArray<Held>, end?: "done" | "failed", why?: string) =>
	world(
		(made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Triage" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, triage, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.runNow("a1", person(BEA, 6), "k1")
			made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
			made.automations.started("a1.1", "run_1", 7)
			if (end !== undefined) {
				made.automations.ended("a1.1", end, 0, 9, undefined, undefined, why)
			}
		},
		[],
		undefined,
		null,
		[],
		() => held,
	)

describe("a run's steps on its automation's page", () => {
	// SEEN: a run whose line named no step, its steps open, said two red lines: "The run failed
	// before a step finished." and then "Failed at Ask a bot." One line says it: the step it failed
	// at, from its steps, with both raw lines under one Details
	it("says a failed run once: the step its steps failed at, even when its own line names none", async () => {
		const line = "The workflow script could not complete."
		const why = "fetch failed: getaddrinfo ENOTFOUND unreachable.invalid"
		const { layer } = withRun(
			[
				ranStep({ step: "read", output: { text: "A bug." } }),
				ranStep({ step: "file", failed: why }),
			],
			"failed",
			line,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const run = HtmlLocator.role("listitem", { name: /Run 1 failed/u })
			// closed, its row claims nothing of its steps: only that it failed
			yield* page
				.expect(Locator.inside(run, Locator.text(NO_STEP_FAILED, { exact: true })))
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Steps of run 1" }))
			yield* page.expect(Locator.inside(run, Locator.text("Failed at File."))).toHaveCount(1)
			yield* page.expect(Locator.inside(run, Locator.text(NO_STEP_FAILED))).toBeAbsent()
			yield* page
				.expect(Locator.inside(run, Locator.text("before a step finished", { exact: false })))
				.toBeAbsent()
			// one Details for the run, holding both lines (each step row keeps its own)
			const steps = HtmlLocator.role("list", { name: "Steps run" })
			yield* page
				.expect(
					Locator.and(
						Locator.inside(run, Locator.text("Details")),
						Locator.not(Locator.inside(steps, Locator.text("Details"))),
					),
				)
				.toHaveCount(1)
			yield* page.expect(Locator.inside(run, Locator.text(line))).toExist()
			yield* page.expect(Locator.inside(steps, Locator.text(why))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows a run that succeeded: each step, what it is as written, and what it gave back", async () => {
		const { layer } = withRun(
			[
				ranStep({
					step: "read",
					output: { text: "A bug." },
					tookMs: 1250,
					tokens: 320,
					went: "met",
				}),
				ranStep({ step: "file", output: { status: 200 } }),
				ranStep({ step: "done", output: "Filed." }),
			],
			"done",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Steps of run 1" }))
			const steps = HtmlLocator.role("list", { name: "Steps run" })
			// named as the page's step rows name them: "read" is "Read"
			yield* page.expect(Locator.inside(steps, Locator.text("Read"))).toExist()
			yield* page.expect(Locator.inside(steps, Locator.text("Bot session · 320 tokens"))).toExist()
			yield* page.expect(Locator.inside(steps, Locator.text("Web request"))).toExist()
			// what the step is, said to be as written and not filled in
			yield* page.expect(Locator.inside(steps, Locator.text("As written"))).toHaveCount(3)
			yield* page
				.expect(Locator.inside(steps, Locator.text("Read {{trigger.body.title}}.")))
				.toExist()
			yield* page.expect(Locator.inside(steps, Locator.text("It gave back"))).toHaveCount(3)
			yield* page.expect(Locator.inside(steps, Locator.text("A bug.", { exact: false }))).toExist()
			yield* page.expect(Locator.text("Failed at", { exact: false })).toBeAbsent()
			yield* page.expect(Locator.text("Didn't run", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: a Web request step that couldn't reach its address said "Failed at …" in red beside Stop,
	// while the run was still trying it again: read as failed and over
	it("says a step that failed is being tried again while its run still goes, and never Failed at", async () => {
		const { layer } = withRun([
			ranStep({ step: "read", output: { text: "A bug." } }),
			ranStep({ step: "file", failed: "fetch failed: getaddrinfo ENOTFOUND unreachable.invalid" }),
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Steps of run 1" }))
			const region = HtmlLocator.role("region", { name: "Steps" })
			yield* page
				.expect(Locator.inside(region, Locator.text("File failed. Trying again…")))
				.toExist()
			yield* page.expect(Locator.text("Failed at", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows a run that failed at step 2 of 3: where, why in plain words with the raw line under Details, and the step it never came to", async () => {
		const why = "The host answered 500: upstream timed out after 30 seconds while posting the bug."
		const { layer } = withRun(
			[
				ranStep({ step: "read", output: { text: "A bug." } }),
				ranStep({ step: "file", failed: why }),
			],
			"failed",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Steps of run 1" }))
			const region = HtmlLocator.role("region", { name: "Steps" })
			yield* page.expect(Locator.inside(region, Locator.text("Failed at File."))).toExist()
			// the raw line is never dropped: it waits under Details
			yield* page.expect(Locator.inside(region, Locator.text("Details"))).toExist()
			yield* page.expect(Locator.text(`Failed at file: ${why}`)).toBeAbsent()
			const steps = HtmlLocator.role("list", { name: "Steps run" })
			yield* page.expect(Locator.inside(steps, Locator.text(STEP_FAILED))).toExist()
			yield* page.expect(Locator.inside(steps, Locator.text(why))).toExist()
			// the step it never came to is listed, saying so, with what it is
			yield* page.expect(Locator.inside(steps, Locator.text("Done"))).toExist()
			yield* page.expect(Locator.inside(steps, Locator.text("End · Didn't run"))).toExist()
			yield* page.expect(Locator.inside(steps, Locator.text("Filed."))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says the bot could not reach the workspace when its call to the MCP door came back 502", async () => {
		const raw = "The MCP server request failed: MCP HTTP status 502"
		const { layer } = withRun(
			[
				ranStep({ step: "read", kind: "agent", output: { text: "A summary." } }),
				ranStep({ step: "file", kind: "web", failed: raw }),
			],
			"failed",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Steps of run 1" }))
			const region = HtmlLocator.role("region", { name: "Steps" })
			yield* page
				.expect(Locator.inside(region, Locator.text(`Failed at File. ${COULD_NOT_REACH}`)))
				.toExist()
			yield* page.expect(Locator.inside(region, Locator.text(raw))).toHaveCount(2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says a step of a run still going is not reached yet", async () => {
		const { layer } = withRun([ranStep({ step: "read", output: "ok" })])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Steps of run 1" }))
			const steps = HtmlLocator.role("list", { name: "Steps run" })
			yield* page
				.expect(Locator.inside(steps, Locator.text("Web request · Not reached yet")))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a run's steps as rows", () => {
	it("draws an answer from before steps said more as it did: the name, the failure, the output", () => {
		// as the version before answered: nothing written, nothing timed, every step reached
		const old = [ranStep({ step: "read", output: "ok" }), ranStep({ step: "file", failed: "No." })]
		assert.deepStrictEqual(stepRows(old, null, false), [
			{
				id: "0:read",
				title: "Read",
				status: "succeeded",
				result: "ok",
				resultLabel: "It gave back",
			},
			{
				id: "1:file",
				title: "File",
				status: "failed",
				result: "No.",
				resultLabel: "Details",
				error: STEP_FAILED,
			},
		])
	})

	it("shows what a bot step said as its words, and what a run came to once it ended", () => {
		const said = ranStep({ step: "draft", kind: "agent", output: { text: "Hello there." } })
		const sent = ranStep({ step: "post", kind: "tool", output: { dry_run: true } })
		assert.strictEqual(stepRows([said], null, false)[0]?.result, "Hello there.")
		// another kind's output, or a bot's that is more than its text, stays as it was given
		assert.strictEqual(stepRows([sent], null, false)[0]?.result, '{\n  "dry_run": true\n}')
		assert.deepStrictEqual(endedWith([said], false), { step: "Draft", said: "Hello there." })
		// not while it goes, and not when the last to give anything back was not a bot
		assert.strictEqual(endedWith([said], true), null)
		assert.strictEqual(endedWith([said, sent], false), null)
		assert.deepStrictEqual(
			endedWith([said, ranStep({ step: "later", kind: "agent", reached: false })], false),
			{ step: "Draft", said: "Hello there." },
		)
	})

	it("puts what started the run first, when it is known", () => {
		const rows = stepRows([ranStep({ step: "read" })], { title: "Crash on save" }, false)
		assert.deepStrictEqual(rows[0], {
			id: "started",
			title: "What started it",
			status: "succeeded",
			tool: "data",
			result: '{\n  "title": "Crash on save"\n}',
			resultLabel: "It started with",
		})
	})

	it("names the step a run failed at, the last that says what went wrong, or none", () => {
		assert.deepStrictEqual(
			failedAt([ranStep({ step: "a", failed: "first" }), ranStep({ step: "b", failed: "then" })]),
			{ words: "Failed at B.", raw: "then" },
		)
		assert.isUndefined(failedAt([ranStep({ step: "a" })]))
		// by its title, and in plain words when the line says the workspace wasn't reached
		const raw = "The MCP server request failed: MCP HTTP status 502"
		assert.deepStrictEqual(
			failedAt([ranStep({ step: "write_summary", kind: "agent", failed: raw })]),
			{
				words: `Failed at Write summary. ${COULD_NOT_REACH}`,
				raw,
			},
		)
		// only a 5xx from the door: another status is said as any failure is
		assert.deepStrictEqual(
			failedAt([
				ranStep({ step: "post", failed: "The MCP server request failed: MCP HTTP status 401" }),
			])?.words,
			"Failed at Post.",
		)
	})

	it("says the step a going run tries again, the last that failed, or none", () => {
		assert.strictEqual(
			tryingAgain([
				ranStep({ step: "a", failed: "first" }),
				ranStep({ step: "ping", kind: "web", failed: "then" }),
			]),
			"Ping failed. Trying again…",
		)
		assert.isUndefined(tryingAgain([ranStep({ step: "a" })]))
	})

	it("names a step never named by its kind, as the page's step rows do", () => {
		assert.strictEqual(
			stepRows([ranStep({ step: "ask_a_bot_2", kind: "agent" })], null, false)[0]?.title,
			"Bot",
		)
	})

	it("says no time for a bot step: what the host timed there is not the bot's work", () => {
		// as seen on a real try: the bot answered after eight seconds and the step read "0.1s",
		// with its way out named (the run had waited for it)
		const waited = ranStep({
			step: "work",
			kind: "agent",
			output: "ready",
			tookMs: 100,
			tokens: 40,
			went: "done",
		})
		assert.strictEqual(stepRows([waited], null, false)[0]?.summary, "Bot session · 40 tokens")
		// and what it cost, most steps under a cent
		assert.strictEqual(
			stepRows([{ ...waited, micros: 4200 }], null, false)[0]?.summary,
			"Bot session · 40 tokens · under $0.01",
		)
		assert.strictEqual(
			stepRows([{ ...waited, micros: 1_234_000 }], null, false)[0]?.summary,
			"Bot session · 40 tokens · $1.23",
		)
		const handed = ranStep({ step: "work", kind: "agent", tookMs: 100 })
		assert.strictEqual(stepRows([handed], null, false)[0]?.summary, "Bot session")
		// any other kind of step is timed as it ran
		const web = ranStep({ step: "file", kind: "web", tookMs: 100 })
		assert.strictEqual(stepRows([web], null, false)[0]?.summary, "Web request · 0.1s")
	})
})

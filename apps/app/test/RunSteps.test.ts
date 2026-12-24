import type { Definition } from "@kira/board/Automations"
import { ranStep } from "@kira/board/AutomationTrace"
import { refusal } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AutomationRunPage } from "../src/AutomationRunPage.ts"
import { AutomationRunStepsOf } from "../src/Kira.ts"
import { NowProvider } from "../src/Now.ts"
import {
	COULD_NOT_REACH,
	depthsOf,
	endedWith,
	failedAt,
	NO_STEP_FAILED,
	runFailedWords,
	runWhyWords,
	STEP_FAILED,
	stepRows,
	tryingAgain,
} from "../src/RunSteps.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A run's steps on its page: each step with what it was given, what it gave back and what went wrong, and the steps it never came to.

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

const TheRun = Html.component({
	name: "TheRun",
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
						Toaster(h, {
							children: [AutomationRunPage(h, { key: "page", props: { id: "a1", number: "1" } })],
						}),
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

describe("a run's steps on its page", () => {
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
			const page = yield* HtmlPlay.make(TheRun, {})
			const run = HtmlLocator.role("region", { name: "Steps" })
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

	// SEEN: a run that was Done, its failure path having made an issue, said "Failed at" in red
	it("says no failure of a run that ended well: the step its path saw to says its own", async () => {
		const held = [
			ranStep({ step: "read", output: { text: "A bug." } }),
			ranStep({ step: "file", failed: "getaddrinfo ENOTFOUND unreachable.invalid" }),
		]
		for (const [end, lines] of [
			["done", 0],
			["failed", 1],
		] as const) {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheRun, {})
				const steps = HtmlLocator.role("list", { name: "Steps run" })
				yield* page.expect(Locator.inside(steps, Locator.text("File"))).toExist()
				yield* page.expect(Locator.text("Failed at File.")).toHaveCount(lines)
			}).pipe(Effect.scoped, Effect.provide(withRun(held, end).layer), Effect.runPromise)
		}
	})

	it("says a step's raw line once behind Details, when the run's line is the same one", async () => {
		const why = "fetch failed: getaddrinfo ENOTFOUND unreachable.invalid"
		const { layer } = withRun([ranStep({ step: "file", failed: why })], "failed", `file: ${why}`)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRun, {})
			yield* page.expect(Locator.text("Failed at File.")).toExist()
			yield* page.expect(Locator.text(`file: ${why}`, { exact: false })).toBeAbsent()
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
			const page = yield* HtmlPlay.make(TheRun, {})
			const steps = HtmlLocator.role("list", { name: "Steps run" })
			// named as the page's step rows name them: "read" is "Read"
			yield* page.expect(Locator.inside(steps, Locator.text("Read"))).toExist()
			yield* page.expect(Locator.inside(steps, Locator.text("Bot session · 320 tokens"))).toExist()
			yield* page.expect(Locator.inside(steps, Locator.text("Web request"))).toExist()
			// what each was given, filled in and said to be; with nothing to fill, its words as written
			yield* page.expect(Locator.inside(steps, Locator.text("As kira reads it"))).toHaveCount(2)
			yield* page.expect(Locator.inside(steps, Locator.text("As written"))).toHaveCount(1)
			yield* page
				.expect(
					Locator.inside(steps, Locator.text("POST https://hooks.example.com/bugs\n\nA bug.")),
				)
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
			const page = yield* HtmlPlay.make(TheRun, {})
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
			const page = yield* HtmlPlay.make(TheRun, {})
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
			const page = yield* HtmlPlay.make(TheRun, {})
			const region = HtmlLocator.role("region", { name: "Steps" })
			yield* page
				.expect(Locator.inside(region, Locator.text(`Failed at File. ${COULD_NOT_REACH}`)))
				.toExist()
			yield* page.expect(Locator.inside(region, Locator.text(raw))).toHaveCount(2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	for (const end of [undefined, "done"] as const) {
		it(`lets a slow trace finish while the run is ${end ?? "going"}`, async () => {
			const { layer } = withRun([], end)
			let started = 0
			let completed = 0
			let interrupted = 0
			const trace = AutomationRunStepsOf.toLayer(
				Effect.succeed(() =>
					Effect.gen(function* () {
						started++
						yield* Effect.sleep("6 seconds")
						completed++
						return { steps: [ranStep({ step: "read", output: "ok" })], started: null }
					}).pipe(
						Effect.onInterrupt(() =>
							Effect.sync(() => {
								interrupted++
							}),
						),
					),
				),
			)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheRun, {})
				yield* TestClock.adjust("20 seconds")
				yield* TestHost.settle
				assert.strictEqual(interrupted, 0)
				assert.isAtLeast(completed, 1)
				assert.strictEqual(started, end === undefined ? 3 : 1)
				yield* page.expect(HtmlLocator.role("list", { name: "Steps run" })).toExist()
			}).pipe(Effect.scoped, Effect.provide([layer, trace, TestClock.layer()]), Effect.runPromise)
		})
	}

	it("pauses retries while hidden and recovers when visible", async () => {
		const { layer } = withRun([])
		let starts = 0
		const trace = AutomationRunStepsOf.toLayer(
			Effect.succeed(() =>
				Effect.gen(function* () {
					if (++starts === 1) {
						return yield* refusal("Unavailable")
					}
					return { steps: [ranStep({ step: "read", output: "ok" })], started: null }
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRun, {})
			yield* TestHost.setVisible(false)
			yield* TestClock.adjust("8 seconds")
			yield* TestHost.settle
			assert.strictEqual(starts, 1)
			yield* TestHost.setVisible(true)
			yield* TestHost.settle
			assert.strictEqual(starts, 2)
			yield* page.expect(HtmlLocator.role("list", { name: "Steps run" })).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, trace, TestClock.layer()]), Effect.runPromise)
	})
	it("says a step of a run still going is not done yet", async () => {
		const { layer } = withRun([ranStep({ step: "read", output: "ok" })])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRun, {})
			const steps = HtmlLocator.role("list", { name: "Steps run" })
			yield* page
				.expect(Locator.inside(steps, Locator.text("Web request · Not done yet")))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a run's steps as rows", () => {
	it("counts each time of a loop, and sets it in under its loop", () => {
		const steps = [
			ranStep({ step: "both", kind: "parallel" }),
			ranStep({ step: "each", kind: "loop", within: "both" }),
			ranStep({ step: "tell", kind: "act", within: "each", item: { at: 1, of: 2 } }),
			ranStep({ step: "tell", kind: "act", within: "each", item: { at: 2, of: 2 } }),
			ranStep({ step: "done", kind: "end" }),
		]
		assert.deepStrictEqual(depthsOf(steps), [0, 1, 2, 2, 0])
		assert.deepStrictEqual(
			stepRows(steps, false).map((row) => row.summary),
			["Branches at once", "For each", "Action in kira · 1 of 2", "Action in kira · 2 of 2", "End"],
		)
	})

	it("draws an answer from before steps said more as it did: the name, the failure, the output", () => {
		// as the version before answered: nothing written, nothing timed, every step reached
		const old = [ranStep({ step: "read", output: "ok" }), ranStep({ step: "file", failed: "No." })]
		assert.deepStrictEqual(stepRows(old, false), [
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
		assert.strictEqual(stepRows([said], false)[0]?.result, "Hello there.")
		// another kind's output, or a bot's that is more than its text, stays as it was given
		assert.strictEqual(stepRows([sent], false)[0]?.result, '{\n  "dry_run": true\n}')
		assert.deepStrictEqual(endedWith([said], false), { step: "Draft", said: "Hello there." })
		// not while it goes, and not when the last to give anything back was not a bot
		assert.strictEqual(endedWith([said], true), null)
		assert.strictEqual(endedWith([said, sent], false), null)
		assert.deepStrictEqual(
			endedWith([said, ranStep({ step: "later", kind: "agent", reached: false })], false),
			{ step: "Draft", said: "Hello there." },
		)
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

	it("says which item of a loop the step failed at", () => {
		const fourth = [
			ranStep({ step: "ask", kind: "agent", item: { at: 3, of: 7 } }),
			ranStep({ step: "ask", kind: "agent", item: { at: 4, of: 7 }, failed: "No." }),
		]
		assert.strictEqual(failedAt(fourth)?.words, "Failed at Ask, item 4 of 7.")
		assert.strictEqual(tryingAgain(fourth), "Ask failed at item 4 of 7. Trying again…")
		// from the run's own line, where its steps aren't read
		assert.strictEqual(
			runFailedWords("ask: At item 4 of 7. No.", {
				ask: { kind: "agent", prompt: "Read it.", next: null },
			}),
			"Failed at Ask, item 4 of 7.",
		)
	})

	it("names a step never named by its kind, as the page's step rows do", () => {
		assert.strictEqual(
			stepRows([ranStep({ step: "ask_a_bot_2", kind: "agent" })], false)[0]?.title,
			"Bot",
		)
	})

	// SEEN: a run was stopped while its question was open, and its step went on saying it waited
	it("says an approval waits only while its run goes and it has no answer", () => {
		const said = (more: Partial<Parameters<typeof ranStep>[0]>, going: boolean) =>
			stepRows([ranStep({ ...more, step: "ask", kind: "approve" })], going)[0]?.summary
		assert.strictEqual(said({}, true), "Waits for approval")
		assert.strictEqual(said({}, false), "Approval")
		assert.strictEqual(said({ output: { approved: true } }, true), "Approval")
		// SEEN: answered, the agent service gave its time and no answer, and it said it waited 50 minutes
		assert.strictEqual(said({ tookMs: 5000 }, true), "Approval · 5s")
		assert.strictEqual(said({ reached: false }, true), "Approval · Not done yet")
	})

	// SEEN: a run a person said no to read "Approval · 4s", the answer only in the step's raw words
	it("says what a person answered an approval, whichever ran it, and not for a try nobody was asked in", () => {
		const row = (more: Partial<Parameters<typeof ranStep>[0]>) =>
			stepRows([ranStep({ step: "ask", kind: "approve", tookMs: 4000, ...more })], false)[0]
		assert.strictEqual(row({ output: { answer: "approved" } })?.summary, "Approved · 4s")
		assert.strictEqual(row({ output: { answer: "declined" } })?.summary, "Denied · 4s")
		assert.isUndefined(row({ output: { answer: "declined" } })?.result)
		assert.strictEqual(row({ went: "declined" })?.summary, "Denied · 4s")
		// the yes kira asks for before an outward step has no kind of its own
		assert.strictEqual(row({ kind: null, went: "approved" })?.summary, "Approved · 4s")
		assert.strictEqual(row({ output: { dry: true, answer: "approved" } })?.summary, "Approval · 4s")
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
		assert.strictEqual(stepRows([waited], false)[0]?.summary, "Bot session · 40 tokens")
		// and what it cost, most steps under a cent
		assert.strictEqual(
			stepRows([{ ...waited, micros: 4200 }], false)[0]?.summary,
			"Bot session · 40 tokens · under $0.01",
		)
		assert.strictEqual(
			stepRows([{ ...waited, micros: 1_234_000 }], false)[0]?.summary,
			"Bot session · 40 tokens · $1.23",
		)
		const handed = ranStep({ step: "work", kind: "agent", tookMs: 100 })
		assert.strictEqual(stepRows([handed], false)[0]?.summary, "Bot session")
		// any other kind of step is timed as it ran
		const web = ranStep({ step: "file", kind: "web", tookMs: 100 })
		assert.strictEqual(stepRows([web], false)[0]?.summary, "Web request · 0.1s")
	})

	it("says in full why a step kira ran itself failed, and the agent service's line under Details", () => {
		const failed = ranStep({ step: "set_it", kind: "act", failed: "No such issue." })
		const [ours] = stepRows([failed], false, true)
		assert.deepStrictEqual([ours?.error, ours?.result], ["No such issue.", undefined])
		const [theirs] = stepRows([failed], false)
		assert.deepStrictEqual([theirs?.error, theirs?.result], [STEP_FAILED, "No such issue."])
		assert.strictEqual(
			runWhyWords({ why: "set_it: No such issue.", inKira: true }),
			"Failed at Set it. No such issue.",
		)
	})
})

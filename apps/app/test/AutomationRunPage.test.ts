import { STEPS_FOR } from "@kira/board/AutomationHistory"
import type { Definition } from "@kira/board/Automations"
import { SECRET_SHOWN } from "@kira/board/WebHeaders"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AutomationRunPage } from "../src/AutomationRunPage.ts"
import { NowProvider } from "../src/Now.ts"
import { beganAt } from "../src/RunSteps.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// One run on its own page, on a real board in memory: what started it, its steps, and the same
// delivery run again. Each step's words are covered in RunSteps.test.ts.

const BEN = "ben@example.com"
const BOT = `agent_${"c".repeat(32)}`
const REX = `agent_${"f".repeat(32)}`

const hooked: Definition = {
	trigger: { kind: "webhook" },
	start: "summarize",
	steps: {
		summarize: { kind: "agent", prompt: "Summarize {{trigger.body.title}}.", next: "post" },
		post: { kind: "web", method: "POST", url: "https://hooks.example.com/x", next: null },
	},
	bot: BOT,
	budget: 200,
}
const delivered = { title: "Crash on save", token: "whsec_123" }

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
						ToastProvider(h, {
							key: "toasts",
							props: {},
							view: () => AutomationRunPage(h, { key: "page", props: { id: "a1", number: "1" } }),
						}),
				}),
		}),
})

type Made = Parameters<NonNullable<Parameters<typeof world>[0]>>[0]

/** a1 on, as its person's, with one webhook run that waits to start. */
const waiting =
	(who = BEA, bot = BOT) =>
	(made: Made) => {
		if (who !== BEA) {
			made.people.invite(who, person(BEA, 1))
			made.people.join(who, "Ben", person(who, 2))
		}
		made.bots.connect(bot, "Claude", person(who, 2))
		made.automations.create({ id: "a1", title: "Morning summary" }, person(who, 3), "a1")
		const saved = made.automations.saveDraft("a1", 0, { ...hooked, bot }, person(who, 4), "d1")
		made.automations.turnOn("a1", 1, saved.digest, {}, person(who, 5), "on")
		made.automations.admit(
			"a1",
			{
				key: "hook:1",
				cause: { kind: "webhook" },
				outside: true,
				input: JSON.stringify(delivered),
			},
			6,
		)
	}
/** The same, once the agent service has started it. */
const started =
	(who = BEA, bot = BOT) =>
	(made: Made) => {
		waiting(who, bot)(made)
		made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
		made.automations.started("a1.1", "run_1", 7)
	}
const button = (name: string) => HtmlLocator.role("button", { name })

describe("a run's own page", () => {
	it("says what started it with credentials hidden, and stops it while it goes", async () => {
		const { board, layer } = world(started())
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRun, {})
			yield* page
				.expect(HtmlLocator.role("region", { name: "What it was started with" }))
				.toHaveText(`{ "title": "Crash on save", "token": "${SECRET_SHOWN}" }`)
			yield* page.expect(Locator.text("whsec_123", { exact: false })).toBeAbsent()
			// here nothing holds Checkfu to read: it says so, in words
			yield* page.expect(Locator.text("Runs' steps can't be read here.")).toExist()
			yield* page.expect(button("Run again from the start")).toBeAbsent()
			yield* page.click(button("Stop"))
			yield* page.expect(Locator.text("Stopping it.")).toExist()
			assert.deepStrictEqual(board.automations.work().follow[0]?.life, {
				_tag: "StoppedBy",
				by: BEA,
			})
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says what started it in words with a link, its fields one press away", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, hooked, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.admit(
				"a1",
				{
					key: "event:1",
					cause: { kind: "event", type: "doc", record: "doc_1", field: "created" },
					outside: false,
					input: JSON.stringify({
						type: "doc",
						kind: "doc",
						title: "Launch notes",
						link: "/doc/doc_1",
						created_at: 1_797_332_322_090,
					}),
				},
				6,
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRun, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: "Launch notes" }))
				.toHaveAttribute("href", "/doc/doc_1")
			yield* page.expect(Locator.text("Its fields, as the steps use them")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says what it spent of its limit only where a step of it can spend", async () => {
		const messaging: Definition = {
			...hooked,
			start: "tell",
			steps: { tell: { kind: "chat", prompt: "Say what is late.", next: null } },
			budget: 0,
		}
		for (const [definition, sums] of [
			[hooked, ["$0.00 of $2.00"]],
			[messaging, []],
		] as const) {
			const { layer } = world((made) => {
				made.bots.connect(BOT, "Claude", person(BEA, 2))
				made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
				const saved = made.automations.saveDraft("a1", 0, definition, person(BEA, 4), "d1")
				made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
				made.automations.admit(
					"a1",
					{ key: "hook:1", cause: { kind: "webhook" }, outside: false, input: "{}" },
					6,
				)
			})
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheRun, {})
				yield* page.expect(Locator.text("For Bea")).toExist()
				const sum = page.expect(Locator.text(sums[0] ?? "$0.00 of $0.00"))
				yield* sums.length > 0 ? sum.toExist() : sum.toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		}
	})

	it("shows its person the yes it waits for, its question first, and takes the answer there", async () => {
		// a yes is waited for a day: asked now, or it has expired before the page reads it
		const now = Date.now()
		const { board, layer } = world((made) => {
			started()(made)
			made.automations.yesFor("a1.1", { node: "ask", visit: 1, message: "Post it?" }, now)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRun, {})
			yield* page
				.expect(Locator.text("Answer an automation: \u201cPost it?\u201d", { exact: false }))
				.toExist()
			yield* page.click(button("Approve"))
			assert.strictEqual(
				board.automations.yesFor("a1.1", { node: "ask", visit: 1, message: "Post it?" }, now + 1),
				"approved",
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN in a browser: it said "It waits its turn" in a workspace where its turn never comes
	it("says a waiting run can't start without the agent service, and that it waits its turn with one", async () => {
		for (const [models, said] of [
			[[], "Step 1, Bot, needs the agent service, and this workspace has none."],
			[["sonnet"], "It waits its turn. Its steps show here once it starts."],
		] as const) {
			const { layer } = world(waiting(), models)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheRun, {})
				yield* page.expect(Locator.text(said)).toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		}
	})

	it("says one stopped here is still going on the agent service, until it is stopped there", async () => {
		const { board, layer } = world((made) => {
			waiting()(made)
			made.automations.stop("a1.1", person(BEA, 7), "stop")
			made.automations.leftOnHost("a1.1", "run_1", 8)
		})
		const still = Locator.text("the agent service has not stopped it yet", { exact: false })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRun, {})
			yield* page.expect(still).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		board.automations.stoppedOnHost("run_1")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRun, {})
			yield* page.expect(Locator.text("Stopped", { exact: false })).toExist()
			yield* page.expect(still).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says which step a run was filtered out at", async () => {
		const { layer } = world((made) => {
			started()(made)
			made.automations.ended("a1.1", "done", 0, 9, undefined, undefined, undefined, "post")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRun, {})
			yield* page.expect(Locator.text("Filtered out at step 2, Post")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("runs the same delivery again", async () => {
		const { board, layer } = world((made) => {
			started()(made)
			made.automations.ended("a1.1", "done", 0, 9)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRun, {})
			yield* page.click(button("Run again from the start"))
			assert.strictEqual(board.automations.run("a1.2")?.cause.kind, "webhook")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says why a run kira ran itself failed, in its own words and not under Details", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Set it" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft(
				"a1",
				0,
				{
					...hooked,
					trigger: { kind: "manual" },
					start: "set_it",
					steps: {
						set_it: {
							kind: "act",
							command: "IssueFile",
							input: { title: "After" },
							next: null,
						},
					},
				},
				person(BEA, 4),
				"d1",
			)
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.runNow("a1", person(BEA, 6), "k1")
			made.automations.startedHere("a1.1", 7)
			made.automations.ended("a1.1", "failed", 0, 9, undefined, undefined, "set_it: No such issue.")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRun, {})
			yield* page.expect(Locator.text("Failed at Set it. No such issue.")).toExist()
			yield* page.expect(Locator.text("Details")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says an old run's steps are no longer kept, and offers it from the start, not a retry", async () => {
		const { layer } = world((made, sql) => {
			waiting()(made)
			made.automations.startedHere("a1.1", 7)
			made.automations.ended("a1.1", "failed", 0, 9, undefined, undefined, "post: It said no.")
			// so many have run since that this one is not among those kept whole
			sql.run("UPDATE automations SET runs = 600 WHERE id = 'a1'")
			made.automations.history.tend(STEPS_FOR + 10)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRun, {})
			yield* page.expect(Locator.text("The steps of this run are no longer kept.")).toExist()
			yield* page.expect(Locator.text("It said no.", { exact: false })).toExist()
			yield* page.expect(button("Run again from the start")).toExist()
			yield* page.expect(button("Retry the failed step")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says beside Retry that a loop's web requests are sent again, only when it has one", async () => {
		const failedRun = (each: Definition["steps"][string]) =>
			world((made) => {
				made.bots.connect(BOT, "Claude", person(BEA, 2))
				made.automations.create({ id: "a1", title: "Tell them" }, person(BEA, 3), "a1")
				const steps: Definition["steps"] = {
					tell: { kind: "loop", items: "{{trigger.body.list}}", max: 5, each: "one", next: null },
					one: each,
				}
				const draft = { ...hooked, start: "tell", steps }
				const saved = made.automations.saveDraft("a1", 0, draft, person(BEA, 4), "d1")
				made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
				made.automations.runNow("a1", person(BEA, 6), "k1")
				made.automations.startedHere("a1.1", 7)
				made.automations.ended("a1.1", "failed", 0, 9, undefined, undefined, "tell: no")
			}).layer
		const note = Locator.text("sends all of that loop's requests again", { exact: false })
		const url = "https://example.com/hook"
		for (const [each, says] of [
			[{ kind: "web", method: "POST", url, next: null }, true],
			[{ kind: "act", command: "IssueFile", input: { title: "x" }, next: null }, false],
		] as const) {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheRun, {})
				yield* page.expect(button("Retry the failed step")).toExist()
				yield* says ? page.expect(note).toExist() : page.expect(note).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(failedRun(each)), Effect.runPromise)
		}
	})

	it("runs it again with changes, saying in the dialog what is wrong with them", async () => {
		const { board, layer } = world((made) => {
			started()(made)
			made.automations.ended("a1.1", "failed", 0, 9, undefined, undefined, "post: no")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRun, {})
			yield* page.expect(button("Retry the failed step")).toExist()
			yield* page.click(button("Run again with changes"))
			const field = HtmlLocator.label("What to start it with")
			yield* page.type(field, "{title:")
			yield* page.click(button("Run it"))
			yield* page.expect(Locator.text("That isn't JSON", { exact: false })).toExist()
			assert.isUndefined(board.automations.run("a1.2"))
			yield* page.type(field, JSON.stringify({ title: "Crash on open", token: SECRET_SHOWN }))
			yield* page.click(button("Run it"))
			const read = board.automations.runRead("a1.2").started
			assert.deepStrictEqual(read.kind === "input" && JSON.parse(read.words), {
				title: "Crash on open",
				token: SECRET_SHOWN,
			})
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// The reference's run history shows a running run as it goes: the steps of a run going are read
	// from the host again while it goes, so a step the host finishes shows by itself
	it("reads a going run's steps again, so a finished step shows", async () => {
		const held: Array<{ step: string; failed: string | null; output: string | null }> = []
		const { layer } = world(started(), [], undefined, null, [], () => held)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRun, {})
			// SEEN: for about 30 seconds a new run said only "No step has run yet."
			yield* page.expect(Locator.text(`Starting… It began at ${beganAt(7)}.`)).toExist()
			held.push({ step: "list_issues", failed: null, output: "KIR-2 is the only issue." })
			yield* TestClock.adjust("5 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("KIR-2 is the only issue.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("is read whole by anyone, who may stop it too", async () => {
		const held = [{ step: "summarize", failed: null, output: "What the step gave back." }]
		const { layer } = world(started(BEN, REX), [], undefined, null, [], () => held)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRun, {})
			yield* page.expect(Locator.text("Crash on save", { exact: false })).toExist()
			yield* page.expect(Locator.text("What the step gave back.", { exact: false })).toExist()
			yield* page.expect(button("Stop")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("private case review prototype", () => {
	const read = (reader: string, allowed: boolean, title: unknown, example: unknown) => {
		if (reader !== BEA || !allowed) {
			throw new Error("Case unavailable")
		}
		if (title !== "Synthetic") {
			throw new Error("Review the synthetic title")
		}
		if (example !== "KIR-12" && example !== null) {
			throw new Error("Replace the file example")
		}
		return {
			input: { title },
			examples: [{ step: "file", result: example === null ? {} : { issue: { key: example } } }],
		}
	}
	const report = (
		name: string,
		expected: string,
		result: { readonly draft: number; readonly revision: number; readonly branch: string },
		draft: number,
		revision: number,
		condition: boolean,
	) => {
		if (!condition) {
			return "Condition check is missing"
		}
		if (draft !== result.draft || revision !== result.revision) {
			return "Run this case again"
		}
		return (
			name +
			" · Draft " +
			draft +
			" · check visit 1 · Expected " +
			expected +
			", got " +
			result.branch +
			(expected === result.branch ? " · Passed" : " · Mismatch")
		)
	}
	it("keeps the first decision visible and invalidates both kinds of stale result", () => {
		const filed = { draft: 1, revision: 1, branch: "rule 1" }
		const missing = { ...filed, branch: "default" }
		assert.strictEqual(
			report("Filed", "rule 1", filed, 1, 1, true),
			"Filed · Draft 1 · check visit 1 · Expected rule 1, got rule 1 · Passed",
		)
		assert.include(
			report("Missing", "default", missing, 1, 1, true),
			"default, got default · Passed",
		)
		assert.include(
			report("Filed", "rule 1", { ...missing, draft: 2 }, 2, 1, true),
			"rule 1, got default · Mismatch",
		)
		assert.strictEqual(report("Filed", "rule 1", filed, 2, 1, true), "Run this case again")
		assert.strictEqual(report("Filed", "rule 1", filed, 1, 2, true), "Run this case again")
		assert.strictEqual(report("Filed", "rule 1", filed, 1, 1, false), "Condition check is missing")
	})
	it("reconstructs only the reviewed fields and refuses another reader or lost access", () => {
		const raw = { ...delivered, title: "Synthetic", key: "KIR-12" }
		const kept = read(BEA, true, raw.title, raw.key)
		assert.notInclude(JSON.stringify(kept), raw.token)
		assert.deepStrictEqual(read(BEA, true, raw.title, null).examples, [
			{ step: "file", result: {} },
		])
		assert.throws(() => read(BEN, true, raw.title, null), "Case unavailable")
		assert.throws(() => read(BEA, false, raw.title, null), "Case unavailable")
		assert.throws(() => read(BEA, true, raw.title, raw), "Replace the file example")
	})
})

it("says the automation is gone, with a way back, where a run's address names none", async () => {
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(TheRun, {})
		yield* page.expect(Locator.text("There's no such automation")).toExist()
		yield* page.expect(HtmlLocator.role("link", { name: "Go to Automations" })).toExist()
	}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
})

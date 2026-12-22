import { Refused } from "@kira/board/Refused"
import { GroupChangesOf } from "../src/Kira.ts"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AutomationRunPage } from "../src/AutomationRunPage.ts"
import { Changes } from "../src/bots/Changes.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN 2026-12-19 (KIR-1175): a run's "See or undo what it changed" opened a Bots page, and once its
// last change was undone the page forgot which run it was ("What a run changed").

const BOT = `agent_${"c".repeat(32)}`

/** The run's page, or what it changed, inside what the shell gives every page. */
const Screen = Html.component({
	name: "Screen",
	props: Schema.Struct({ shows: Schema.Literals(["run", "changes", "import"]) }),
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
							view: () =>
								h.div.children(
									h.props.shows === "run" &&
										AutomationRunPage(h, { key: "run", props: { id: "a1", number: "1" } }),
									h.props.shows === "import" &&
										Changes(h, {
											key: "import",
											props: { shows: { _tag: "Import", id: "missing" } },
										}),
									h.props.shows === "changes" &&
										Changes(h, {
											key: "changes",
											props: { shows: { _tag: "Run", automation: "a1", number: "1" } },
										}),
								),
						}),
				}),
		}),
})

/** Triage's first run, over, which filed one issue as its bot. */
const ranOnce = () =>
	world((made, sql) => {
		made.bots.connect(BOT, "Rex", person(BEA, 2))
		made.automations.create({ id: "a1", title: "Triage" }, person(BEA, 3), "a1")
		const saved = made.automations.saveDraft(
			"a1",
			0,
			{
				trigger: { kind: "manual" },
				start: "look",
				steps: { look: { kind: "agent", prompt: "Look.", next: null } },
				bot: BOT,
				budget: 100,
			},
			person(BEA, 4),
			"d1",
		)
		made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
		const admitted = made.automations.runNow("a1", person(BEA, 6), "r1")
		const run = admitted.outcome === "admitted" ? admitted.run : ""
		assert.strictEqual(run, "a1.1")
		made.issues.file(
			{ id: "i1", title: "Login fails" },
			{ ...made.bots.admit(BEA, BOT, "mcp", 7), run },
			"k1",
		)
		sql.run("UPDATE automation_runs SET started_at = 6, ended_at = 8 WHERE id = ?", run)
	})

describe("what a run of an automation changed", () => {
	it("opens from its run page as a page of Automations, under the automation and the run", async () => {
		const { layer } = ranOnce()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Screen, { shows: "run" })
			yield* page
				.expect(HtmlLocator.role("link", { name: "See or undo what it changed" }))
				.toHaveAttribute("href", "/automation/a1/run/1/changes")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("still names the automation and the run once its last change is undone", async () => {
		const { layer } = ranOnce()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Screen, { shows: "changes" })
			yield* page
				.expect(HtmlLocator.role("link", { name: "Automations" }))
				.toHaveAttribute("href", "/automations")
			yield* page
				.expect(HtmlLocator.role("link", { name: "Triage" }))
				.toHaveAttribute("href", "/automation/a1")
			yield* page
				.expect(HtmlLocator.role("link", { name: "Run 1" }))
				.toHaveAttribute("href", "/automation/a1/run/1")
			yield* page.expect(HtmlLocator.role("link", { name: "Bots" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: /^Undo: / }))
			yield* page.expect(Locator.text("Nothing the run changed still stands.")).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Triage" }))
				.toHaveAttribute("href", "/automation/a1")
			yield* page.expect(HtmlLocator.role("link", { name: "Run 1" })).toExist()
			yield* page.expect(Locator.text("Undo all puts back", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

it.each(["automation", "run", "import"] as const)(
	"recovers from a missing %s without showing Undo",
	async (what) => {
		const { layer } = world((b) => {
			if (what === "run") {
				b.automations.create({ id: "a1", title: "Triage" }, person(BEA, 3), "a1")
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Screen, { shows: what === "import" ? "import" : "changes" })
			yield* page.expect(Locator.text(`There's no such ${what}`)).toExist()
			yield* page
				.expect(
					HtmlLocator.role("link", {
						name: what === "import" ? "Go to Import" : "Go to Automations",
					}),
				)
				.toExist()
			yield* page.expect(HtmlLocator.role("button", { name: /^Undo/u })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	},
)

it("retries unavailable import history and shows a successful empty read", async () => {
	let offline = true
	const group = GroupChangesOf.toLayer(
		Effect.succeed(() =>
			offline
				? Effect.fail(new Refused({ tag: "Unavailable", message: "Offline" }))
				: Effect.succeed([]),
		),
	)
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(Screen, { shows: "import" })
		yield* page.expect(Locator.text("There's no such import")).toBeAbsent()
		offline = false
		yield* page.click(HtmlLocator.role("button", { name: "Try again" }))
		yield* page.expect(Locator.text("Nothing the import brought in still stands.")).toExist()
	}).pipe(Effect.scoped, Effect.provide([world().layer, group]), Effect.runPromise)
})

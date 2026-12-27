import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { UsagePage } from "../src/UsagePage.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { UsageBy } from "@kira/board/Usage"
import { BEA, StageMessage, world } from "./world.ts"

// The Usage page as a person reads it: what is not known is said, never $0, and what ran on
// somebody's own plan has tokens and no price.

const TheUsage = Html.component({
	name: "TheUsage",
	props: Schema.Struct({ by: UsageBy }),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () => UsagePage(h, { key: "usage", props: { period: "30", by: h.props.by } }),
		}),
})

const spent = { input: 12_000, output: 3000, cached: 40_000, model: "openai/gpt-5" }

const used = () =>
	world((board) => {
		const at = Date.now() - 60_000
		const bea = person(BEA, at)
		board.projects.create({ id: "p1", title: "Launch" }, bea, "p1")
		board.projects.edit("p1", "spend_limit", null, 2_000_000, bea, "limit")
		for (const id of ["code_a", "code_b"]) {
			board.code.host({ id, title: "Fix it", prompt: "Fix it", model: "m", project: "p1" }, bea, id)
		}
		board.costs.keep("code_a", [
			{ turn: 1, micros: 1_250_000, unpriced: 0, at, spent },
			{ turn: 2, micros: null, unpriced: 2, at },
		])
		board.costs.ownPlan("code_b", 1, at, { ...spent, model: "own-model" })
	})

const seen = (by: UsageBy, words: ReadonlyArray<string>) =>
	Effect.gen(function* () {
		const page = yield* HtmlPlay.make(TheUsage, { by })
		for (const each of words) {
			yield* page.expect(Locator.text(each)).toExist()
		}
		return page
	})

describe("the usage page", () => {
	it("shows the exact day even when charges are a month apart", async () => {
		const at = Date.now() - 60_000
		const earlier = at - 29 * 86_400_000
		const { layer } = world((board) => {
			board.code.host(
				{ id: "code_a", title: "Sparse", prompt: "Test" },
				person(BEA, earlier),
				"session",
			)
			board.costs.keep("code_a", [
				{ turn: 1, micros: 250_000, unpriced: 0, at: earlier, spent },
				{ turn: 2, micros: 500_000, unpriced: 0, at, spent },
			])
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheUsage, { by: "kind" })
			yield* page.click(HtmlLocator.role("button", { name: "View as table" }))
			for (const date of [earlier, at]) {
				const label = new Intl.DateTimeFormat("en", {
					weekday: "short",
					month: "short",
					day: "numeric",
					year: "numeric",
				}).format(date)
				yield* page.expect(Locator.text(label)).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("adds up what ran, and says what it could not price or count", async () => {
		await seen("kind", [
			"Coding sessions",
			"At least $1.25",
			"2 model requests had no price from the agent service, so it cost more than this.",
			"1 turn ran on people's own plans: their tokens are here, and they cost the workspace nothing.",
		]).pipe(Effect.scoped, Effect.provide(used().layer), Effect.runPromise)
	})

	it("gives a model run on somebody's own plan its tokens and no price", async () => {
		await seen("model", ["own plan", "12K in, 3K out", "40K from cache"]).pipe(
			Effect.scoped,
			Effect.provide(used().layer),
			Effect.runPromise,
		)
	})

	it("links a project to its page, beside the limit set there", async () => {
		await Effect.gen(function* () {
			const page = yield* seen("project", ["$2.00 a session"])
			yield* page
				.expect(HtmlLocator.role("link", { name: /Launch/u }))
				.toHaveAttribute("href", "/project/p1")
		}).pipe(Effect.scoped, Effect.provide(used().layer), Effect.runPromise)
	})
})

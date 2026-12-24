import type { StartBranches } from "@kira/board/MachineArranging"
import type { PullToStart } from "@kira/board/PullRequests"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { TestHost } from "effect/ui/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { PullsToStart } from "../src/Kira.ts"
import { MachineBranches } from "../src/MachineBranches.ts"
import { startChoices } from "../src/StartFromChoices.ts"
import { StartFromPicker } from "../src/StartFromPicker.ts"

const Picked = UiSchema.TaggedEnum({
	Picked: { place: Schema.String, fork: Schema.NullOr(Schema.Boolean) },
})

const pull = (number: number, over: Partial<PullToStart> = {}): PullToStart => ({
	number,
	title: "Make login work",
	author: "bea",
	branch: `fix/${number}`,
	fork: false,
	checks: "passing",
	...over,
})
const NOW = 1_800_000_000_000
const PULLS = [
	pull(12, { checks: "failing" }),
	pull(9, { title: "Speed up search", author: "mallory", fork: true, checks: null }),
]
const BRANCHES = [
	{ name: "release/2.1", at: NOW / 1000 - 7200, here: false },
	{ name: "mine", at: NOW / 1000 - 90_000, here: true },
]

describe("what a start is offered to begin from", () => {
	const offered = (query: string, picked = "") =>
		startChoices({ pulls: PULLS, branches: BRANCHES }, picked, query, NOW).map(
			({ value, label, hint, checked, create }) =>
				[
					create === undefined ? value : `+${value}`,
					label,
					hint ?? "",
					...(checked === true ? ["picked"] : []),
				] as const,
		)

	it("is the project's base, its open pull requests, then its branches, each with what tells it apart", () => {
		assert.deepStrictEqual(offered("", "#9"), [
			["", "Default branch", ""],
			["#12", "#12 Make login work", "bea · checks failing"],
			["#9", "#9 Speed up search", "mallory · fork", "picked"],
			["release/2.1", "release/2.1", "2h ago"],
			["mine", "mine", "only on this machine"],
		])
	})

	it("is found by number, title, author or branch, and a place that is none of them is taken as typed", () => {
		assert.deepStrictEqual(
			offered("mallory").map(([value]) => value),
			["#9", "+mallory"],
		)
		assert.deepStrictEqual(
			offered("fix/12").map(([value]) => value),
			["#12", "+fix/12"],
		)
		// named whole, it is that one and not a second row for it
		assert.deepStrictEqual(
			offered("release/2.1").map(([value]) => value),
			["release/2.1"],
		)
		assert.deepStrictEqual(offered(" #40 "), [["+#40", "#40", ""]])
		// no branch git would take: nothing to press
		assert.deepStrictEqual(offered("two words"), [])
	})
})

/** A form that holds the place picked, and says what it was told of it. */
const Form = Html.component({
	name: "Form",
	props: Schema.Struct({ machine: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({ place: Schema.String, fork: Schema.NullOr(Schema.Boolean) }),
	message: Picked,
}).make({
	init: () => ({ place: "", fork: null }),
	update: { Picked: ($, picked) => $.evolve({ place: picked.place, fork: picked.fork }) },
	view: (h, model) =>
		h.div.children(
			StartFromPicker(h, {
				key: "from",
				props: { project: "p1", machine: h.props.machine, place: model.place },
				onEmit: ({ place, fork }) => Picked.Picked({ place, fork }),
			}),
			h.output.attrs({ "aria-label": "told" }).children(`${model.place} ${String(model.fork)}`),
		),
})

const formOn = (machine: string | null) => HtmlPlay.make(Form, { machine })
type Page = Effect.Success<ReturnType<typeof formOn>>

describe("the picker of where a session starts", () => {
	const button = (words: string) => HtmlLocator.role("button", { name: `Start from: ${words}` })
	const note = HtmlLocator.role("note")
	const told = HtmlLocator.role("status", { name: "told" })
	const search = HtmlLocator.placeholder("Find a branch or a pull request…")
	const row = (name: RegExp) => HtmlLocator.role("menuitem", { name })
	const play = (
		machine: string | null,
		branches: Effect.Effect<StartBranches, string>,
		work: (page: Page) => ReturnType<Page["click"]>,
	) =>
		formOn(machine).pipe(
			Effect.flatMap(work),
			Effect.scoped,
			Effect.provide([
				TestHost.layer(),
				PullsToStart.toLayer(() => Effect.succeed(PULLS)),
				MachineBranches.toLayer(() => branches),
			]),
			Effect.runPromise,
		)
	const LISTED: StartBranches = { _tag: "Listed", branches: BRANCHES, fresh: true }

	it("lists a machine's branches and the project's pull requests, and holds the one chosen", () =>
		play("machine_a", Effect.succeed(LISTED), (page) =>
			Effect.gen(function* () {
				yield* page.click(button("Default branch"))
				yield* page.expect(row(/#12 Make login work/u)).toExist()
				yield* page.expect(note).toBeAbsent()
				yield* page.click(row(/release\/2\.1/u))
				yield* page.expect(button("release/2.1")).toExist()
				yield* page.expect(told).toHaveText("release/2.1 null")
				// a pull request says whether it is a fork's
				yield* page.click(button("release/2.1"))
				yield* page.click(row(/#9 Speed up search/u))
				yield* page.expect(told).toHaveText("#9 true")
			}),
		))

	it("on the agent service says a branch is typed, and takes one", () =>
		play(null, Effect.die("no machine is asked"), (page) =>
			Effect.gen(function* () {
				yield* page.click(button("Default branch"))
				yield* page.expect(note).toHaveText("Type the name of any branch.")
				yield* page.type(search, "hotfix")
				yield* page.click(row(/Start from/u))
				yield* page.expect(told).toHaveText("hotfix null")
			}),
		))

	it("says it is still reading until the machine has answered", () =>
		play("machine_a", Effect.never, (page) =>
			Effect.gen(function* () {
				yield* page.click(button("Default branch"))
				yield* page.expect(note).toHaveText("Reading this machine's branches…")
			}),
		))

	it("says why a machine's branches are not all there, and still takes a typed one", () => {
		const answers: ReadonlyArray<readonly [Effect.Effect<StartBranches, string>, RegExp]> = [
			[Effect.succeed({ _tag: "NoFolder" }), /once the repository is on this machine/u],
			[Effect.succeed({ ...LISTED, fresh: false }), /last heard of/u],
			[Effect.fail("Update the connector"), /couldn't be read/u],
		]
		return Effect.runPromise(
			Effect.forEach(answers, ([branches, words]) =>
				Effect.promise(() =>
					play("machine_a", branches, (page) =>
						Effect.gen(function* () {
							yield* page.click(button("Default branch"))
							yield* page.expect(note).toHaveText(words)
							yield* page.type(search, "elsewhere")
							yield* page.click(row(/Start from/u))
							yield* page.expect(told).toHaveText("elsewhere null")
						}),
					),
				),
			),
		)
	})
})

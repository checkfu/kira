import { person } from "@kira/board/Values"
import type { SessionWork } from "@kira/board/MachineWords"
import type { Turn } from "@kira/board/SessionTurns"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CodeChangesPage } from "../src/CodeChangesPage.ts"
import { SessionPatch } from "../src/CodeRun.ts"
import { PutFilesBack, SessionTurns, TurnBackLook, turnNames, TurnWork } from "../src/CodeTurns.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A machine session's turns on its page of changes. The machine is not here: what it would answer is
// given.

const ADA = "ada@example.com"
const STUDIO = `machine_${"a".repeat(32)}`
const NOW = "c".repeat(40)

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				ToastProvider(h, {
					view: () => CodeChangesPage(h, { key: "page", props: { id: "code_one" } }),
				}),
		}),
})

const workOf = (...paths: ReadonlyArray<string>): SessionWork => ({
	files: paths.map((path) => ({ path, kind: "changed", lines: { added: 1, removed: 0 } })),
	more: 0,
})
const TURNS: ReadonlyArray<Turn> = [
	{ number: 2, at: 2000, why: "turn" },
	{ number: 1, at: 1000, why: "turn" },
]

/** A session on its owner's machine, read by Bea. `asked` is each thing asked of the machine. */
const page = ({
	owner = BEA,
	standing = "idle",
	put = Effect.succeed({ told: true }),
}: {
	owner?: string
	standing?: "idle" | "working"
	put?: Effect.Effect<{ readonly told: boolean }, string>
} = {}) => {
	const asked: Array<string> = []
	const { layer } = world((board) => {
		board.people.invite(ADA, person(BEA, 1))
		board.people.join(ADA, "Ada", person(ADA, 1))
		const who = person(owner, Date.now())
		board.machines.connect({ id: STUDIO, name: "Studio" }, who)
		board.code.start(
			{ id: "code_one", title: "Fix the login", machine: STUDIO, harness: "codex" },
			who,
			"s1",
		)
		board.code.placed("code_one", "t1", who, "p1")
		board.code.told("code_one", standing, who, Date.now())
		board.code.housed(
			"code_one",
			{ _tag: "Worktree", path: "/w/one", branch: "kira/one", base: "0123abc" },
			who,
		)
		board.code.worked("code_one", workOf("src/login.ts", "src/new.ts"), who)
	})
	const heard = <A>(words: string, answer: A) =>
		Effect.sync(() => {
			asked.push(words)
			return answer
		})
	const layers = Layer.mergeAll(
		layer,
		SessionTurns.toLayer(Effect.succeed(() => heard("turns", { turns: TURNS }))),
		TurnWork.toLayer(
			Effect.succeed(({ turn }: { readonly turn: number }) =>
				heard(`turn ${turn}`, { turn, work: workOf(`src/turn${turn}.ts`) }),
			),
		),
		TurnBackLook.toLayer(
			Effect.succeed(({ turn }: { readonly turn: number }) =>
				heard(`back ${turn}`, { work: workOf("src/login.ts"), now: NOW }),
			),
		),
		PutFilesBack.toLayer(
			Effect.succeed(({ turn, now }: { readonly turn: number; readonly now: string }) =>
				Effect.andThen(heard(`put ${turn} ${now}`, null), put),
			),
		),
		SessionPatch.toLayer(
			Effect.succeed(
				({ path, turn }: { readonly path: string; readonly turn?: number | undefined }) =>
					Effect.succeed({
						path,
						...(turn === undefined ? {} : { turn }),
						patch: {
							_tag: "Shown" as const,
							before: "old\n",
							after: `${path} in ${turn ?? "all"}\n`,
						},
					}),
			),
		),
	)
	return { asked, layers }
}

const button = (name: string | RegExp) => HtmlLocator.role("button", { name })
const change = (path: string) => HtmlLocator.role("region", { name: `The change to ${path}` })
const dialog = HtmlLocator.role("dialog")
const pick = <Model, Msg, Events, Props>(
	play: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
	name: RegExp,
) =>
	Effect.gen(function* () {
		yield* play.click(button("All changes"))
		yield* TestHost.settle
		yield* play.click(HtmlLocator.role("menuitemradio", { name }))
		yield* TestHost.settle
	})

describe("a machine session's turns on its changes", () => {
	it("shows what the picked turn alone changed, with no comments on it", async () => {
		const { layers } = page()
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* play.expect(change("src/login.ts")).toHaveText(/src\/login\.ts in all/u)
			yield* play.expect(button("Comment on line 1")).toExist()
			yield* pick(play, /^Last turn/u)
			yield* play.expect(change("src/turn2.ts")).toHaveText(/src\/turn2\.ts in 2/u)
			yield* play.expect(change("src/login.ts")).toBeAbsent()
			yield* play.expect(button("Comment on line 1")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("puts files back once its owner has seen which, at the state they saw", async () => {
		const { asked, layers } = page()
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* pick(play, /^Turn at/u)
			assert.notInclude(asked, "back 1")
			yield* play.click(button("Put files back to before this turn"))
			yield* TestHost.settle
			yield* play.expect(dialog).toHaveText(/1 file changes on your machine.*src\/login\.ts/u)
			assert.isFalse(asked.some((each) => each.startsWith("put")))
			yield* play.click(Locator.inside(dialog, button("Put files back")))
			yield* TestHost.settle
			assert.include(asked, `put 1 ${NOW}`)
			yield* play.expect(button("All changes")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("says why they were not put back, and holds the press while its agent works", async () => {
		const why = "The files changed since you looked, so nothing was done."
		const refused = page({ put: Effect.fail(why) })
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* pick(play, /^Last turn/u)
			yield* play.click(button("Put files back to before this turn"))
			yield* TestHost.settle
			yield* play.click(Locator.inside(dialog, button("Put files back")))
			yield* TestHost.settle
			yield* play.expect(Locator.text(why)).toExist()
			yield* play.expect(change("src/turn2.ts")).toExist()
		}).pipe(Effect.scoped, Effect.provide(refused.layers), Effect.runPromise)

		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* pick(play, /^This turn/u)
			yield* play.expect(button("Put files back to before this turn")).toBeDisabled()
		}).pipe(Effect.scoped, Effect.provide(page({ standing: "working" }).layers), Effect.runPromise)
	})

	it("asks nothing of a machine that is somebody else's", async () => {
		const { asked, layers } = page({ owner: ADA })
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* play.expect(button("All changes")).toBeAbsent()
			assert.deepStrictEqual(asked, [])
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("names the last turn, and a moment files were put back, apart from the others", () => {
		const turns = [{ number: 3, at: 3000, why: "put_back" as const }, ...TURNS]
		const names = turnNames(turns, false).map(({ name }) => name.split(",")[0])
		assert.deepStrictEqual(names.slice(0, 2), ["Since files were put back", "Last turn"])
		assert.match(names[2] ?? "", /^Turn at/u)
	})
})

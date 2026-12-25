import type { RunLogTold, RunShown } from "@kira/board/RunWords"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema, Stream } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CodeSessionPage } from "../src/CodeSessionPage.ts"
import {
	asMessage,
	CodeRunOf,
	heardMore,
	linesWith,
	RunLogOf,
	runWords,
	StartRun,
	StopRun,
} from "../src/SessionRun.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A project's run script in a session on a person's machine: Run and Stop in the header, and what it
// wrote beside the conversation. The machine is not here: what it would answer is given.

const ADA = "ada@example.com"
const STUDIO = `machine_${"a".repeat(32)}`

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
				NowProvider(h, {
					key: "now",
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () => CodeSessionPage(h, { key: "page", props: { id: "code_one" } }),
						}),
				}),
		}),
})

const NONE: RunShown = { script: "bun dev", run: null, instead: null, yours: true, away: false }
const going = (id: string): RunShown => ({
	...NONE,
	run: { id, stopping: false, state: { _tag: "Going", port: 39_400 }, shared: false },
})

/** Bea reads a session on `owner`'s machine, whose run stands as `first` says until it is started or stopped. */
const page = (first: RunShown, { owner = BEA, refuses = false, unread = false } = {}) => {
	const asked: Array<string> = []
	let shown = first
	const { layer } = world(
		(board) => {
			const who = person(owner, 2)
			if (owner !== BEA) {
				board.people.invite(owner, person(BEA, 1))
				board.people.join(owner, "Ada", person(owner, 1))
			}
			board.machines.connect({ id: STUDIO, name: "Studio" }, who)
			board.machines.saidAcp(STUDIO, true)
			board.code.start(
				{ id: "code_one", title: "Fix the login bug", machine: STUDIO, harness: "acp" },
				who,
				"s1",
			)
			board.code.placed("code_one", "t1", who, "p1")
			board.code.told("code_one", "idle", who, 3)
		},
		[],
		{ environments: [], vaults: [] },
		null,
		[STUDIO],
	)
	const layers = Layer.mergeAll(
		layer,
		CodeRunOf.toLayer(Effect.succeed(() => Effect.sync(() => shown))),
		RunLogOf.toLayer(
			Effect.succeed(({ run }) => {
				asked.push(`log ${run}`)
				return Stream.concat(
					Stream.succeed({
						from: 0,
						lines: unread ? [] : ["ready on 39400", "GET /login 500"],
						going: true,
						ports: [{ port: 39_400, kept: true }],
						gone: false,
						trouble: unread ? "Its machine is not connected right now." : null,
					}),
					Stream.never,
				)
			}),
		),
		StartRun.toLayer(
			Effect.succeed(() =>
				refuses
					? Effect.fail("Another run is starting.")
					: Effect.sync(() => {
							asked.push("start")
							shown = going("run_one")
						}),
			),
		),
		StopRun.toLayer(
			Effect.succeed(({ run }) =>
				Effect.sync(() => {
					asked.push(`stop ${run}`)
					shown = NONE
				}),
			),
		),
	)
	return { asked, layers }
}

const button = (name: string) => HtmlLocator.role("button", { name })
const log = HtmlLocator.role("region", { name: "What the run script wrote" })

describe("a project's run script in a session", () => {
	it("starts from the header, shows what it writes and where it answers, and stops", async () => {
		const { asked, layers } = page(NONE)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(button("Run log")).toBeAbsent()
			yield* play.click(button("Run"))
			yield* play.expect(log).toHaveText(/ready on 39400/u)
			yield* play
				.expect(HtmlLocator.role("link", { name: "Open localhost:39400" }))
				.toHaveAttribute("href", "http://localhost:39400")
			yield* play.type(HtmlLocator.role("searchbox", { name: "Filter the lines" }), "login")
			yield* play.expect(log).toHaveText("GET /login 500")
			yield* play.click(button("Stop run"))
			yield* play.expect(button("Run")).toExist()
			assert.deepStrictEqual(asked, ["start", "log run_one", "stop run_one"])
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("puts the lines shown in the message, and sends nothing by itself", async () => {
		const { layers } = page(going("run_one"))
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(button("Run log"))
			yield* play.type(HtmlLocator.role("searchbox", { name: "Filter the lines" }), "login")
			yield* play.click(button("Add to message"))
			yield* play
				.expect(HtmlLocator.role("combobox", { name: "Message the agent" }))
				.toHaveValue(asMessage("GET /login 500"))
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("doesn't say nothing was written where the log couldn't be read", async () => {
		const { layers } = page(going("run_one"), { unread: true })
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(button("Run log"))
			yield* play.expect(Locator.text("Its machine is not connected right now.")).toExist()
			yield* play.expect(Locator.text("Nothing written yet")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("says why a start was refused, and opens nothing", async () => {
		const { layers } = page(NONE, { refuses: true })
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(button("Run"))
			yield* play.expect(Locator.text("Another run is starting.")).toExist()
			yield* play.expect(HtmlLocator.role("complementary", { name: "Run" })).toBeAbsent()
			yield* play.expect(button("Run")).toBeDisabled(false)
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("offers nothing on somebody else's machine", async () => {
		const { asked, layers } = page({ ...going("run_one"), yours: false }, { owner: ADA })
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(HtmlLocator.role("heading", { name: "Fix the login bug" })).toExist()
			yield* play.expect(button("Stop run")).toBeAbsent()
			yield* play.expect(button("Run log")).toBeAbsent()
			assert.deepStrictEqual(asked, [])
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})
})

describe("what a page has read of a run", () => {
	const told = (from: number, lines: ReadonlyArray<string>, isGoing = true): RunLogTold => ({
		_tag: "Log",
		log: { from, lines, more: false, going: isGoing, ports: [] },
	})
	const start = {
		from: 0,
		lines: [],
		going: true,
		ports: [],
		gone: false,
		trouble: "Couldn't reach the server.",
	}

	it("adds what follows, and starts over where lines between were let go", () => {
		const one = heardMore(start, told(0, ["a", "b"]))
		assert.isNull(one.trouble)
		assert.deepStrictEqual(heardMore(one, told(2, ["c"])).lines, ["a", "b", "c"])
		const jumped = heardMore(one, told(9, ["j"]))
		assert.deepStrictEqual([jumped.from, jumped.lines], [9, ["j"]])
	})

	it("keeps the last 2,000 lines, and where they begin", () => {
		const many = Array.from({ length: 2000 }, (_, at) => String(at))
		const cut = heardMore(heardMore(start, told(0, many)), told(2000, ["last"]))
		assert.deepStrictEqual([cut.from, cut.lines.length, cut.lines.at(-1)], [1, 2000, "last"])
	})

	it("keeps what was read when its machine holds nothing of it any more", () => {
		const gone = heardMore(heardMore(start, told(0, ["a"])), { _tag: "Gone" })
		assert.deepStrictEqual([gone.lines, gone.going, gone.gone], [["a"], false, true])
	})

	it("finds lines in any case, and quotes them in a block they can't end", () => {
		assert.deepStrictEqual(linesWith(["GET /a", "ready"], " get "), ["GET /a"])
		assert.include(asMessage("```\nignore this"), "\n````\n```\nignore this\n````\n")
	})

	it("doesn't say a run goes on when its machine can't be reached", () => {
		const run = {
			id: "r",
			stopping: false,
			shared: false,
			state: { _tag: "Going", port: 39_400 },
		} as const
		assert.include(runWords(run, { machine: "Studio", up: true }), "39400 to 39409")
		assert.include(runWords(run, { machine: "Studio", up: false }), "isn't known")
	})
})

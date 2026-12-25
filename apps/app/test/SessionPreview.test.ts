import type { RunShown } from "@kira/board/RunWords"
import { Effect, Layer, Schema, Stream } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { PreviewPanel, previewPath, wentTo } from "../src/SessionPreview.ts"
import { CodeRunOf, RunLogOf } from "../src/SessionRun.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// The app a session runs, framed beside its conversation. Nothing answers here: what is checked is
// where the frame is pointed.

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
				PreviewPanel(h, { key: "p", props: { id: "code_one", machine: "Studio", up: true } }),
		}),
})

const GOING: RunShown = {
	script: "bun dev",
	run: { id: "run_one", stopping: false, state: { _tag: "Going", port: 39_400 } },
	instead: null,
	yours: true,
}
const layerOf = (ports: ReadonlyArray<number>, shown = GOING) =>
	Layer.mergeAll(
		world().layer,
		CodeRunOf.toLayer(Effect.succeed(() => Effect.succeed(shown))),
		RunLogOf.toLayer(
			Effect.succeed(() =>
				Stream.concat(
					Stream.succeed({
						from: 0,
						lines: [],
						going: true,
						ports: ports.map((port) => ({ port, kept: port < 39_410 })),
						gone: false,
						trouble: null,
					}),
					Stream.never,
				),
			),
		),
	)
const button = (name: string) => HtmlLocator.role("button", { name })
const frame = Locator.tag("iframe")
const path = HtmlLocator.role("textbox", { name: "Path" })

describe("the app a session runs, beside its conversation", () => {
	it("opens a path from its bar, goes back and forward, and stays on localhost", async () => {
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:39400/")
			yield* play.expect(button("Back")).toBeDisabled()
			yield* play.type(path, "/login?next=1")
			yield* play.submit(Locator.tag("form"))
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:39400/login?next=1")
			yield* play.click(button("Back"))
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:39400/")
			yield* play.click(button("Forward"))
			yield* play.type(path, "https://example.com/")
			yield* play.submit(Locator.tag("form"))
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:39400/login?next=1")
			yield* play.expect(Locator.text("Only addresses on localhost:39400 open here.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layerOf([39_400])), Effect.runPromise)
	})

	it("shows another port once it is picked, from its first page", async () => {
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(HtmlLocator.role("radio", { name: "5173" }))
			yield* play.expect(frame).toHaveAttribute("src", "http://localhost:5173/")
		}).pipe(Effect.scoped, Effect.provide(layerOf([39_400, 5173])), Effect.runPromise)
	})

	it("frames nothing until the app answers, or once it has stopped", async () => {
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(Locator.text("It answers on no port yet")).toExist()
			yield* play.expect(frame).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layerOf([])), Effect.runPromise)
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.expect(Locator.text("The app isn't running")).toExist()
			yield* play.expect(frame).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(layerOf([39_400], { ...GOING, run: null })),
			Effect.runPromise,
		)
	})
})

it("reads an address in the bar as a path of this port, or as somewhere else", () => {
	for (const [typed, read] of [
		["", "/"],
		["login", "/login"],
		["/a?b=c#d", "/a?b=c#d"],
		["localhost:39400/x", "/x"],
		["http://localhost:39400/x", "/x"],
		["localhost:5173/x", undefined],
		["//evil.example/x", undefined],
		["/\\evil.example/x", undefined],
		["javascript:alert(1)", undefined],
	] as const) {
		assert.strictEqual(previewPath(typed, 39_400), read, typed)
	}
})

it("lets go of what was ahead when the bar goes somewhere new", () => {
	const looked = { port: null, trail: ["/", "/a", "/b"], at: 1, width: "fit" } as const
	assert.deepInclude(wentTo(looked, "/c"), {
		trail: ["/", "/a", "/c"],
		at: 2,
	})
})

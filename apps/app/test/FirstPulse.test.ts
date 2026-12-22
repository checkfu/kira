import { person } from "@kira/board/Values"
import { Effect, Layer, Option, Queue, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, it } from "vitest"
import { LabelsOf } from "../src/Kira.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { Pulses } from "../src/PulseLine.ts"
import { BEA, world } from "./world.ts"

const Stage = Html.component({
	name: "FirstPulse",
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: { labels: { query: LabelsOf, args: () => ({ archived: false }) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.main.children(
			LiveIssues(h, { key: "live" }),
			...Option.getOrElse(AsyncResult.value(h.queries.labels), () => []).map((label) =>
				h.p.key(label.id).children(label.name),
			),
		),
})

it("reads an edit between initial rendering and the first pulse once", async () => {
	const { board, layer } = world((made) => {
		made.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 1), "bug")
	})

	await Effect.gen(function* () {
		const revisions = yield* Queue.unbounded<number>()
		let reads = 0
		const labels = LabelsOf.toLayer(
			Effect.succeed(() =>
				Effect.sync(() => {
					reads++
					return board.labels.list(false)
				}),
			),
		)
		const line = Layer.succeed(Pulses, Stream.fromQueue(revisions).pipe(Stream.changes))
		yield* Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("Bug")).toExist()
			yield* TestClock.adjust("1 second")
			assert.strictEqual(reads, 1)
			board.labels.create({ id: "l_perf", name: "Perf", color: "blue" }, person(BEA, 2), "perf")
			const pulse = Effect.fnUntraced(function* (revision: number) {
				yield* Queue.offer(revisions, revision)
				yield* TestHost.settle
				// Wake the buffered stream before advancing through the pacing delay.
				yield* TestClock.adjust("1 millis")
				yield* TestHost.settle
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
			})
			yield* pulse(2)
			yield* page.expect(Locator.text("Perf")).toExist()
			yield* pulse(2)
			assert.strictEqual(reads, 2)
			yield* pulse(3)
			assert.strictEqual(reads, 3)
		}).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(layer, labels, line, TestClock.layer())))
	}).pipe(Effect.runPromise)
})

import { person } from "@kira/board/Values"
import { Context, Effect, Layer, Option } from "effect"
import { TestClock } from "effect/testing"
import { AsyncResult } from "effect/reactivity"
import { Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { readdirSync, readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"
import { ChannelPages, Issues, kiraOver, LabelsOf } from "../src/Kira.ts"
import { KiraClient } from "../src/kira/Client.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { BEA, world } from "./world.ts"

// A page reads again what a change moved, and nothing else. What it reads is named by the calls each
// query is made of, so a call left out of its query's list would keep showing an old answer.

const HERE = new URL("../src/kira/", import.meta.url)

/** Every class of these files, with the calls to the board its text makes. */
const callsOf = (source: string) =>
	new Map(
		[
			...source.matchAll(
				/class (\w+) extends[\s\S]*?(?=\n(?:export )?(?:class|const|interface|type) |$)/gu,
			),
		].map(
			([text, name]) =>
				[
					name,
					[...text.matchAll(/\btag: "(\w+)"|\bclient\s*\.(\w+)\(/gu)]
						.map(([, tag, call]) => tag ?? call ?? "")
						.toSorted(),
				] as const,
		),
	)

describe("what a refresh reads again", () => {
	it("names every call each query makes", () => {
		const files = readdirSync(HERE).map((name) => readFileSync(new URL(name, HERE), "utf8"))
		const calls = new Map(files.flatMap((source) => [...callsOf(source)]))
		const listed = files.flatMap((source) =>
			[...source.matchAll(/\brefreshed\(\s*(\w+),([^)]*)\)/gu)].map(([, query, names]) => ({
				query: query ?? "",
				names: [...(names ?? "").matchAll(/"(\w+)"/gu)].map(([, name]) => name ?? "").toSorted(),
			})),
		)
		assert.isAbove(listed.length, 100)
		assert.deepStrictEqual(
			listed.filter(({ query, names }) => names.join() !== [...new Set(calls.get(query))].join()),
			[],
		)
	})

	const Stage = Html.component({
		name: "Screens",
		model: Schema.Struct({}),
		message: Schema.Never,
		queries: {
			issues: { query: Issues, args: () => ({ filter: {} }) },
			labels: { query: LabelsOf, args: () => ({ archived: false }) },
			said: {
				query: ChannelPages,
				args: () => ({ id: "c", from: { _tag: "Newest" as const }, way: "older" as const }),
			},
		},
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			h.main.children(
				LiveIssues(h, { key: "live" }),
				...Option.match(AsyncResult.value(h.queries.labels), {
					onNone: () => [],
					onSome: (labels) => labels.map((label) => h.p.key(label.id).children(label.name)),
				}),
			),
	})

	it("is what each kind of change moved, and everything once a minute", async () => {
		const { board, layer, pulse } = world((made) => {
			made.labels.create({ id: "l", name: "Bug", color: "red" }, person(BEA, 1), "l")
			made.issues.file({ id: "t", title: "Fix" }, person(BEA, 2), "t")
			made.channels.create({ id: "c", title: "general" }, person(BEA, 3), "c")
		})
		const asked: Array<string> = []
		const counted = kiraOver(
			Layer.effect(
				KiraClient,
				Effect.map(
					Effect.service(KiraClient),
					(client) =>
						new Proxy(client, {
							get: (all, name, self) => {
								const call = Reflect.get(all, name, self)
								return typeof call === "function"
									? (...given: ReadonlyArray<unknown>) => {
											asked.push(String(name))
											return Reflect.apply(call, all, given)
										}
									: call
							},
						}),
				),
			),
		).pipe(Layer.provideMerge(layer))
		await Effect.gen(function* () {
			yield* HtmlPlay.make(Stage, {})
			const after = Effect.fnUntraced(function* (change: () => void, wait = "2 seconds" as const) {
				change()
				asked.length = 0
				yield* pulse
				yield* TestHost.settle
				// wakes the buffered stream before the pacing delay (FirstPulse.test.ts)
				yield* TestClock.adjust("1 millis")
				yield* TestHost.settle
				yield* TestClock.adjust(wait)
				yield* TestHost.settle
				console.log("ASKED", asked.join())
				return [...new Set(asked)].toSorted()
			})
			const all = ["ChannelPage", "IssueList", "LabelList"]
			// the first since the page opened may stand for changes before it
			yield* after(() => board.issues.edit("t", "title", "Fix", "Fix 1", person(BEA, 4), "1"))
			assert.deepStrictEqual(
				yield* after(() => board.issues.edit("t", "title", "Fix 1", "Fix 2", person(BEA, 5), "2")),
				["IssueList"],
			)
			assert.deepStrictEqual(
				yield* after(() =>
					board.messages.post(
						{ id: "m", homeType: "channel", home: "c", body: "Hi" },
						person(BEA, 6),
						"m",
					),
				),
				["ChannelPage"],
			)
			assert.deepStrictEqual(
				yield* after(() => board.labels.edit("l", "name", "Bug", "Fault", person(BEA, 7), "l1")),
				["IssueList", "LabelList"],
			)
			assert.deepStrictEqual(yield* after(() => board.beat()), all)
			yield* TestClock.adjust("1 minute")
			assert.deepStrictEqual(
				yield* after(() => board.issues.edit("t", "title", "Fix 2", "Fix 3", person(BEA, 8), "3")),
				all,
			)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.mergeAll(counted, TestClock.layer())),
			Effect.runPromise,
		)
	})
})

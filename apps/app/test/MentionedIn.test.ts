import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { MentionedIn } from "../src/MentionedIn.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The docs that name an issue, on a real board in memory.

const stage = (number: number) =>
	Html.component({
		name: "TheMentions",
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) => MentionedIn(h, { key: "mentioned", props: { number } }),
	})

const seeded = () =>
	world((board) => {
		const make = (id: string, title: string, text: string) =>
			board.docs.create({ id, title, text }, person(BEA, 2), `make:${id}`)
		make("doc_a", "Plan", "[the issue](/issue/KIR-12)\n")
		make("doc_b", "Notes", "After KIR-12 comes KIR-120.\n")
		make("doc_c", "Later", "Only KIR-120.\n")
	})

const section = HtmlLocator.role("region", { name: "Mentioned in" })

describe("the docs that mention an issue", () => {
	it("links each doc that names the issue's key, and not one that names a longer number", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(12), {})
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.role("link", { name: "Plan" }))
				.toHaveAttribute("href", "/doc/doc_a")
			yield* page.expect(HtmlLocator.role("link", { name: "Notes" })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Later" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("is not there when no doc names the issue", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(7), {})
			yield* TestHost.settle
			yield* page.expect(section).toBeAbsent()
			yield* page.expect(HtmlLocator.role("heading", { name: "Mentioned in" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

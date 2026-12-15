import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { DocBacklinks, MentionedIn } from "../src/MentionedIn.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The docs that name an issue, and the issues, docs and messages that link to a doc, on a real
// board in memory.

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

const docStage = (id: string) =>
	Html.component({
		name: "TheDocMentions",
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) => DocBacklinks(h, { key: "mentioned", props: { id } }),
	})

const linked = () =>
	world((board) => {
		const make = (id: string, title: string, text: string) =>
			board.docs.create({ id, title, text }, person(BEA, 2), `make:${id}`)
		make("plan", "Plan", "The plan.\n")
		make("notes", "Notes", "See [@Plan](/doc/plan).\n")
		make("alone", "Alone", "Nothing links here.\n")
		board.issues.file(
			{ id: "i1", title: "Ship it", description: "Per [@Plan](/doc/plan)." },
			person(BEA, 3),
			"i1",
		)
		board.channels.create({ id: "general", title: "general" }, person(BEA, 4), "c0")
		board.messages.post(
			{ id: "said1", homeType: "channel", home: "general", body: "Read /doc/plan first" },
			person(BEA, 5),
			"m1",
		)
	})

describe("where a doc is mentioned", () => {
	it("links the issue, the doc and the message that link to it", async () => {
		const { layer } = linked()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(docStage("plan"), {})
			yield* TestHost.settle
			// the count stands alone until it is pressed
			yield* page.expect(section).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "3 backlinks" }))
			yield* page.expect(HtmlLocator.role("heading", { name: "Mentioned in" })).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: /Ship it/u }).pipe(Locator.inside(section)))
				.toHaveAttribute("href", "/issue/KIR-1/ship-it")
			yield* page
				.expect(HtmlLocator.role("link", { name: "Notes" }).pipe(Locator.inside(section)))
				.toHaveAttribute("href", "/doc/notes")
			yield* page
				.expect(
					HtmlLocator.role("link", { name: /Read \/doc\/plan first/u }).pipe(
						Locator.inside(section),
					),
				)
				.toHaveAttribute("href", "/chat/general?thread=said1#message-said1")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("is not there when nothing links to the doc", async () => {
		const { layer } = linked()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(docStage("alone"), {})
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button")).toBeAbsent()
			yield* page.expect(section).toBeAbsent()
			yield* page.expect(HtmlLocator.role("heading", { name: "Mentioned in" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

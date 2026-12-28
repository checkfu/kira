import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { DocBacklinks, MentionedIn } from "../src/MentionedIn.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The docs that name an issue, and the issues, docs and messages that link to a doc, on a real
// board in memory.

const stage = (number: number, id = "issue_none") =>
	Html.component({
		name: "TheMentions",
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) => MentionedIn(h, { key: "mentioned", props: { id, number } }),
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
			yield* page
				.expect(HtmlLocator.role("link", { name: "Plan" }))
				.toHaveAttribute("href", "/doc/doc_a")
			yield* page.expect(HtmlLocator.role("link", { name: "Notes" })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Later" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// KIR-1058: a doc kept on the issue is in its Docs already
	it("leaves out a doc kept on the issue itself", async () => {
		const { board, layer } = world((made) => {
			made.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "i")
		})
		const number = board.issues.get("issue_a")?.number ?? 0
		board.docs.create(
			{ id: "doc_on", title: "Kept here", text: `See KIR-${number}.\n`, home: "issue:issue_a" },
			person(BEA, 3),
			"on",
		)
		board.docs.create(
			{ id: "doc_away", title: "Elsewhere", text: `See KIR-${number}.\n` },
			person(BEA, 4),
			"away",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(number, "issue_a"), {})
			yield* page.expect(HtmlLocator.role("link", { name: "Elsewhere" })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Kept here" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// KIR-1068: a key written on a design names the issue too
	it("links a design whose words name the issue, to the design", async () => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "g1", kind: "design", title: "Mockup" }, person(BEA, 2), "g1")
		})
		const [page] = board.designs.edit("g1", 0, [], person(BEA, 3)).pages
		board.designs.paste(
			"g1",
			{ page: page?.id ?? "" },
			"<div><p>Fix KIR-12 first</p></div>",
			person(BEA, 4),
			"p1",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(12), {})
			yield* page
				.expect(HtmlLocator.role("link", { name: "Mockup" }))
				.toHaveAttribute("href", "/design/g1")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("is not there when no doc names the issue", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(7), {})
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
		board.docs.create(
			{ id: "canvas", title: "Sketch", kind: "whiteboard" },
			person(BEA, 6),
			"canvas",
		)
		board.messages.post(
			{ id: "pin", homeType: "doc", home: "canvas", body: "Draw /doc/plan here" },
			person(BEA, 7),
			"pin",
		)
	})

describe("where a doc is mentioned", () => {
	it("links the issue, the doc and the message that link to it", async () => {
		const { layer } = linked()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(docStage("plan"), {})
			// the count stands alone until it is pressed
			yield* page.expect(section).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Mentioned in 4 places" }))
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
			yield* page
				.expect(
					HtmlLocator.role("link", { name: /Draw \/doc\/plan here/u }).pipe(
						Locator.inside(section),
					),
				)
				.toHaveAttribute("href", "/whiteboard/canvas#message-pin")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("is not there when nothing links to the doc", async () => {
		const { layer } = linked()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(docStage("alone"), {})
			yield* page.expect(HtmlLocator.role("button")).toBeAbsent()
			yield* page.expect(section).toBeAbsent()
			yield* page.expect(HtmlLocator.role("heading", { name: "Mentioned in" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

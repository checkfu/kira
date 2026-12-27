import { actorOf } from "@kira/board/Bots"
import type { Board } from "@kira/board/Board"
import { makeDoor } from "@kira/board/Door"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Browse } from "../src/bots/Browse.ts"
import { Memory } from "../src/bots/Memory.ts"
import { Publish } from "../src/bots/Publish.ts"
import { BEA, StageMessage, world } from "./world.ts"

// What goes with a bot a person shares: what it is for, a draft of its instructions that waits for
// Publish, the notes it proposes from a teammate's conversation, and the list teammates browse.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`

const DRAFT = "Be brief, and kind."

const BrowseStage = Html.component({
	name: "BrowseStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => Browse(h, { key: "browse", props: {} }),
})

const NoDraftStage = Html.component({
	name: "NoDraftStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		Publish(h, {
			key: "publish",
			props: { bot: MAX, name: "Max", purpose: "Reviews pull requests.", draft: null },
		}),
})

const SharedMemoryStage = Html.component({
	name: "SharedMemoryStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => Memory(h, { key: "memory", props: { bot: MAX, name: "Max", shared: true } }),
})

const DraftMessage = UiSchema.TaggedEnum({ Reread: {} })

const PublishStage = Html.component({
	name: "PublishStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		Publish(h, {
			key: "publish",
			props: { bot: MAX, name: "Max", purpose: "Reviews pull requests.", draft: DRAFT },
		}),
})

const ProposalStage = Html.component({
	name: "ProposalStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => Memory(h, { key: "memory", props: { bot: MAX, name: "Max" } }),
})

const seed = (made: Board, owner: string) => {
	made.hosted.make(
		{ id: MAX, name: "Max", emoji: "🦊", instructions: "Be brief." },
		person(owner, 3),
		null,
	)
	made.hosted.made(MAX, { agent: "host", vault: "vlt", keyDigest: "d" }, 4)
	made.hosted.edit(MAX, { shared: true, purpose: "Reviews pull requests." }, person(owner, 5))
}

describe("a bot a person shares", () => {
	it("is listed for teammates to browse, with what it is for", async () => {
		const { layer } = world(
			(made) => {
				made.people.invite(ADA, person(BEA, 1))
				made.people.join(ADA, "Ada", person(ADA, 2))
				seed(made, ADA)
			},
			["anthropic/model-1"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BrowseStage, {})
			yield* page.expect(Locator.text("Shared by teammates")).toExist()
			// whose it is, where most people's first bot has the same name
			yield* page.expect(Locator.text("Ada's · Reviews pull requests.")).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Max" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps a draft of its instructions until it is published, which anyone who may change it can do", async () => {
		let held: Board | undefined
		const { layer } = world(
			(made) => {
				held = made
				seed(made, BEA)
				made.hosted.edit(MAX, { instructions: DRAFT }, person(BEA, 6))
			},
			["anthropic/model-1"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PublishStage, {})
			yield* page.expect(Locator.text(DRAFT)).toExist()
			assert.strictEqual(held?.hosted.get(MAX)?.instructions, "Be brief.")
			yield* page.click(HtmlLocator.role("button", { name: "Publish" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			[held?.hosted.get(MAX)?.instructions, held?.hosted.get(MAX)?.draft],
			[DRAFT, null],
		)
	})

	for (const action of ["Publish", "Discard draft"]) {
		it(`keeps a teammate's newer draft when someone clicks ${action} on an older one`, async () => {
			const { board, layer } = world((made) => {
				made.people.invite(ADA, person(BEA, 1))
				made.people.join(ADA, "Ada", person(ADA, 2))
				seed(made, BEA)
				made.hosted.edit(MAX, { instructions: DRAFT }, person(BEA, 6))
			})
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(PublishStage, {})
				yield* page.expect(Locator.text(DRAFT)).toExist()
				board.hosted.edit(MAX, { instructions: "Something newer." }, person(ADA, 7))
				yield* page.click(HtmlLocator.role("button", { name: action }))
				const bot = board.hosted.get(MAX)
				assert.deepStrictEqual([bot?.instructions, bot?.draft], ["Be brief.", "Something newer."])
				yield* page
					.expect(Locator.text("This draft changed. Reload and review it again."))
					.toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})
	}

	it("says a teammate may have written the draft, and puts back one discarded", async () => {
		const { board, layer } = world(
			(made) => {
				seed(made, BEA)
				made.hosted.edit(MAX, { instructions: DRAFT }, person(BEA, 6))
			},
			["anthropic/model-1"],
		)
		const DraftStage = Html.component({
			name: "DraftStage",
			model: Schema.Struct({ draft: Schema.NullOr(Schema.String) }),
			message: DraftMessage,
		}).make({
			init: () => ({ draft: DRAFT }),
			update: ($) => $.evolve({ draft: board.hosted.get(MAX)?.draft ?? null }),
			view: (h, model) =>
				h.div.children(
					Publish(h, {
						key: "publish",
						props: { bot: MAX, name: "Max", purpose: "", draft: model.draft },
					}),
					h.button.on("click", DraftMessage.Reread()).children("Read again"),
				),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(DraftStage, {})
			yield* page.expect(Locator.text("A teammate may have written it", { exact: false })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Discard draft" }))
			assert.isNull(board.hosted.get(MAX)?.draft)
			yield* page.click(HtmlLocator.role("button", { name: "Read again" }))
			yield* page.expect(Locator.text("Draft discarded.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
			assert.strictEqual(board.hosted.get(MAX)?.draft, DRAFT)
			yield* page.click(HtmlLocator.role("button", { name: "Read again" }))
			yield* page.expect(Locator.text(DRAFT)).toExist()
			yield* page.expect(Locator.text("Draft discarded.")).toBeAbsent()
			// Published in another tab before Discard reaches the board.
			board.hosted.edit(MAX, { publish: true, wasDraft: DRAFT }, person(BEA, 9))
			yield* page.click(HtmlLocator.role("button", { name: "Discard draft" }))
			yield* page.click(HtmlLocator.role("button", { name: "Read again" }))
			yield* page.expect(Locator.text("This draft changed. Reload and review it again.")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Undo" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows a note it proposes whole, with whose conversation it came from, and adds it or not", async () => {
		let held: Board | undefined
		const { layer } = world(
			(made) => {
				held = made
				made.people.invite(ADA, person(BEA, 1))
				made.people.join(ADA, "Ada", person(ADA, 2))
				seed(made, BEA)
				const forAda = {
					actor: actorOf(ADA, MAX, "mcp", 10),
					link: (path: string) => path,
					newId: (type: string) => `${type}_x`,
				}
				const door = makeDoor(made, true)
				try {
					door.act(
						{
							command: "Propose",
							input: { path: "review.md", text: "Two people look at each change." },
							key: "p",
						},
						forAda,
					)
				} catch {
					// held for Ada's yes
				}
				const [asked] = made.approvals.open(10)
				door.answer(asked?.id ?? "", true, person(ADA, 11))
			},
			["anthropic/model-1"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ProposalStage, {})
			yield* page.expect(Locator.text("Two people look at each change.")).toExist()
			yield* page
				.expect(Locator.text("Proposed: review.md, from a conversation with ada@example.com"))
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add review.md" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			held?.botNotes.list(MAX, BEA).map((note) => note.path),
			["review.md"],
		)
	})

	it("says where the instructions and the notes of a shared bot wait for its owner, before any does", async () => {
		const { layer } = world((made) => seed(made, BEA), ["anthropic/model-1"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(NoDraftStage, {})
			yield* page
				.expect(Locator.text("Teammates read its published instructions", { exact: false }))
				.toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Publish" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SharedMemoryStage, {})
			yield* page
				.expect(Locator.text("a teammate's conversation suggests a note", { exact: false }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

import { makeDoor } from "@kira/board/Door"
import { actorOf } from "@kira/board/Bots"
import { LOOKS } from "@kira/board/HostedBots"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { faceMark, FACES } from "../src/bots/Face.ts"
import { Versions } from "../src/bots/Versions.ts"
import { BEA, world } from "./world.ts"

const MAX = `agent_${"d".repeat(32)}`
const TEXTS = ["Answer in one line.", "Answer in French.", "Answer in rhyme.", "Answer slowly."]
const button = (name: string | RegExp) => HtmlLocator.role("button", { name })
const versions = HtmlLocator.role("listitem")

/** Max, whose instructions were written five times: the last by the bot itself. */
const written = () =>
	world((made) => {
		made.hosted.make(
			{ id: MAX, name: "Max", emoji: "blob-orange", instructions: "Be kind." },
			person(BEA, 3),
			null,
		)
		made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		TEXTS.forEach((instructions, i) => {
			made.hosted.edit(MAX, { instructions }, person(BEA, 10 + i))
		})
		makeDoor(made, true).act(
			{ command: "InstructionsSet", input: { text: "Answer in a poem." } },
			{
				actor: actorOf(BEA, MAX, "mcp", 20),
				link: (path) => path,
				newId: (type) => `${type}_00000001`,
			},
		)
	})

const props = { bot: MAX, name: "Max", instructions: "Answer in a poem.", shared: false }

describe("the earlier versions of what a bot should do", () => {
	it("are read when opened, compared with now, and one is used again as a change to undo", async () => {
		const { board, layer } = written()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Versions, props)
			yield* page.expect(versions).toBeAbsent()
			yield* page.click(button("Earlier versions"))
			yield* page.expect(versions).toHaveCount(5)
			yield* page.click(button("What changed since version 2"))
			const changes = HtmlLocator.role("group", { name: "Changes since version 2" })
			yield* page.expect(changes).toHaveCount(1)
			yield* page.click(button("Use version 2"))
			yield* page.expect(changes).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.hosted.get(MAX)?.instructions, "Answer in one line.")
		const [line] = board.history("hosted_bot", MAX).toReversed()
		assert.strictEqual(line?.by, BEA)
		board.undo(line?.seq ?? 0, person(BEA, Date.now()), "undo")
		assert.strictEqual(board.hosted.get(MAX)?.instructions, "Answer in a poem.")
	})

	it("become a draft on a shared bot, so teammates never get one unread", async () => {
		const { board, layer } = written()
		board.hosted.edit(MAX, { shared: true }, person(BEA, 30))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Versions, { ...props, shared: true })
			yield* page.click(button("Earlier versions"))
			yield* page.click(button("Use version 1 as a draft"))
			yield* page.expect(button("Use version 1 as a draft")).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.hosted.get(MAX)?.instructions, "Answer in a poem.")
		assert.strictEqual(board.hosted.get(MAX)?.draft, "Be kind.")
	})
})

describe("the looks a bot can take on", () => {
	it("are the faces its person picks from", () => {
		assert.deepStrictEqual(FACES.map(faceMark), [...LOOKS])
	})
})

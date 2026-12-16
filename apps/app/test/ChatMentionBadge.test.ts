import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { ChatSidebar } from "../src/ChatSidebar.ts"
import { BEA, world } from "./world.ts"

// KIR-666. A channel that has new messages shows how many; one that has new messages calling its
// reader, by name, shows that count on its own, in the colour that calls.

const ADA = "ada@example.com"

const seeded = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.people.invite(ADA, bea)
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.channels.create({ id: "c1", title: "general" }, bea, "c1")
		board.channels.create({ id: "c2", title: "random" }, bea, "c2")
		const say = (id: string, home: string, body: string, at: number) =>
			board.messages.post({ id, homeType: "channel", home, body }, person(ADA, at), id)
		say("m1", "c1", "Plain words", 1001)
		say("m2", "c1", `Over to @${BEA}`, 1002)
		say("m3", "c1", `And again @${BEA}`, 1003)
		say("m4", "c2", "Only plain words", 1004)
	})

const row = (name: RegExp) =>
	Locator.inside(
		HtmlLocator.role("navigation", { name: "Channels" }),
		HtmlLocator.role("link", { name }),
	)

describe("a channel's mention badge", () => {
	it("counts the new messages that call the reader, and a channel with none shows its count", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page
				.expect(
					Locator.inside(row(/^general/u), HtmlLocator.role("status", { name: "2 mentions" })),
				)
				.toExist()
			yield* page
				.expect(Locator.inside(row(/^general/u), Locator.text("2", { exact: true })))
				.toExist()
			// the other has new messages but none call: its plain count, no badge
			yield* page
				.expect(Locator.inside(row(/^random/u), HtmlLocator.role("status", { name: "1 mention" })))
				.toBeAbsent()
			yield* page
				.expect(Locator.inside(row(/^random/u), Locator.text("1", { exact: true })))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

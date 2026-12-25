import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotSharing, usedByWords } from "../src/bots/Sharing.ts"
import { BEA, world } from "./world.ts"

const MAX = `agent_${"d".repeat(32)}`
const BEN = "ben@example.com"
const CY = "cy@example.com"
const members = [
	{ email: BEN, name: "Ben" },
	{ email: CY, name: "Cy" },
]
const mine: Props = { bot: MAX, name: "Max", shared: false, people: [], members }
const button = (name: string) => HtmlLocator.role("button", { name })
const pick = (name: string) => HtmlLocator.role("radio", { name })
const tick = (name: string) => HtmlLocator.role("checkbox", { name })

interface Props {
	readonly bot: string
	readonly name: string
	readonly shared: boolean
	readonly people: ReadonlyArray<string>
	readonly members: ReadonlyArray<{
		readonly email: string
		readonly name: string
		readonly viewer?: boolean
	}>
	readonly unread?: "Loading" | "Failed"
	readonly onComputer?: boolean
}
const make = (props: Props) => HtmlScene.make(BotSharing, props)
const scene = (props: Props, work: (s: Effect.Success<ReturnType<typeof make>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(make(props), work)))

/** Max, a bot of Bea's that nobody else may use, on a board where Ben is not a member. */
const max = () =>
	world((board) => {
		board.hosted.make({ id: MAX, name: "Max", emoji: "M", instructions: "" }, person(BEA, 3), null)
	})
const sharingNow = (board: Board) => {
	const [bot] = board.hosted.of(BEA)
	return [bot?.shared, bot?.people]
}

describe("who may chat with a bot", () => {
	it("offers everyone first, and shares with nobody until it is saved", async () => {
		const { board, layer } = max()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotSharing, mine)
			yield* page.expect(button("Save")).toBeAbsent()
			yield* page.click(pick("Everyone"))
			assert.deepStrictEqual(sharingNow(board), [false, []])
			yield* page.click(button("Save"))
			assert.deepStrictEqual(sharingNow(board), [true, []])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("can't share one that runs on its person's computer, and says why where it is picked", () => {
		scene({ ...mine, onComputer: true }, (s) => {
			s.expect(pick("Everyone"))
				.toBeDisabled()
				.expect(Locator.text("Run it on the agent service to share it.", { exact: false }))
				.toExist()
		})
	})

	it("shares with the people ticked, and with none ticked has nothing to save", async () => {
		const { board, layer } = max()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotSharing, mine)
			yield* page.click(pick("Chosen people"))
			yield* page.expect(button("Save")).toBeDisabled()
			yield* page.click(tick("Ben"))
			yield* page.click(button("Save"))
			yield* page
				.expect(Locator.text("isn't a member of this workspace", { exact: false }))
				.toExist()
			assert.deepStrictEqual(sharingNow(board), [false, []])
			// refused, what was ticked is still there to save again
			board.people.invite(BEN, person(BEA, 4))
			board.people.join(BEN, "Ben", person(BEN, 5))
			yield* page.click(button("Save"))
			assert.deepStrictEqual(sharingNow(board), [true, [BEN]])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says who loses it before a shorter list is saved, and lets go of the change on Cancel", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotSharing, { ...mine, shared: true, people: [BEN, CY] })
			yield* page.click(tick("Ben"))
			yield* page
				.expect(
					Locator.text(
						"Ben loses Max at once. Their conversations with it are kept, and come back if you share it with them again.",
					),
				)
				.toExist()
			yield* page.click(button("Cancel"))
			yield* page.expect(button("Save")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(max().layer), Effect.runPromise)
	})

	it("says of someone chosen who is a viewer now that they can't, and does not count them", () => {
		const now = [members[0] ?? { email: BEN, name: "Ben" }, { email: CY, name: "Cy", viewer: true }]
		scene({ ...mine, shared: true, people: [BEN, CY], members: now }, (s) => {
			s.expect(tick("Ben")).toExist().expect(tick("Cy, a viewer: can't chat")).toExist()
		})
		const people = { _tag: "People", people: [BEN, CY] } as const
		assert.strictEqual(usedByWords("Max", people, now), "Only you and Ben can chat with Max.")
		// nobody is read yet: no addresses in place of names
		assert.strictEqual(
			usedByWords("Max", people, null),
			"Only you and the people you chose can chat with Max.",
		)
	})

	it("says the people here are not loaded, not that there is nobody", async () => {
		for (const [unread, words] of [
			["Loading", "Loading the people here…"],
			["Failed", "The people here could not be loaded. Look again in a moment."],
		] as const) {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(BotSharing, { ...mine, members: [], unread })
				yield* page.click(pick("Chosen people"))
				yield* page.expect(Locator.text(words)).toExist()
			}).pipe(Effect.scoped, Effect.provide(max().layer), Effect.runPromise)
		}
	})

	it("is said plainly", () => {
		const said = (sharing: Parameters<typeof usedByWords>[1]) =>
			usedByWords("Max", sharing, members)
		assert.strictEqual(said({ _tag: "Everyone" }), "Everyone in this workspace can chat with Max.")
		assert.strictEqual(
			said({ _tag: "People", people: [BEN, CY] }),
			"Only you, Ben and Cy can chat with Max.",
		)
		assert.strictEqual(said({ _tag: "Mine" }), "Only you can chat with Max.")
	})
})

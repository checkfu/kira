import { Refused } from "@kira/board/Refused"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotSharing, usedByWords } from "../src/bots/Sharing.ts"
import { EditHostedBot } from "../src/Kira.ts"

const MAX = `agent_${"d".repeat(32)}`
const BEN = "ben@example.com"
const CY = "cy@example.com"
const members = [
	{ email: BEN, name: "Ben" },
	{ email: CY, name: "Cy" },
]
const mine: Props = { bot: MAX, name: "Max", shared: false, people: [], members }
const asked = Command.match({ onSuccess: () => "done", onFailure: () => "failed" })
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

describe("who may chat with a bot", () => {
	it("offers everyone first, and shares with nobody until it is saved", () => {
		scene(mine, (s) => {
			s.expect(button("Save"))
				.toBeAbsent()
				.click(pick("Everyone"))
				.click(button("Save"))
				.expectExact(
					EditHostedBot.make({ id: MAX, edit: { sharing: { _tag: "Everyone" } } }).pipe(asked),
				)
				.fail(EditHostedBot, new Refused({ tag: "Unavailable", message: "Not now." }))
				.expect(Locator.text("Not now."))
				.toExist()
				// what was picked is still there to save again
				.expect(button("Save"))
				.toExist()
		})
	})

	it("can't share one that runs on its person's computer, and says why where it is picked", () => {
		scene({ ...mine, onComputer: true }, (s) => {
			s.expect(pick("Everyone"))
				.toBeDisabled()
				.expect(Locator.text("Run it on the agent service to share it.", { exact: false }))
				.toExist()
		})
	})

	it("shares with the people ticked, and with none ticked has nothing to save", () => {
		scene(mine, (s) => {
			s.click(pick("Chosen people"))
				.expect(button("Save"))
				.toBeDisabled()
				.click(tick("Ben"))
				.click(button("Save"))
				.expectExact(
					EditHostedBot.make({
						id: MAX,
						edit: { sharing: { _tag: "People", people: [BEN] } },
					}).pipe(asked),
				)
				.fail(EditHostedBot, new Refused({ tag: "Unavailable", message: "Not now." }))
		})
	})

	it("says who loses it before a shorter list is saved, and lets go of the change on Cancel", () => {
		scene({ ...mine, shared: true, people: [BEN, CY] }, (s) => {
			s.click(tick("Ben"))
				.expect(
					Locator.text(
						"Ben loses Max at once. Their conversations with it are kept, and come back if you share it with them again.",
					),
				)
				.toExist()
				.click(button("Cancel"))
				.expect(button("Save"))
				.toBeAbsent()
		})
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

	it("says the people here are not loaded, not that there is nobody", () => {
		for (const [unread, words] of [
			["Loading", "Loading the people here…"],
			["Failed", "The people here could not be loaded. Look again in a moment."],
		] as const) {
			scene({ ...mine, members: [], unread }, (s) => {
				s.click(pick("Chosen people")).expect(Locator.text(words)).toExist()
			})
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

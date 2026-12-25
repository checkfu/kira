import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotFolders } from "../src/bots/Folders.ts"
import { MachineSetupOf } from "../src/MachineSetup.ts"
import { BEA, world } from "./world.ts"

const MAX = `agent_${"d".repeat(32)}`
const STUDIO = `machine_${"1".repeat(32)}`
const bea = person(BEA, 3)

/** Max, and a computer of Bea's that keeps a folder for one project, a broken one for another, and one for a further repository. */
const max = () =>
	world(
		(board) => {
			board.hosted.make({ id: MAX, name: "Max", emoji: "M", instructions: "" }, bea, null)
			board.projects.create({ id: "p_app", title: "App" }, bea, "p1")
			board.projects.create({ id: "p_old", title: "Old" }, bea, "p2")
			board.machines.connect({ id: STUDIO, name: "Studio" }, bea)
		},
		[],
		undefined,
		null,
		[STUDIO],
	)

const setup = MachineSetupOf.toLayer(
	Effect.succeed(() =>
		Effect.succeed({
			_tag: "Stands",
			arrangement: {
				start: "/Users/bea",
				folders: [
					{ project: { id: "p_app", title: "App" }, path: "/Users/bea/app", fault: null },
					{ project: { id: "p_old", title: "Old" }, path: "/Users/bea/old", fault: "missing" },
					{
						project: { id: "github.com/bea/more", title: "" },
						path: "/Users/bea/more",
						fault: null,
					},
				],
				offered: [],
				tools: [],
				agents: [],
				plans: {},
			},
		} as const),
	),
)

const pick = (name: string) => HtmlLocator.role("combobox", { name })
const words = (text: string) => Locator.text(text, { exact: false })

describe("the folders a bot has on its person's computer", () => {
	it("are given from those the computer keeps for a project, to read only unless they say more", async () => {
		const { layer, board } = max()
		const has = () =>
			(board.hosted.get(MAX)?.machineFolders ?? []).map(({ name, writes }) => [name, writes])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotFolders, { bot: MAX, shared: false, folders: [] })
			yield* page.expect(words("It has none until you give it one.")).toExist()
			yield* page.change(pick("Computer"), STUDIO)
			// what it means is read before one is given
			yield* page.expect(words("A command runs as you")).toExist()
			yield* page.expect(HtmlLocator.role("option", { name: /Old|more/u })).toHaveCount(0)
			yield* page.change(pick("Folder of"), "p_app")
			yield* page.expect(pick("What it may do")).toHaveValue("no")
			yield* page.expect(Locator.text("/Users/bea/app on Studio")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Give it this folder" }))
			assert.deepStrictEqual(has(), [["App", "no"]])

			const given = yield* HtmlPlay.make(BotFolders, {
				bot: MAX,
				shared: false,
				folders: board.hosted.get(MAX)?.machineFolders ?? [],
			})
			const rule = pick("What it may do in App on Studio")
			yield* given.expect(rule).toHaveValue("no")
			yield* given.change(rule, "each")
			assert.deepStrictEqual(has(), [["App", "each"]])
			yield* given.change(rule, "")
			assert.deepStrictEqual(has(), [])
		}).pipe(Effect.scoped, Effect.provide([layer, setup]), Effect.runPromise)
	})

	it("are none while it is shared, which its page says", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotFolders, { bot: MAX, shared: true, folders: [] })
			yield* page.expect(words("works in none, for you either")).toExist()
			yield* page.expect(pick("Computer")).toBeDisabled()
		}).pipe(Effect.scoped, Effect.provide([max().layer, setup]), Effect.runPromise)
	})
})

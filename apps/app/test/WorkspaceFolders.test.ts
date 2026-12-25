import { person } from "@kira/board/Values"
import type { ArrangeChange, Arranged, Arrangement } from "@kira/board/MachineArranging"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ArrangeMachine, MachineSetupOf } from "../src/MachineSetup.ts"
import { WorkspaceFolders } from "../src/WorkspaceFolders.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A workspace's folder on each machine of its reader's, in the workspace's Settings: shown, cloned
// for them where there is none, and changed (KIR-749).

const STUDIO = `machine_${"a".repeat(32)}`
const BOX = `machine_${"b".repeat(32)}`
const ADA = "ada@example.com"
const REPO = "https://github.com/acme/web"

const Page = Html.component({
	name: "Page",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						WorkspaceFolders(h, { key: "folders", props: { project: "p1", repos: [REPO] } }),
				}),
		}),
})

/** A machine held in memory: it keeps the workspace's folder as the connector does. */
const machine = (kept: { path: string; fault: "missing" | null } | null = null) => {
	const state = { kept }
	const asks: Array<ArrangeChange> = []
	const read = (): Arrangement => ({
		start: "/work",
		folders:
			state.kept === null
				? []
				: [
						{
							project: { id: "p1", title: "acme/web" },
							path: state.kept.path,
							fault: state.kept.fault,
						},
					],
		offered: [],
		tools: [],
		agents: [],
		plans: {},
	})
	const change = (asked: ArrangeChange): Arranged => {
		asks.push(asked)
		if (asked._tag === "Folder" && asked.path === "/other") {
			return { _tag: "Refused", why: "other_repo" }
		}
		if (asked._tag === "Clone") {
			state.kept = { path: "/home/bea/kira-code/acme/web", fault: null }
		} else if (asked._tag === "Folder") {
			state.kept = asked.path === null ? null : { path: asked.path, fault: null }
		}
		return { _tag: "Stands", arrangement: read() }
	}
	return {
		asks,
		state,
		layers: [
			MachineSetupOf.toLayer(
				Effect.succeed(() => Effect.sync(() => ({ _tag: "Stands", arrangement: read() }) as const)),
			),
			ArrangeMachine.toLayer(
				Effect.succeed(({ change: asked }) => Effect.sync(() => change(asked))),
			),
		] as const,
	}
}

const twoMachines = () =>
	world(
		(board) => {
			board.people.invite(ADA, person(BEA, 1))
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
			board.machines.connect({ id: BOX, name: "Ada's laptop" }, person(ADA, 2))
			board.projects.create(
				{ id: "p1", title: "acme/web", repo: REPO, code: true },
				person(BEA, 3),
				"k1",
			)
		},
		[],
		undefined,
		undefined,
		[STUDIO, BOX],
	)

describe("a workspace's folder on each of its reader's machines", () => {
	it("is listed for their own machine only, with the folder kept there", async () => {
		const studio = machine({ path: "/Users/bea/web", fault: null })
		const { layer } = twoMachines()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("group", { name: "Folder on Studio" })).toExist()
			yield* page.expect(Locator.text("/Users/bea/web")).toExist()
			// someone else's machine is not one to keep a folder on
			yield* page.expect(Locator.text("Ada's laptop")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, ...studio.layers]), Effect.runPromise)
	})

	it("says there is none yet, and clones it for them: the machine is asked, and the folder shows", async () => {
		const studio = machine()
		const { layer } = twoMachines()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("No folder for it on Studio yet.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Clone it for me on Studio" }))
			yield* page.expect(Locator.text("/home/bea/kira-code/acme/web")).toExist()
			assert.deepStrictEqual(studio.asks, [{ _tag: "Clone", project: "p1", repo: REPO }])
		}).pipe(Effect.scoped, Effect.provide([layer, ...studio.layers]), Effect.runPromise)
	})

	it("changes it to one they have, giving the repository the machine checks it against, and says when it is another's", async () => {
		const studio = machine({ path: "/Users/bea/web", fault: null })
		const { layer } = twoMachines()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(HtmlLocator.role("button", { name: "Change the folder on Studio" }))
			const field = HtmlLocator.role("textbox", { name: "Folder on Studio" })
			yield* page.type(field, "web")
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page.expect(Locator.text("A folder starts with / or ~/.")).toExist()
			assert.deepStrictEqual(studio.asks, [])
			yield* page.type(field, "/other")
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page.expect(Locator.text("That folder is for another repo.")).toExist()
			yield* page.type(field, "/Users/bea/code/web")
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page.expect(Locator.text("/Users/bea/code/web")).toExist()
			assert.deepStrictEqual(studio.asks.at(-1), {
				_tag: "Folder",
				project: "p1",
				path: "/Users/bea/code/web",
				repo: REPO,
			})
		}).pipe(Effect.scoped, Effect.provide([layer, ...studio.layers]), Effect.runPromise)
	})

	it("says a folder that is gone is, and offers to change it", async () => {
		const studio = machine({ path: "/Users/bea/web", fault: "missing" })
		const { layer } = twoMachines()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("There is no such folder on this machine.")).toExist()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Change the folder on Studio" }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, ...studio.layers]), Effect.runPromise)
	})
})

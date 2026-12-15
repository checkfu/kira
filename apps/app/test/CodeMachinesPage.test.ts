import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CodeMachinesPage } from "../src/CodeMachinesPage.ts"
import { DOOR_UNREAD, GetDoor } from "../src/settings/Door.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The Machines screen on a real board in memory: where a person adds somewhere of their own to
// run sessions, names it, and takes it away.

const STUDIO = `machine_${"a".repeat(32)}`
const BOX = `machine_${"b".repeat(32)}`
const ADA = "ada@example.com"

/** The door's address, which the server gives and the board does not: none, as in local dev. */
const door = GetDoor.toLayer(Effect.succeed(() => Effect.succeed({ url: null })))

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
					view: () => CodeMachinesPage(h, { key: "page", props: {} }),
				}),
		}),
})

describe("The Machines screen", () => {
	it("with none connected, says what can be: this computer, or any machine or container that runs the connector", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(
					Locator.text(
						"No machine is connected yet. Connect this computer, or any machine or container that runs the Kira connector (the small program that links a machine to Kira), to run Code sessions there on the coding tools signed in on it.",
					),
				)
				.toExist()
			yield* page.expect(HtmlLocator.role("region", { name: "Connect a machine" })).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
	})

	it("says the step that connects while the door's address is still being read, with no command to copy yet", async () => {
		const { layer } = world()
		// the read has not answered
		const reading = GetDoor.toLayer(Effect.succeed(() => Effect.never))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(
					Locator.text(
						"2. Get the connector, the small program that links this machine to Kira. Once is enough.",
					),
				)
				.toExist()
			yield* page
				.expect(
					Locator.text(
						"3. In the folder your sessions should start in, connect, then approve it in the browser.",
					),
				)
				.toExist()
			yield* page
				.expect(Locator.text("Reading this workspace's address for that command…"))
				.toExist()
			yield* page.expect(Locator.text("main.ts connect", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, reading]), Effect.runPromise)
	})

	it("says the address could not be read when its read failed: no local-development placeholder", async () => {
		const { layer } = world()
		const failed = GetDoor.toLayer(Effect.succeed(() => Effect.fail("unread" as const)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text(DOOR_UNREAD)).toExist()
			yield* page.expect(Locator.text("main.ts connect", { exact: false })).toBeAbsent()
			yield* page.expect(Locator.text("bun run dev prints", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, failed]), Effect.runPromise)
	})

	it("connects a machine in three commands that run from any folder: no checkout to find", async () => {
		const { layer } = world()
		const known = GetDoor.toLayer(
			Effect.succeed(() => Effect.succeed({ url: "https://kira-door.example.workers.dev" })),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			// the connector is fetched to one place, and the command that connects names that place
			// and the door's own address, so it runs as pasted from the folder sessions start in
			yield* page
				.expect(
					Locator.text(
						"git clone --depth 1 https://github.com/checkfu/kira ~/.kira/connector && (cd ~/.kira/connector && bun install)",
					),
				)
				.toExist()
			yield* page
				.expect(
					Locator.text(
						"bun ~/.kira/connector/apps/connector/src/main.ts connect https://kira-door.example.workers.dev",
					),
				)
				.toExist()
			// each copy button says what it copies: three steps here, and the folder line
			yield* page
				.expect(
					HtmlLocator.role("button", {
						name: "Copy: 2. Get the connector, the small program that links this machine to Kira. Once is enough.",
					}),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, known]), Effect.runPromise)
	})

	it("names in the folder command the project the reader last started a session in, never just the newest", async () => {
		const known = GetDoor.toLayer(
			Effect.succeed(() => Effect.succeed({ url: "https://kira-door.example.workers.dev" })),
		)
		const { layer } = world((board) => {
			board.people.invite(ADA, person(BEA, 1))
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
			board.projects.create({ id: "p2", title: "Billing" }, person(BEA, 3), "k2")
			board.code.host(
				{ id: "code_1", title: "Plan", prompt: "Plan it", project: "p2" },
				person(BEA, 4),
				"s1",
			)
			board.code.host(
				{ id: "code_2", title: "Ship", prompt: "Ship it", project: "p1" },
				person(BEA, 5),
				"s2",
			)
			// newer than both, and someone else's: not what the reader works in
			board.projects.create({ id: "p3", title: "Ada's test" }, person(ADA, 6), "k3")
			board.code.host(
				{ id: "code_3", title: "Try", prompt: "Try it", project: "p3" },
				person(ADA, 7),
				"s3",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text('folder "Launch" <its folder>', { exact: false })).toExist()
			yield* page.expect(Locator.text("Ada's test", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, known]), Effect.runPromise)
	})

	it("shows a placeholder in the folder command when the reader has started no session in a project", async () => {
		const known = GetDoor.toLayer(
			Effect.succeed(() => Effect.succeed({ url: "https://kira-door.example.workers.dev" })),
		)
		const { layer } = world((board) => {
			board.projects.create({ id: "p3", title: "Someone's test" }, person(BEA, 2), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(Locator.text(`folder "<a project's name>" <its folder>`, { exact: false }))
				.toExist()
			yield* page.expect(Locator.text("Someone's test", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, known]), Effect.runPromise)
	})

	it("lists several of a person's machines, each with whether it is up, and lets only its owner rename or disconnect one", async () => {
		const { layer } = world(
			(board) => {
				board.people.invite(ADA, person(BEA, 1))
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
				board.machines.connect({ id: BOX, name: "Build box" }, person(BEA, 3))
				board.machines.connect(
					{ id: `machine_${"c".repeat(32)}`, name: "Ada's laptop" },
					person(ADA, 4),
				)
			},
			[],
			undefined,
			undefined,
			[STUDIO],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const studio = HtmlLocator.role("region", { name: "Studio" })
			yield* page
				.expect(Locator.inside(studio, HtmlLocator.role("img", { name: "Online" })))
				.toExist()
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("region", { name: "Build box" }),
						HtmlLocator.role("img", { name: "Offline" }),
					),
				)
				.toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Rename" })).toHaveCount(2)
			yield* page.expect(HtmlLocator.role("button", { name: "Disconnect" })).toHaveCount(2)
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("region", { name: "Ada's laptop" }),
						HtmlLocator.role("button"),
					),
				)
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
	})

	it("says each session's worktree and what it takes, and lets its owner archive it from here", async () => {
		const laptop = `machine_${"c".repeat(32)}`
		const base = "0123456789abcdef"
		const { board, layer } = world((board) => {
			board.people.invite(ADA, person(BEA, 1))
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
			board.machines.connect({ id: laptop, name: "Ada's laptop" }, person(ADA, 2))
			const start = (id: string, title: string, machine: string, who: string) => {
				board.code.start({ id, title, machine, harness: "codex" }, person(who, 3), `s-${id}`)
				board.code.placed(id, `t-${id}`, person(who, 4), `p-${id}`)
				board.code.housed(
					id,
					{ _tag: "Worktree", path: `/w/${id}`, branch: `kira/${id}`, base, size: 1_288_490_189 },
					person(who, 5),
				)
			}
			start("code_done", "Fix login", STUDIO, BEA)
			start("code_going", "Add search", STUDIO, BEA)
			start("code_hers", "Ship it", laptop, ADA)
			board.code.told("code_done", "ended", person(BEA, 6), 6)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Worktree on kira/code_done, 1.2 GB")).toExist()
			yield* page.expect(Locator.text("Worktree on kira/code_hers, 1.2 GB")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Archive Ship it" })).toBeAbsent()
			// over: archived at once. Going: asked first, since its terminal closes
			yield* page.click(HtmlLocator.role("button", { name: "Archive Fix login" }))
			yield* page.expect(Locator.text("Worktree on kira/code_done, 1.2 GB")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Archive Add search" }))
			assert.isFalse(board.code.get("code_going")?.archived)
			yield* page.click(HtmlLocator.role("button", { name: "Archive and close" }))
			yield* page.expect(Locator.text("Worktree on kira/code_going, 1.2 GB")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
		assert.isTrue(board.code.get("code_done")?.archived)
		assert.isTrue(board.code.get("code_going")?.archived)
	})

	it("renames one in its place, and disconnects one", async () => {
		const { board, layer } = world((board) => {
			board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
			board.machines.connect({ id: BOX, name: "Build box" }, person(BEA, 3))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(
				Locator.inside(
					HtmlLocator.role("region", { name: "Studio" }),
					HtmlLocator.role("button", { name: "Rename" }),
				),
			)
			const name = HtmlLocator.role("textbox", { name: "Name of Studio" })
			yield* page.expect(name).toHaveValue("Studio")
			// the field has the caret each time it opens, not only the first on a page
			yield* page.expect(name).toBeFocused()
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			yield* page.click(
				Locator.inside(
					HtmlLocator.role("region", { name: "Studio" }),
					HtmlLocator.role("button", { name: "Rename" }),
				),
			)
			yield* page.expect(name).toBeFocused()
			yield* page.type(name, "Desk")
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page.expect(HtmlLocator.role("region", { name: "Desk" })).toExist()
			yield* page.click(
				Locator.inside(
					HtmlLocator.role("region", { name: "Build box" }),
					HtmlLocator.role("button", { name: "Disconnect" }),
				),
			)
			yield* page.expect(HtmlLocator.role("region", { name: "Build box" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
		assert.deepStrictEqual(
			board.machines.of(BEA).map((machine) => machine.name),
			["Desk"],
		)
	})
})

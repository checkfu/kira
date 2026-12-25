import { refusal } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { CONNECTOR_VERSION } from "@kira/wire/ConnectorInstall"
import { Effect, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import type { ArrangeChange, Arranged, Arrangement, BotFolder } from "@kira/board/MachineArranging"
import { CodeMachinesPage } from "../src/CodeMachinesPage.ts"
import { ArrangeMachine, MachineSetupOf } from "../src/MachineSetup.ts"
import { Machines } from "../src/kira/Code.ts"
import { GetDoor } from "../src/settings/Door.ts"
import { doorLabels } from "../src/settings/locale/en/door.ts"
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
	it("with none connected, says so once, and how to connect one", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("No machine is connected yet.")).toExist()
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
				.expect(Locator.text("1. On the computer that should run", { exact: false }))
				.toExist()
			yield* page
				.expect(
					Locator.text(
						"3. In that folder, connect, then approve it in the browser. Sessions start there; add --dir <folder> for another.",
					),
				)
				.toExist()
			yield* page
				.expect(Locator.text("Reading this workspace's address for that command…"))
				.toExist()
			yield* page.expect(Locator.text("bun connector connect", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, reading]), Effect.runPromise)
	})

	it("says the address could not be read when its read failed: no local-development placeholder", async () => {
		const { layer } = world()
		const failed = GetDoor.toLayer(Effect.succeed(() => Effect.fail("unread" as const)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text(doorLabels["settings.door.unread"])).toExist()
			yield* page.expect(Locator.text("bun connector connect", { exact: false })).toBeAbsent()
			yield* page.expect(Locator.text("bun run dev prints", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, failed]), Effect.runPromise)
	})

	it("shows local examples without inviting anyone to copy placeholders", async () => {
		const { layer } = world()
		const local = GetDoor.toLayer(Effect.succeed(() => Effect.succeed({ url: null })))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("button", { name: /^Copy: 3/u })).toBeAbsent()
			yield* page.expect(Locator.text("bun run dev prints", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, local]), Effect.runPromise)
	})

	it("left open, learns by itself that a machine went away, though a read failed before", async () => {
		const { board, layer } = world()
		board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 5))
		let online = true
		let failing = false
		const listed = Machines.toLayer(
			Effect.succeed(() =>
				Effect.suspend(() =>
					failing
						? Effect.fail(refusal("NotAllowedHere"))
						: Effect.succeed(board.machines.all(person(BEA, 6)).map((one) => ({ ...one, online }))),
				),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const light = (name: string) => HtmlLocator.role("img", { name })
			yield* page.expect(light("Online")).toExist()
			failing = true
			yield* TestClock.adjust("20 seconds")
			yield* TestHost.settle
			failing = false
			online = false
			yield* TestClock.adjust("20 seconds")
			yield* TestHost.settle
			yield* page.expect(light("Offline")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, door, listed, TestClock.layer()]),
			Effect.runPromise,
		)
	})

	it("says which machine's connector is behind this kira, and how to update it", async () => {
		const { board, layer } = world()
		board.people.invite(ADA, person(BEA, 1))
		board.people.join(ADA, "Ada", person(ADA, 1))
		const ada = person(ADA, 5)
		board.machines.connect({ id: STUDIO, name: "Studio" }, ada)
		board.machines.saidAcp(STUDIO, true)
		board.machines.connect({ id: BOX, name: "Box" }, ada)
		board.machines.saidAcp(BOX, true)
		board.machines.saidConnector(STUDIO, "0.1.0")
		board.machines.saidConnector(BOX, CONNECTOR_VERSION)
		const behind = Locator.text("Its connector is older than this kira.", { exact: false })
		const card = (name: string) => HtmlLocator.role("region", { name })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(behind.pipe(Locator.inside(card("Studio")))).toExist()
			// how to is its owner's to do: nobody else is told to
			yield* page.expect(Locator.text("git pull", { exact: false })).toBeAbsent()
			yield* page.expect(behind.pipe(Locator.inside(card("Box")))).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
	})

	it("connects a machine in three commands: get the clone, prepare, then connect", async () => {
		const { layer } = world()
		const known = GetDoor.toLayer(
			Effect.succeed(() => Effect.succeed({ url: "https://kira-door.example.workers.dev" })),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			// the connector is installed in one place, and the command that connects names that place
			// and the door's own address, so it runs as pasted from the folder sessions start in
			yield* page
				.expect(Locator.text("git clone https://github.com/checkfu/kira && cd kira"))
				.toExist()
			yield* page.expect(Locator.text("bun install")).toExist()
			yield* page
				.expect(Locator.text("bun connector connect https://kira-door.example.workers.dev"))
				.toExist()
			yield* page.expect(HtmlLocator.role("button", { name: /^Copy: 3/u })).toExist()
			yield* page
				.expect(
					HtmlLocator.role("button", {
						name: /^Copy: 1\. On the computer that should run your sessions/u,
					}),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, known]), Effect.runPromise)
	})

	it("lists several of a person's machines, each with whether it is up, and lets only its owner rename or disconnect one", async () => {
		const { layer } = world(
			(board) => {
				board.people.invite(ADA, person(BEA, 1))
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
				board.machines.saidAcp(STUDIO, true)
				board.machines.connect({ id: BOX, name: "Build box" }, person(BEA, 3))
				board.machines.saidAcp(BOX, true)
				board.machines.connect(
					{ id: `machine_${"c".repeat(32)}`, name: "Ada's laptop" },
					person(ADA, 4),
				)
				board.machines.saidAcp(`machine_${"c".repeat(32)}`, true)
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

	it("says each session's folder and what it takes, and lets its owner archive it from here", async () => {
		const laptop = `machine_${"c".repeat(32)}`
		const base = "0123456789abcdef"
		const { board, layer } = world((board) => {
			board.people.invite(ADA, person(BEA, 1))
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
			board.machines.saidAcp(STUDIO, true)
			board.machines.connect({ id: laptop, name: "Ada's laptop" }, person(ADA, 2))
			board.machines.saidAcp(laptop, true)
			const start = (id: string, title: string, machine: string, who: string) => {
				board.code.start({ id, title, machine, harness: "acp" }, person(who, 3), `s-${id}`)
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
			yield* page.expect(Locator.text("Folder for kira/code_done, 1.2 GB")).toExist()
			yield* page.expect(Locator.text("Folder for kira/code_hers, 1.2 GB")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Archive Ship it" })).toBeAbsent()
			// over: archived at once. Going: asked first, since its terminal closes
			yield* page.click(HtmlLocator.role("button", { name: "Archive Fix login" }))
			yield* page.expect(Locator.text("Folder for kira/code_done, 1.2 GB")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Archive Add search" }))
			assert.isFalse(board.code.get("code_going")?.archived)
			yield* page.click(HtmlLocator.role("button", { name: "Archive and close" }))
			yield* page.expect(Locator.text("Folder for kira/code_going, 1.2 GB")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
		assert.isTrue(board.code.get("code_done")?.archived)
		assert.isTrue(board.code.get("code_going")?.archived)
	})

	it("renames one in its place, and disconnects one", async () => {
		const { board, layer } = world((board) => {
			board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
			board.machines.saidAcp(STUDIO, true)
			board.machines.connect({ id: BOX, name: "Build box" }, person(BEA, 3))
			board.machines.saidAcp(BOX, true)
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
			const box = (name: string) =>
				Locator.inside(
					HtmlLocator.role("region", { name: "Build box" }),
					HtmlLocator.role("button", { name }),
				)
			// asked first: Keep leaves it connected, and only the second Disconnect ends it
			yield* page.click(box("Disconnect"))
			yield* page.expect(Locator.text("Its sessions end", { exact: false })).toExist()
			yield* page.click(box("Keep"))
			yield* page.expect(HtmlLocator.role("region", { name: "Build box" })).toExist()
			yield* page.click(box("Disconnect"))
			yield* page.click(box("Disconnect"))
			yield* page.expect(HtmlLocator.role("region", { name: "Build box" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
		assert.deepStrictEqual(
			board.machines.of(BEA).map((machine) => machine.name),
			["Desk"],
		)
	})

	/** A machine held in memory: it keeps folders and agents as the connector does, and knows one that is gone. */
	const arranged = () => {
		const folders = new Map<string, string>()
		const bots = { folders: [] as ReadonlyArray<BotFolder> }
		const agents = {
			kept: [] as ReadonlyArray<{
				id: string
				name: string
				command: string
				variables?: ReadonlyArray<string>
			}>,
		}
		const read = (): Arrangement => ({
			start: "/work",
			folders: [...folders].map(([id, path]) => ({
				project: { id, title: id },
				path,
				fault: null,
			})),
			offered: ["/work/web", "/work/api"],
			tools: [],
			agents: agents.kept,
			plans: {},
			botFolders: bots.folders,
		})
		const asks: Array<ArrangeChange> = []
		const keep = (kept: Map<string, string>, key: string, value: string | null) =>
			value === null ? kept.delete(key) : kept.set(key, value)
		const change = (asked: ArrangeChange): Arranged => {
			asks.push(asked)
			if (asked._tag === "Folder" && asked.path === "/other") {
				return { _tag: "Refused", why: "other_repo" } as const
			}
			if (asked._tag === "Folder" && asked.path === "/gone") {
				return { _tag: "Refused", why: "missing" } as const
			}
			if (asked._tag === "TestAgent") {
				return {
					_tag: "Probe",
					result: asked.command.startsWith("omp")
						? ({
								_tag: "Works",
								name: "oh-my-pi",
								version: "1.2",
								authMethods: [],
								loadSession: true,
							} as const)
						: ({ _tag: "NotInstalled", detail: "not found" } as const),
				}
			}
			if (asked._tag === "Folder") {
				keep(folders, asked.project, asked.path)
			} else if (asked._tag === "Clone") {
				keep(folders, asked.project, `/work/${asked.repo.split("/").pop() ?? asked.repo}`)
			} else if (asked._tag === "Agents") {
				agents.kept = asked.agents
			} else if (asked._tag === "DeleteBotFolder") {
				bots.folders = bots.folders.filter(({ bot }) => bot !== asked.bot)
			}
			return { _tag: "Stands", arrangement: read() } as const
		}
		return {
			asks,
			folders,
			agents,
			bots,
			layers: [
				MachineSetupOf.toLayer(
					Effect.succeed(() =>
						Effect.sync(() => ({ _tag: "Stands", arrangement: read() }) as const),
					),
				),
				ArrangeMachine.toLayer(
					Effect.succeed(({ change: asked }) => Effect.sync(() => change(asked))),
				),
			] as const,
		}
	}

	/** The reader's machine and someone else's, both up. */
	const twoUp = () =>
		world(
			(board) => {
				board.people.invite(ADA, person(BEA, 1))
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
				board.machines.saidAcp(STUDIO, true)
				board.machines.connect({ id: BOX, name: "Ada's laptop" }, person(ADA, 2))
				board.machines.saidAcp(BOX, true)
				board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 3), "k1")
			},
			[],
			undefined,
			undefined,
			[STUDIO, BOX],
		)

	it("keeps a project's folder on the reader's own machine, says why one won't do, and undoes", async () => {
		const machine = arranged()
		const { layer } = twoUp()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			// one machine's setup: the reader's own
			yield* page.expect(HtmlLocator.role("group", { name: "Setup" })).toHaveCount(1)
			yield* page.click(HtmlLocator.role("button", { name: "Add a folder" }))
			yield* page.fire(HtmlLocator.role("combobox", { name: "Project" }), "change", { value: "p1" })
			const path = HtmlLocator.role("textbox", { name: "Folder" })
			yield* page.type(path, "web")
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page.expect(Locator.text("A folder starts with / or ~/.")).toExist()
			yield* page.type(path, "/gone")
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			// in the form it is about, not under the agents that follow it
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("form", { name: "A project's folder" }),
						Locator.text("There is no such folder on this machine."),
					),
				)
				.toExist()
			assert.strictEqual(machine.folders.size, 0)
			// picked from what the machine offers
			yield* page.fire(HtmlLocator.role("combobox", { name: "A repository there" }), "change", {
				value: "/work/web",
			})
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page
				.expect(HtmlLocator.role("button", { name: "Change the folder of Launch" }))
				.toExist()
			assert.strictEqual(machine.folders.get("p1"), "/work/web")
			yield* page.click(HtmlLocator.role("button", { name: "Remove the folder of Launch" }))
			yield* page
				.expect(HtmlLocator.role("button", { name: "Change the folder of Launch" }))
				.toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
			yield* page
				.expect(HtmlLocator.role("button", { name: "Change the folder of Launch" }))
				.toExist()
			assert.strictEqual(machine.folders.get("p1"), "/work/web")
			// and the undo can itself be undone
			yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
			yield* page
				.expect(HtmlLocator.role("button", { name: "Change the folder of Launch" }))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, door, ...machine.layers]), Effect.runPromise)
	})

	it("gives the project's repository with a folder, so the machine checks it is a clone of it, and says when it is another", async () => {
		const machine = arranged()
		const { layer } = world(
			(board) => {
				board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
				board.machines.saidAcp(STUDIO, true)
				board.projects.create(
					{ id: "p2", title: "acme/web", repo: "https://github.com/acme/web", code: true },
					person(BEA, 3),
					"k2",
				)
			},
			[],
			undefined,
			undefined,
			[STUDIO],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add a folder" }))
			yield* page.fire(HtmlLocator.role("combobox", { name: "Project" }), "change", { value: "p2" })
			yield* page.type(HtmlLocator.role("textbox", { name: "Folder" }), "/other")
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page.expect(Locator.text("That folder is for another repo.")).toExist()
			assert.deepStrictEqual(machine.asks.at(-1), {
				_tag: "Folder",
				project: "p2",
				path: "/other",
				repo: "https://github.com/acme/web",
			})
			assert.strictEqual(machine.folders.size, 0)
		}).pipe(Effect.scoped, Effect.provide([layer, door, ...machine.layers]), Effect.runPromise)
	})

	it("lists the agents a machine runs, adds one, tests one, removes one, and undoes", async () => {
		const machine = arranged()
		machine.agents.kept = [{ id: "omp", name: "omp", command: "omp acp" }]
		const { layer } = twoUp()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Agents" })).toExist()
			yield* page.expect(Locator.text("omp acp")).toExist()
			// tested: the machine says what it found, beside the agent
			yield* page.click(HtmlLocator.role("button", { name: "Test the agent omp" }))
			yield* page
				.expect(Locator.text("oh-my-pi 1.2 speaks the agent protocol", { exact: false }))
				.toExist()
			// added: a name and a command, saved on the machine
			yield* page.click(HtmlLocator.role("button", { name: "Add an agent" }))
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page.expect(Locator.text("Give the agent a name")).toExist()
			yield* page.expect(Locator.text("Give the command that starts it")).toExist()
			yield* page.type(HtmlLocator.role("textbox", { name: "Agent name" }), "Helper")
			yield* page.type(HtmlLocator.role("textbox", { name: "Agent command" }), "helper --acp")
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Remove the agent Helper" })).toExist()
			assert.deepStrictEqual(machine.agents.kept, [
				{ id: "omp", name: "omp", command: "omp acp" },
				{ id: "helper", name: "Helper", command: "helper --acp" },
			])
			// a test of another says its own case in words: not installed
			yield* page.click(HtmlLocator.role("button", { name: "Test the agent Helper" }))
			yield* page.expect(Locator.text("not installed on this machine", { exact: false })).toExist()
			// removed, and put back by Undo
			yield* page.click(HtmlLocator.role("button", { name: "Remove the agent omp" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Remove the agent omp" })).toBeAbsent()
			assert.deepStrictEqual(
				machine.agents.kept.map((each) => each.id),
				["helper"],
			)
			yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
			assert.deepStrictEqual(
				machine.agents.kept.map((each) => each.id),
				["omp", "helper"],
			)
		}).pipe(Effect.scoped, Effect.provide([layer, door, ...machine.layers]), Effect.runPromise)
	})

	it("says which bots left a folder there and where, and deletes one only once its person says so", async () => {
		const machine = arranged()
		const [max, scout] = [`agent_${"a".repeat(32)}`, `agent_${"b".repeat(32)}`]
		machine.bots.folders = [
			{ bot: max, path: `/home/bea/bots/${max}`, name: "Max" },
			{ bot: scout, path: `/home/bea/bots/${scout}`, name: "Scout", here: true },
		]
		const { layer } = twoUp()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text(`/home/bea/bots/${max}`)).toExist()
			// one that still runs there is not to be deleted
			yield* page
				.expect(HtmlLocator.role("button", { name: "Delete the folder of Scout" }))
				.toBeAbsent()
			const dialog = HtmlLocator.role("dialog", { name: "Delete the folder of Max?" })
			const press = HtmlLocator.role("button", { name: "Delete the folder of Max" })
			yield* page.click(press)
			yield* page.click(Locator.inside(dialog, HtmlLocator.role("button", { name: "Cancel" })))
			assert.deepStrictEqual(machine.asks, [])
			yield* page.click(press)
			yield* page.click(Locator.inside(dialog, HtmlLocator.role("button", { name: "Delete" })))
			yield* page.expect(Locator.text("Deleted from this machine.")).toExist()
			yield* page.expect(press).toBeAbsent()
			// nothing puts it back, so nothing offers to
			yield* page.expect(HtmlLocator.role("button", { name: "Undo" })).toBeAbsent()
			assert.deepStrictEqual(machine.asks, [{ _tag: "DeleteBotFolder", bot: max }])
		}).pipe(Effect.scoped, Effect.provide([layer, door, ...machine.layers]), Effect.runPromise)
	})

	it("tells two accounts of one agent apart: what is set for each by name, and its own test", async () => {
		const machine = arranged()
		const command = "omp acp"
		machine.agents.kept = [
			{ id: "omp", name: "omp", command },
			{ id: "omp-work", name: "omp (work)", command, variables: ["OMP_CONFIG_DIR"] },
		]
		const { layer } = twoUp()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(Locator.text("Started with its own OMP_CONFIG_DIR", { exact: false }))
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Test the agent omp (work)" }))
			// said once, beside the one that was tested, though the other has the same command
			yield* page
				.expect(Locator.text("oh-my-pi 1.2 speaks the agent protocol", { exact: false }))
				.toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide([layer, door, ...machine.layers]), Effect.runPromise)
	})
})

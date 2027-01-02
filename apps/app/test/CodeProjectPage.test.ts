import { person } from "@kira/board/Values"
import { asking } from "@kira/board/Refused"
import { EditProject } from "../src/Kira.ts"
import { Deferred, Effect, Schema } from "effect"
import { LiveIssues } from "../src/LiveIssues.ts"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import { ToastProvider } from "effect/ui/kit"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CodeProjectPage } from "../src/CodeProjectPage.ts"
import { LookingProvider } from "../src/Looking.ts"
import { NowProvider } from "../src/Now.ts"
import { NOT_A_REPO } from "../src/RepoCheck.ts"
import { LIMIT_LABEL } from "../src/SpendWords.ts"
import { GetDoor } from "../src/settings/Door.ts"
import { codeHref, codeSessionHref } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The project page: a Code project's sessions, active first, its archived
// ones folded, an empty one pointing at starting.

const Stage = Html.component({
	name: "Stage",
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
						ToastProvider(h, {
							props: {},
							view: () =>
								LookingProvider(h, {
									key: "looking",
									view: () =>
										h.div.children(
											LiveIssues(h, { key: "live" }),
											CodeProjectPage(h, { key: "page", props: { project: "p1" } }),
										),
								}),
						}),
				}),
		}),
})

describe("a Code project's page", () => {
	it("an empty project says so, with the way to start", async () => {
		const door = GetDoor.toLayer(Effect.succeed(() => Effect.succeed({ url: null })))
		const { layer } = world(
			(made) => {
				made.people.join(BEA, "Bea", person(BEA, 1))
				made.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
			},
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("No sessions yet.")).toExist()
			yield* page.expect(HtmlLocator.role("combobox", { name: "Start a session" })).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
	})

	it("a viewer reads it, and is offered nothing that starts, sets or deletes", async () => {
		const ADA = "ada@example.com"
		const { board, layer } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.people.join(ADA, "Ada", person(ADA, 1), true)
			made.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
			made.code.host({ id: "s1", title: "Old", prompt: "Go", project: "p1" }, person(BEA, 3), "k2")
			made.code.edit("s1", "archived", false, true, person(BEA, 4), "k3")
		})
		board.people.setRole(ADA, "owner", person(BEA, 5))
		board.people.setRole(BEA, "viewer", person(ADA, 6))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("No sessions yet.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Archived (1)" }))
			yield* page.expect(HtmlLocator.role("button", { name: /^Old/u })).toExist()
			for (const name of ["Settings", "Coding sessions", /^Restore/u, /^Delete/u]) {
				yield* page.expect(HtmlLocator.role("button", { name })).toBeAbsent()
			}
			yield* page.expect(HtmlLocator.role("combobox", { name: "Start a session" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("a project that is not there says so, and offers no session to start", async () => {
		const { layer } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("There's no such project in Code")).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Go to Code" }))
				.toHaveAttribute("href", codeHref())
			yield* page.expect(HtmlLocator.role("combobox", { name: "Start a session" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lists its sessions, its person's first", async () => {
		const { layer } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "k1")
			made.code.host({ id: "s1", title: "Mine", prompt: "Go", project: "p1" }, person(BEA, 3), "k2")
			made.code.host(
				{ id: "s2", title: "Theirs", prompt: "Go", project: "p1" },
				person("cy@example.com", 3),
				"k3",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("Mine")).toExist()
			yield* page.expect(Locator.text("Theirs")).toExist()
			yield* page.expect(Locator.text("Archived (0)")).toBeAbsent()
			// each says how it stands in the list's own words, and whose a teammate's is
			yield* page.expect(HtmlLocator.role("link", { name: /^Mine, Starting/u })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: /^Theirs, .*Starting/u })).toExist()
			yield* page.expect(Locator.text("cy")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("deletes an archived session of its own only after a confirm, and keeps it on Keep", async () => {
		const { layer, board } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "k1")
			made.code.host({ id: "s1", title: "Old", prompt: "Go", project: "p1" }, person(BEA, 3), "k2")
			made.code.edit("s1", "archived", false, true, person(BEA, 4), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Archived (1)" }))
			const first = HtmlLocator.role("button", { name: /^Delete Old/u })
			yield* page.click(first)
			// asked, not done: it is still there, with a way back
			yield* page.expect(HtmlLocator.role("button", { name: /^Confirm delete Old/u })).toExist()
			// the sentence is on the screen, not only in a label
			yield* page.expect(Locator.text("Its chat and saved work are removed for good.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Keep" }))
			yield* page.expect(first).toExist()
			yield* page.click(first)
			yield* page.click(HtmlLocator.role("button", { name: /^Confirm delete Old/u }))
			yield* page.expect(Locator.text("Old")).toBeAbsent()
			assert.isUndefined(board.code.get("s1"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-1477: what a machine does about a deleted session is said, and when it will
	describe("deleting an archived session that ran on a machine", () => {
		const machine = `machine_${"a".repeat(32)}`
		const seeded = (up: ReadonlyArray<string>) =>
			world(
				(made) => {
					made.people.join(BEA, "Bea", person(BEA, 1))
					made.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "k1")
					made.machines.connect({ id: machine, name: "Studio" }, person(BEA, 2))
					made.machines.saidAcp(machine, true)
					made.code.start(
						{ id: "s1", title: "Old", project: "p1", machine, harness: "acp" },
						person(BEA, 3),
						"k2",
					)
					made.code.edit("s1", "archived", false, true, person(BEA, 4), "k3")
				},
				[],
				{ environments: [], vaults: [] },
				null,
				up,
			)
		const asked = (up: ReadonlyArray<string>, said: string) =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Stage, {})
				yield* page.click(HtmlLocator.role("button", { name: "Archived (1)" }))
				yield* page.click(HtmlLocator.role("button", { name: /^Delete Old/u }))
				yield* page.expect(Locator.text(said)).toExist()
			}).pipe(Effect.scoped, Effect.provide(seeded(up).layer), Effect.runPromise)

		it("says its machine deletes the folder, the branch and what was not pushed, once it is back when it is away", () =>
			asked(
				[],
				"Its chat and saved work are removed for good, and its machine deletes the folder and the branch made for it, with any work there that was not pushed, once it is back.",
			))

		it("says its machine deletes them, when it is up", () =>
			asked(
				[machine],
				"Its chat and saved work are removed for good, and its machine deletes the folder and the branch made for it, with any work there that was not pushed.",
			))
	})

	it("restores an archived session of its own: it leaves the Archived list", async () => {
		const { layer, board } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "k1")
			made.code.host({ id: "s1", title: "Old", prompt: "Go", project: "p1" }, person(BEA, 3), "k2")
			made.code.edit("s1", "archived", false, true, person(BEA, 4), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Archived (1)" }))
			yield* page.click(HtmlLocator.role("button", { name: "Restore Old" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Archived (1)" })).toBeAbsent()
			assert.isFalse(board.code.get("s1")?.archived)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("archives a project only after saying what it does, leaves its sessions readable, and takes the person to Code", async () => {
		const { layer, board } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
			made.code.host({ id: "s1", title: "Mine", prompt: "Go", project: "p1" }, person(BEA, 3), "k2")
		})
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Settings" }))
			yield* page.click(HtmlLocator.role("button", { name: "Archive project" }))
			// asked, not done: what it does is on the screen, and nothing has changed yet
			yield* page
				.expect(
					Locator.text(
						"It leaves the sidebar and Code's list. Its sessions stay readable, and Restore brings it back.",
					),
				)
				.toExist()
			assert.isFalse(board.projects.get("p1")?.archived)
			yield* page.click(HtmlLocator.role("button", { name: "Keep" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Archive project" })).toExist()
			assert.isFalse(board.projects.get("p1")?.archived)
			yield* page.click(HtmlLocator.role("button", { name: "Archive project" }))
			yield* page.click(HtmlLocator.role("button", { name: "Confirm archive project" }))
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isTrue(board.projects.get("p1")?.archived)
		assert.strictEqual(at, codeHref())
		assert.isFalse(board.code.get("s1")?.archived)
	})

	it("an archived project says so and offers Restore, which brings it back", async () => {
		const { layer, board } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
			made.projects.edit("p1", "archived", false, true, person(BEA, 3), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("This project is archived.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Settings" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Archive project" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Restore project" }))
			yield* page.expect(Locator.text("This project is archived.")).toBeAbsent()
			assert.isFalse(board.projects.get("p1")?.archived)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("its Settings show where it is on each of their machines, when it has a repository", async () => {
		const STUDIO = `machine_${"a".repeat(32)}`
		const { layer } = world(
			(made) => {
				made.people.join(BEA, "Bea", person(BEA, 1))
				made.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
				made.machines.saidAcp(STUDIO, true)
				made.projects.create(
					{ id: "p1", title: "Web", repo: "https://github.com/acme/web", code: true },
					person(BEA, 3),
					"k1",
				)
			},
			[],
			undefined,
			undefined,
			[STUDIO],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Settings" }))
			yield* page.expect(HtmlLocator.role("group", { name: "Folders on your machines" })).toExist()
			yield* page.expect(HtmlLocator.role("group", { name: "Folder on Studio" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it.each([
		["title", "Name", "Web", "Spring", "Summer"],
		["repo", "Repository", null, "https://github.com/acme/web", "https://github.com/acme/mobile"],
	] as const)(
		"keeps an intervening %s edit when Settings refreshes during typing",
		async (field, label, original, theirs, mine) => {
			const { layer, board, pulse } = world((made) => {
				made.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
			})
			const input = HtmlLocator.label(label)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Stage, {})
				yield* page.click(HtmlLocator.role("button", { name: "Settings" }))
				yield* page.type(input, mine)
				board.projects.edit("p1", field, original, theirs, person(BEA, 3), "second")
				yield* pulse
				yield* TestHost.settle
				yield* TestClock.adjust("2 seconds")
				yield* TestHost.settle
				yield* page.type(input, mine + "2")
				yield* page.change(input, mine + "2")
				assert.strictEqual(board.projects.get("p1")?.[field], theirs)
				yield* page.expect(input).toHaveValue(mine + "2")
				yield* page
					.expect(Locator.text("changed while you were typing", { exact: false }))
					.toExist()
				yield* page.type(input, mine + "3")
				yield* page.change(input, mine + "3")
				assert.strictEqual(board.projects.get("p1")?.[field], mine + "3")
			}).pipe(Effect.scoped, Effect.provide([layer, TestClock.layer()]), Effect.runPromise)
		},
	)

	it("keeps typing over its own delayed save", async () => {
		const { layer, board } = world((made) => {
			made.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
		})
		const input = HtmlLocator.label("Name")
		const held = Deferred.makeUnsafe<void>()
		const edits = EditProject.toLayer(
			Effect.succeed(({ id, was, to }) =>
				Effect.andThen(
					Deferred.await(held),
					asking(() => {
						if (typeof was !== "string" || typeof to !== "string") {
							throw new Error("Expected a name")
						}
						return board.projects.edit(id, "title", was, to, person(BEA, 3), to)
					}),
				),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Settings" }))
			yield* page.type(input, "Spring")
			yield* page.change(input, "Spring")
			yield* page.type(input, "Spring launch")
			yield* Deferred.succeed(held, undefined)
			yield* TestHost.settle
			assert.strictEqual(board.projects.get("p1")?.title, "Spring")
			yield* page.expect(input).toHaveValue("Spring launch")
			yield* page.change(input, "Spring launch")
			assert.strictEqual(board.projects.get("p1")?.title, "Spring launch")
		}).pipe(Effect.scoped, Effect.provide([layer, edits]), Effect.runPromise)
	})

	it("its Settings keep a repository's address, and what is none stays to be put right", async () => {
		const { layer, board } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
		})
		const held = () => board.projects.get("p1")?.repo ?? null
		const repo = HtmlLocator.label("Repository")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Settings" }))
			yield* page.type(repo, "not a repo")
			yield* page.change(repo, "not a repo")
			yield* page.expect(Locator.text(NOT_A_REPO)).toExist()
			yield* page.expect(repo).toHaveValue("not a repo")
			yield* page.type(repo, "github.com/acme/web.git")
			yield* page.change(repo, "github.com/acme/web.git")
			yield* page.expect(repo).toHaveValue("https://github.com/acme/web")
			yield* page.expect(Locator.text(NOT_A_REPO)).toBeAbsent()
			assert.strictEqual(held(), "https://github.com/acme/web")
			// SEEN: emptied, it was refused, so a project could never let its repository go
			yield* page.type(repo, "")
			yield* page.change(repo, "")
			yield* page.expect(repo).toHaveValue("")
			assert.isNull(held())
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("a settings form has the keyboard when it opens, and its button when it closes", async () => {
		const { layer } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Coding sessions" }))
			for (const [opener, field] of [
				["Set base branch", "Base branch"],
				["Limit what each session may spend", LIMIT_LABEL],
				["Set up session folders", "Setup script"],
			] as const) {
				yield* page.click(HtmlLocator.role("button", { name: opener }))
				yield* page.expect(HtmlLocator.label(field)).toBeFocused()
				yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
				yield* page.expect(HtmlLocator.role("button", { name: opener })).toBeFocused()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says what its sessions start with as the project's page does, and to a viewer to read", async () => {
		const ADA = "ada@example.com"
		const { board, layer } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.people.join(ADA, "Ada", person(ADA, 1), true)
			made.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
			made.projects.edit("p1", "base_branch", null, "develop", person(BEA, 3), "k2")
		})
		const said = Locator.text("Set for each one: starts from develop.")
		const change = HtmlLocator.role("button", { name: /base branch$/u })
		const coding = HtmlLocator.role("button", { name: "Coding sessions" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(said).toExist()
			yield* page.click(coding)
			yield* page.expect(HtmlLocator.role("button", { name: "Remove base branch" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		board.people.setRole(ADA, "owner", person(BEA, 5))
		board.people.setRole(BEA, "viewer", person(ADA, 6))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(said).toExist()
			yield* page.click(coding)
			yield* page.expect(Locator.text("Base branch: develop")).toExist()
			yield* page.expect(change).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("its Settings keep no folder for a project with no repository", async () => {
		const { layer } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Settings" }))
			yield* page.expect(Locator.text("On your machines:", { exact: false })).toExist()
			yield* page
				.expect(HtmlLocator.role("group", { name: "Folders on your machines" }))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("starting a session from the project page takes the person to it", async () => {
		const door = GetDoor.toLayer(Effect.succeed(() => Effect.succeed({ url: null })))
		const { board, layer } = world(
			(made) => {
				made.people.join(BEA, "Bea", person(BEA, 1))
				made.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
			},
			["sonnet"],
		)
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const prompt = HtmlLocator.role("combobox", { name: "Start a session" })
			yield* page.type(prompt, "Fix the login bug")
			yield* page.keydown(prompt, "Enter")
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide([layer, door]), Effect.runPromise)
		const [session] = board.code.list(BEA, {}, { take: 10 }).entries
		assert.strictEqual(at, codeSessionHref(session?.id ?? ""))
	})
})

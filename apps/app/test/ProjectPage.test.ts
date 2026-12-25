import { promptsHeld } from "@kira/board/SavedPrompts"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { automateHref, inProject } from "../src/AutomateLink.ts"
import { ArrangeMachine } from "../src/MachineSetup.ts"
import { CodeHostSettings } from "../src/CodeRun.ts"
import { ProjectPage, TIME_LIMIT_NOTE } from "../src/ProjectPage.ts"
import { NOT_A_REPO } from "../src/RepoCheck.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A project's page on a real board in memory: what is on the project is a row of small
// controls until a part holds something, and its history and its thread are one stream.

/** The project's page as the shell draws it: under the words, the clock and the toasts. */
const TheProject = Html.component({
	name: "TheProject",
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
							view: () => ProjectPage(h, { key: "page", props: { id: "p1" } }),
						}),
				}),
		}),
})

const heading = (name: string) => HtmlLocator.role("heading", { name })

/** A workspace with the project "p1", and a host with these models, an environment and two vaults. */
const seeded = (models: ReadonlyArray<string>) =>
	world(
		(board) => {
			board.projects.create({ id: "p1", title: "Launch", code: true }, person(BEA, 2), "k1")
		},
		models,
		{
			environments: [{ id: "env_node", name: "Node 24" }],
			vaults: [
				{ id: "vault_gh", name: "GitHub" },
				{ id: "vault_npm", name: "npm" },
			],
		},
	)

describe("a project's page", () => {
	it("keeps empty parts to small controls and tells its history in one stream", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
			board.messages.post(
				{ id: "m1", homeType: "project", home: "p1", body: "Shipping Friday" },
				person(BEA, 3),
				"k2",
			)
		})
		const services = withOutside(layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.expect(HtmlLocator.label("Project name")).toHaveValue("Launch")
			// nothing on it yet: no headed sections, a control each
			yield* page.expect(heading("Docs")).toBeAbsent()
			yield* page.expect(heading("Links")).toBeAbsent()
			yield* page.expect(Locator.text("No files yet")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "New doc" })).toExist()
			// one stream under one heading: what was said sits with what changed
			yield* page.expect(heading("Activity")).toHaveCount(1)
			yield* page.expect(heading("Thread")).toBeAbsent()
			yield* page.expect(Locator.text("Shipping Friday")).toExist()
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1339): every project page asked the agents' host for its environments, and
	// where none is set up each load logged a 503
	it("asks the agents' host only for a project that codes", async () => {
		for (const [made, asked] of [
			[{ title: "Plain" }, 0],
			[{ title: "Coding", code: true }, 1],
		] as const) {
			const { layer } = world((board) => {
				board.projects.create({ id: "p1", ...made }, person(BEA, 2), "k1")
			})
			let hosts = 0
			const counting = CodeHostSettings.toLayer(
				Effect.succeed(() =>
					Effect.sync(() => {
						hosts += 1
						return { environments: [], vaults: [] }
					}),
				),
			)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheProject, {})
				yield* page.expect(HtmlLocator.label("Project name")).toHaveValue(made.title)
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(withOutside(layer), counting)),
				Effect.runPromise,
			)
			assert.strictEqual(hosts > 0, asked > 0, made.title)
		}
	})

	it("keeps saved prompts: adds, changes and removes one, and says why one can't be kept", async () => {
		const { board, layer } = world((made) => {
			made.projects.create({ id: "p1", title: "Launch", code: true }, person(BEA, 2), "k1")
		})
		const held = () => promptsHeld(board.projects.get("p1")?.prompts)
		const button = (name: string) => HtmlLocator.role("button", { name })
		const name = HtmlLocator.label("Prompt's name")
		const text = HtmlLocator.label("Prompt's text")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(button("Coding sessions"))
			yield* page.expect(heading("Saved prompts")).toBeAbsent()
			yield* page.click(button("New saved prompt"))
			yield* page.type(name, "Tidy up")
			yield* page.type(text, "Remove what is unused.")
			yield* page.click(button("Save"))
			yield* page.expect(HtmlLocator.role("listitem", { name: "Tidy up" })).toExist()
			assert.deepStrictEqual(held(), {
				_tag: "Held",
				prompts: [{ name: "Tidy up", text: "Remove what is unused." }],
			})
			// two of one name would leave "/" a question
			yield* page.click(button("New saved prompt"))
			yield* page.type(name, "tidy up")
			yield* page.type(text, "Another")
			yield* page.click(button("Save"))
			yield* page.expect(Locator.text("There's already a saved prompt of that name.")).toExist()
			yield* page.click(button("Cancel"))
			yield* page.click(button("Edit Tidy up"))
			yield* page.type(text, "Remove dead code.")
			yield* page.click(button("Save"))
			yield* page.expect(text).toBeAbsent()
			assert.deepStrictEqual(held(), {
				_tag: "Held",
				prompts: [{ name: "Tidy up", text: "Remove dead code." }],
			})
			yield* page.click(button("Remove Tidy up"))
			yield* page.expect(heading("Saved prompts")).toBeAbsent()
			assert.isNull(board.projects.get("p1")?.prompts)
			yield* page.expect(Locator.text("changed the saved prompts")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("gives each new session a spending limit and an effort, recorded like any change of it", async () => {
		const { board, layer } = world((made) => {
			made.projects.create({ id: "p1", title: "Launch", code: true }, person(BEA, 2), "k1")
		})
		const button = (name: string) => HtmlLocator.role("button", { name })
		const limit = HtmlLocator.role("textbox", { name: "Spend at most, in dollars" })
		const held = () => [board.projects.get("p1")?.spend_limit, board.projects.get("p1")?.effort]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(button("Coding sessions"))
			yield* page.click(button("Limit what each session may spend"))
			yield* page.type(limit, "lots")
			yield* page.click(button("Save"))
			yield* page
				.expect(Locator.text("A spending limit is an amount in dollars", { exact: false }))
				.toExist()
			yield* page.type(limit, "5")
			yield* page.change(HtmlLocator.label("Effort"), "high")
			yield* page.click(button("Save"))
			yield* page.expect(Locator.text("At most $5.00 each, high effort.")).toExist()
			assert.deepStrictEqual(held(), [5_000_000, "high"])
			yield* page.expect(Locator.text("set the spending limit to $5.00")).toExist()
			yield* page.click(button("Edit what each session may spend"))
			yield* page.type(limit, "")
			yield* page.click(button("Save"))
			yield* page.expect(Locator.text("No limit, high effort.")).toExist()
			assert.deepStrictEqual(held(), [null, "high"])
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("reviews repository scripts and saves only on explicit confirmation", async () => {
		const id = "machine_" + "a".repeat(32)
		const { layer, board } = world(
			(made) => {
				made.machines.connect({ id, name: "Studio" }, person(BEA, 2))
				made.projects.create({ id: "p1", title: "Launch", code: true }, person(BEA, 3), "k1")
			},
			[],
			undefined,
			undefined,
			[id],
		)
		const source = {
			folder: "/web",
			revision: "a".repeat(40),
			scripts: { setup_script: "echo hello" },
		}
		let reads = 0
		const machine = ArrangeMachine.toLayer(
			Effect.succeed(({ change }) =>
				Effect.sync(() => {
					reads++
					if (change._tag === "Defaults" && change.confirm) {
						board.projects.importScripts("p1", change.confirm, person(BEA, 5), "import")
					}
					return { _tag: "Defaults", source } as const
				}),
			),
		)
		const button = (name: string) => HtmlLocator.role("button", { name })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(button("Coding sessions"))
			assert.strictEqual(reads, 0)
			yield* page.click(button("Review repository scripts on Studio"))
			yield* page.expect(Locator.text("echo hello")).toExist()
			yield* page.click(button("Cancel import"))
			assert.isNull(board.projects.get("p1")?.setup_script ?? null)
			yield* page.click(button("Review repository scripts on Studio"))
			yield* page.click(button("Apply scripts"))
			yield* page.expect(button("Remove setup script")).toExist()
			assert.strictEqual(board.projects.get("p1")?.setup_script, "echo hello")
		}).pipe(Effect.scoped, Effect.provide([withOutside(layer), machine]), Effect.runPromise)
	}, 30_000)
	it("keeps what makes its new folders ready: a script, and files from inside the repository", async () => {
		const { board, layer } = world((made) => {
			made.projects.create({ id: "p1", title: "Launch", code: true }, person(BEA, 2), "k1")
		})
		const held = () => [
			board.projects.get("p1")?.setup_script,
			board.projects.get("p1")?.copy_files,
		]
		const button = (name: string) => HtmlLocator.role("button", { name })
		const script = HtmlLocator.role("textbox", { name: "Setup script" })
		const copies = HtmlLocator.role("textbox", { name: "Files to copy" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(button("Coding sessions"))
			yield* page.expect(heading("Session folders")).toBeAbsent()
			yield* page.click(button("Set up session folders"))
			yield* page.type(script, "bun install")
			yield* page.click(button("Save"))
			yield* page.expect(script).toBeAbsent()
			yield* page.click(button("Add files to copy"))
			yield* page.type(copies, ".env\n../other/.env")
			yield* page.click(button("Save"))
			yield* page.expect(Locator.text("files come from inside the repository only")).toExist()
			assert.deepStrictEqual(held(), ["bun install", null])
			yield* page.type(copies, ".env\nkeys/*.json")
			yield* page.click(button("Save"))
			yield* page.expect(copies).toBeAbsent()
			const folders = HtmlLocator.role("textbox", { name: "Folders to check out" })
			yield* page.click(button("Add folders to check out"))
			yield* page.type(folders, "apps/*")
			yield* page.click(button("Save"))
			yield* page.expect(Locator.text("name folders from the top of the repository")).toExist()
			assert.isNull(board.projects.get("p1")?.checkout_paths ?? null)
			yield* page.type(folders, "apps/web\npackages/ui/")
			yield* page.click(button("Save"))
			yield* page.expect(folders).toBeAbsent()
			assert.strictEqual(board.projects.get("p1")?.checkout_paths, "apps/web\npackages/ui/")
			assert.deepStrictEqual(held(), ["bun install", ".env\nkeys/*.json"])
			yield* page.click(button("Remove setup script"))
			yield* page.expect(Locator.text("Setup script: none")).toExist()
			assert.deepStrictEqual(held(), [null, ".env\nkeys/*.json"])
			yield* page.expect(Locator.text("changed the setup script")).toExist()
			yield* page.expect(Locator.text("removed the setup script")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("keeps what is done as a session is archived: a script, and whether its branch goes", async () => {
		const { board, layer } = world((made) => {
			made.projects.create({ id: "p1", title: "Launch", code: true }, person(BEA, 2), "k1")
			made.projects.edit("p1", "archive_script", null, "docker compose stop", person(BEA, 3), "k2")
		})
		const button = (name: string) => HtmlLocator.role("button", { name })
		const script = HtmlLocator.role("textbox", { name: "Archive script" })
		const goes = HtmlLocator.role("checkbox", {
			name: "Delete a session's branch when it is archived, if all of it is on the remote",
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(button("Coding sessions"))
			yield* page.click(button("Edit archive script"))
			yield* page.type(script, "docker compose down")
			yield* page.click(button("Save"))
			yield* page.expect(script).toBeAbsent()
			assert.strictEqual(board.projects.get("p1")?.archive_script, "docker compose down")
			yield* page.click(goes)
			yield* page.expect(goes).toBeChecked()
			assert.isTrue(board.projects.get("p1")?.delete_branch)
			yield* page
				.expect(Locator.text("set branches to be deleted when their sessions are archived"))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("keeps the branch its new sessions start from, a git branch's name, and none is the repository's own", async () => {
		const { board, layer } = world((made) => {
			made.projects.create({ id: "p1", title: "Launch", code: true }, person(BEA, 2), "k1")
		})
		const button = (name: string) => HtmlLocator.role("button", { name })
		const branch = HtmlLocator.role("textbox", { name: "Base branch" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(button("Coding sessions"))
			yield* page.expect(Locator.text("Base branch: the repository's default")).toExist()
			yield* page.click(button("Set base branch"))
			// what is no branch's name is not kept, and what was written stays to be mended
			yield* page.type(branch, "--evil")
			yield* page.click(button("Save"))
			yield* page.expect(Locator.text("is not a branch name")).toExist()
			assert.isNull(board.projects.get("p1")?.base_branch ?? null)
			yield* page.type(branch, "develop")
			yield* page.click(button("Save"))
			yield* page.expect(branch).toBeAbsent()
			assert.strictEqual(board.projects.get("p1")?.base_branch, "develop")
			yield* page.expect(Locator.text("Base branch: develop")).toExist()
			yield* page.expect(Locator.text("changed the base branch")).toExist()
			yield* page.click(button("Remove base branch"))
			yield* page.expect(Locator.text("Base branch: the repository's default")).toExist()
			assert.isNull(board.projects.get("p1")?.base_branch ?? null)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("keeps the repositories its sessions work on beside its own, once each is an address", async () => {
		const { board, layer } = world((made) => {
			made.projects.create(
				{ id: "p1", title: "Launch", code: true, repo: "https://github.com/acme/web" },
				person(BEA, 2),
				"k1",
			)
		})
		const button = (name: string) => HtmlLocator.role("button", { name })
		const others = HtmlLocator.role("textbox", { name: "Other repositories" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(button("Coding sessions"))
			yield* page.expect(Locator.text("Other repositories: none")).toExist()
			yield* page.click(button("Add other repositories"))
			yield* page.type(others, "acme/api")
			yield* page.click(button("Save"))
			yield* page.expect(Locator.text("acme/api is not a repository's address")).toExist()
			assert.isNull(board.projects.get("p1")?.more_repos ?? null)
			yield* page.type(others, "https://github.com/acme/api next")
			yield* page.click(button("Save"))
			yield* page.expect(others).toBeAbsent()
			assert.strictEqual(board.projects.get("p1")?.more_repos, "https://github.com/acme/api next")
			yield* page.expect(Locator.text("Other repositories: 1")).toExist()
			yield* page.expect(Locator.text("acme/api from next")).toExist()
			yield* page.expect(Locator.text("changed the other repositories")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("keeps the script that starts its app, and removes it", async () => {
		const { board, layer } = world((made) => {
			made.projects.create({ id: "p1", title: "Launch", code: true }, person(BEA, 2), "k1")
		})
		const button = (name: string) => HtmlLocator.role("button", { name })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(button("Coding sessions"))
			yield* page.expect(button("Set up session folders")).toExist()
			yield* page.expect(heading("Run the app")).toBeAbsent()
			yield* page.click(button("Add a run script"))
			yield* page.type(
				HtmlLocator.role("textbox", { name: "Run script" }),
				"bun dev --port $KIRA_PORT",
			)
			yield* page.click(button("Save"))
			yield* page.expect(button("Remove run script")).toExist()
			assert.strictEqual(board.projects.get("p1")?.run_script, "bun dev --port $KIRA_PORT")
			yield* page.click(button("Remove run script"))
			yield* page.expect(heading("Run the app")).toBeAbsent()
			assert.isNull(board.projects.get("p1")?.run_script ?? null)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("puts what its sessions start with away behind a line that says what is set", async () => {
		const { board, layer } = world((made) => {
			made.projects.create({ id: "p1", title: "Launch", code: true }, person(BEA, 2), "k1")
			made.connections.start(
				{ id: "c1", owner: "workspace", server: "https://mcp.errors.example/v1" },
				person(BEA, 3),
				"k2",
			)
		})
		board.connections.checked(
			"c1",
			{ attempt: 1, ok: true, tools: [{ name: "find", description: "", readOnly: true }] },
			5,
		)
		board.connections.confirm(
			"c1",
			board.connections.get("c1")?.foundDigest ?? "",
			["find"],
			person(BEA, 6),
			"ok",
		)
		const button = (name: string) => HtmlLocator.role("button", { name })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page
				.expect(Locator.text("None is set, and none has to be.", { exact: false }))
				.toExist()
			yield* page.expect(button("Set base branch")).toBeAbsent()
			yield* page.click(button("Coding sessions"))
			yield* page.click(button("Set base branch"))
			yield* page.type(HtmlLocator.role("textbox", { name: "Base branch" }), "develop")
			// put away in the middle of it, what was written is still there
			yield* page.click(button("Coding sessions"))
			yield* page.expect(button("Save")).toBeAbsent()
			yield* page.click(button("Coding sessions"))
			yield* page.click(button("Save"))
			yield* page.expect(Locator.text("Base branch: develop")).toExist()
			yield* page.click(button("Coding sessions"))
			yield* page.expect(Locator.text("Set for each one: starts from develop.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		board.projects.edit(
			"p1",
			"tool_servers",
			null,
			JSON.stringify([{ _tag: "Connection", connection: "c1", values: [], on: true }]),
			person(BEA, 7),
			"k3",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page
				.expect(Locator.text("mcp.errors.example waits to be allowed in cloud sessions."))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("says its status once, in its side column", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Status: Backlog" })).toHaveCount(1)
			yield* page.expect(Locator.text("Backlog")).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("shows nothing for coding sessions on a project that is not one of Code's", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Status: Backlog" })).toExist()
			yield* page.expect(HtmlLocator.role("group", { name: "Settings" })).toBeAbsent()
			for (const name of ["New saved prompt", "Set up session folders", "Add a run script"]) {
				yield* page.expect(HtmlLocator.role("button", { name })).toBeAbsent()
			}
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("sets the repository whose pull requests move its issues on a project that is not one of Code's", async () => {
		const { board, layer } = world((made) => {
			made.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(HtmlLocator.role("button", { name: "Repository" }))
			yield* page.change(
				HtmlLocator.role("textbox", { name: "Repository" }),
				"https://github.com/acme/api",
			)
			yield* page
				.expect(HtmlLocator.role("button", { name: "Repository: github.com/acme/api" }))
				.toExist()
			assert.strictEqual(board.projects.get("p1")?.repo, "https://github.com/acme/api")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("links its Overview to its issues once, from the open issues", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.expect(HtmlLocator.role("link", { name: /issues →/u })).toHaveCount(1)
			yield* page
				.expect(HtmlLocator.role("link", { name: "All issues →" }))
				.toHaveAttribute("href", "/project/p1/issues")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("lists the project's automations on its Overview, and none when it has none", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
			board.automations.create(
				{ id: "a1", title: "Post launch notes", project: "p1" },
				person(BEA, 3),
				"a1",
			)
			board.automations.create({ id: "a2", title: "Elsewhere" }, person(BEA, 3), "a2")
		})
		const services = withOutside(layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.expect(heading("Automations")).toExist()
			yield* page.expect(Locator.text("Post launch notes")).toExist()
			yield* page.expect(Locator.text("Elsewhere")).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("link", { name: "New automation" }))
				.toHaveAttribute("href", automateHref(inProject("p1")))
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it("names the passwords and keys picked, not kira's own vault for its secrets", async () => {
		const { board, layer } = seeded(["anthropic/claude"])
		board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(BEA, 3), "k2")
		board.projects.edit("p1", "vaults", null, "vlt_own", person(BEA, 4), "k3")
		const row = (words: string) =>
			HtmlLocator.role("button", { name: `Passwords and keys: ${words}` })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(row("none"))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "GitHub" }))
			yield* page.expect(row("GitHub")).toExist()
			// a pick leaves kira's own where it was
			assert.strictEqual(board.projects.get("p1")?.vaults, "vlt_own vault_gh")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN in a browser: no priority read "---" here and three faint bars on an issue's page
	it("marks no priority as an issue's page does: faint bars, not dashes", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
		})
		const priority = HtmlLocator.role("button", { name: "Priority: No priority" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.expect(Locator.inside(priority, Locator.text("---"))).toBeAbsent()
			yield* page
				.expect(Locator.inside(priority, HtmlLocator.role("img", { name: "Priority" })))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("keeps the project's repository: a pasted address is tidied and saved, and what is not one is said", async () => {
		const { board, layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch", code: true }, person(BEA, 2), "k1")
		})
		const repo = HtmlLocator.role("textbox", { name: "Repository" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			// a row like the other properties: pressed, its address is edited in its place, with the caret
			yield* page.expect(repo).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Repository" }))
			yield* page.expect(repo).toHaveValue("")
			yield* page.expect(repo).toBeFocused()
			// what is being typed stays while the page is drawn again, as it is when anything changes
			yield* page.type(repo, "https://github.com/acme/ap")
			yield* page.click(
				Locator.inside(
					HtmlLocator.role("complementary", { name: "Properties" }),
					HtmlLocator.role("button", { name: "Priority: No priority" }),
				),
			)
			yield* page.expect(repo).toHaveValue("https://github.com/acme/ap")
			yield* page.change(repo, "acme/api")
			yield* page.expect(Locator.text(NOT_A_REPO)).toExist()
			assert.strictEqual(board.projects.get("p1")?.repo, null)
			// what is not an address stays in the field, to be put right
			yield* page.focus(repo)
			yield* page.blur(repo)
			yield* page.expect(repo).toExist()
			yield* page.change(repo, "https://github.com/acme/api.git")
			assert.strictEqual(board.projects.get("p1")?.repo, "https://github.com/acme/api")
			// saved, the row is back, saying the address
			yield* page.expect(repo).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Repository: github.com/acme/api" }))
				.toExist()
			// emptied, the project has none again
			yield* page.click(HtmlLocator.role("button", { name: "Repository: github.com/acme/api" }))
			yield* page.expect(repo).toHaveValue("https://github.com/acme/api")
			yield* page.change(repo, "")
			assert.strictEqual(board.projects.get("p1")?.repo, null)
			yield* page.expect(HtmlLocator.role("button", { name: "Repository" })).toExist()
			// Escape leaves the field as it was
			yield* page.click(HtmlLocator.role("button", { name: "Repository" }))
			yield* page.type(repo, "half")
			yield* page.keydown(repo, "Escape")
			yield* page.expect(repo).toBeAbsent()
			assert.strictEqual(board.projects.get("p1")?.repo, null)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("reads where its sessions run to someone who may not say it, and names who does", async () => {
		const hosted = seeded(["sonnet"])
		const ada = "ada@example.com"
		hosted.board.people.invite(ada, person(BEA, 3))
		hosted.board.people.join(ada, "Ada", person(ada, 3))
		hosted.board.projects.edit(
			"p1",
			"repo",
			null,
			"https://github.com/acme/launch",
			person(BEA, 4),
			"r1",
		)
		hosted.board.projects.edit("p1", "lead", null, ada, person(BEA, 5), "l1")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page
				.expect(
					Locator.text("Only Ada, who leads this project, sets where its code runs", {
						exact: false,
					}),
				)
				.toExist()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Code runs on: the standard set-up" }))
				.toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Cloud environment: Not set" }))
			yield* page.expect(HtmlLocator.label("Apt packages")).toBeDisabled()
			// anyone's to say
			yield* page.expect(HtmlLocator.role("button", { name: "Time limit: 1 hour" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(hosted.layer)), Effect.runPromise)
	})

	// SEEN in a bug bash: a plain project, no code to it, said "Runs on: kira's default" and
	// "Secrets: none". Both are about its coding sessions, which work on its repository: they are
	// there once it has one, in words a first-day reader follows
	it("picks where its code runs and the keys it gets from what the host has, only with a host and a repository", async () => {
		const hosted = seeded(["sonnet"])
		// a project with no repository: neither row, though the host has both to pick from
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Repository" })).toExist()
			yield* page
				.expect(HtmlLocator.role("button", { name: /^Runs on|^Code runs on/u }))
				.toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("button", { name: /^Secrets|^Passwords and keys/u }))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(hosted.layer)), Effect.runPromise)
		hosted.board.projects.edit(
			"p1",
			"repo",
			null,
			"https://github.com/acme/launch",
			person(BEA, 3),
			"r1",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			// each row says what it is, beside its value, and more on hover
			yield* page
				.expect(
					Locator.and(
						HtmlLocator.role("button", { name: "Code runs on: the standard set-up" }),
						Locator.attr("title", /coding sessions start in/u),
					),
				)
				.toExist()
			// SEEN at 390 by the tester: no label said what the block was
			yield* page.expect(HtmlLocator.role("heading", { name: "Settings" })).toExist()
			// SEEN at 390: these rows and notes pushed the issues and the progress below the first screen.
			// They are a box of their own, which a narrow page puts after everything else; the project's
			// own properties are not in it
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("group", { name: "Settings" }),
						HtmlLocator.role("button", { name: "Code runs on: the standard set-up" }),
					),
				)
				.toExist()
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("group", { name: "Settings" }),
						HtmlLocator.role("button", { name: /^Status/u }),
					),
				)
				.toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Code runs on: the standard set-up" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Node 24" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Code runs on: Node 24" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Passwords and keys: none" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "GitHub" }))
			yield* page
				.expect(HtmlLocator.role("button", { name: "Passwords and keys: GitHub" }))
				.toExist()
			// how long a session of it may work: one hour until it says otherwise
			yield* page.click(HtmlLocator.role("button", { name: "Time limit: 1 hour" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "8 hours" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Time limit: 8 hours" })).toExist()
			// what it means is said under it
			yield* page.expect(Locator.text(TIME_LIMIT_NOTE)).toExist()
			// what never comes from its repository is said, with where to tick it
			yield* page
				.expect(Locator.text("kira hasn't heard these events from this repository yet"))
				.toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Open its webhooks" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Merge method: Squash" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Rebase" }))
		}).pipe(Effect.scoped, Effect.provide(withOutside(hosted.layer)), Effect.runPromise)
		assert.deepStrictEqual(
			[
				hosted.board.projects.get("p1")?.environment,
				hosted.board.projects.get("p1")?.vaults,
				hosted.board.projects.get("p1")?.session_hours,
				hosted.board.projects.get("p1")?.merge_method,
			],
			["env_node", "vault_gh", 8, "rebase"],
		)
		// no host: neither is offered
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Repository" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: /^Code runs on/u })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: /^Passwords and keys/u })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(seeded([]).layer)), Effect.runPromise)
	})
})

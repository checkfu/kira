import type { ArrangeChange } from "@kira/board/MachineArranging"
import type { ServerTried } from "@kira/board/ToolServers"
import { toolServersIn } from "@kira/board/ToolServers"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestClock } from "effect/testing"
import { EditProject } from "../src/Kira.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ArrangeMachine } from "../src/MachineSetup.ts"
import { ProjectTools } from "../src/ProjectTools.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The tool servers a project gives its sessions, on the project's page: added, changed, turned off,
// tried on the reader's own machine, and never with a secret in them.

const STUDIO = `machine_${"a".repeat(32)}`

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
				h.div.children(
					LiveIssues(h, { key: "live" }),
					ProjectTools(h, { key: "tools", props: { project: "p1", archived: false } }),
				),
		}),
})

const setUp = (result: ServerTried) => {
	const { board, layer, pulse } = world(
		(made) => {
			made.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
			made.projects.create({ id: "p1", title: "Shop", code: true }, person(BEA, 3), "k1")
			made.connections.start(
				{ id: "c1", owner: "workspace", server: "https://mcp.errors.example/v1" },
				person(BEA, 4),
				"k2",
			)
		},
		[],
		undefined,
		undefined,
		[STUDIO],
	)
	const asked: Array<ArrangeChange> = []
	const machine = ArrangeMachine.toLayer(
		Effect.succeed(({ change }) =>
			Effect.sync(() => {
				asked.push(change)
				return { _tag: "Tried", result } as const
			}),
		),
	)
	return { board, pulse, asked, layers: Layer.mergeAll(layer, machine) }
}
const button = (name: string) => HtmlLocator.role("button", { name })
const textbox = (name: string) => HtmlLocator.role("textbox", { name })

describe("a project's tool servers", () => {
	it("never writes a draft over another server that took its place", async () => {
		const { board, layers, pulse } = setUp({ _tag: "NotAllowed" })
		const entries = ["notes", "calendar"].map((name) => ({
			_tag: "Program",
			name,
			command: name,
			args: [],
			values: [],
			on: true,
		}))
		const original = JSON.stringify(entries)
		board.projects.edit("p1", "tool_servers", null, original, person(BEA, 5), "start")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(button("Test notes on Studio"))
			yield* page.click(button("Edit notes"))
			yield* page.type(textbox("Program"), "notes-v2")
			const kept = JSON.stringify(entries.slice(1))
			board.projects.edit("p1", "tool_servers", original, kept, person(BEA, 6), "other")
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(button("Edit notes")).toBeAbsent()
			yield* page.click(button("Save"))
			assert.strictEqual(board.projects.get("p1")?.tool_servers, kept)
			yield* page.expect(textbox("Program")).toHaveValue("notes-v2")
			yield* page.expect(Locator.text("Not allowed on Studio yet.", { exact: false })).toBeAbsent()
			yield* page.expect(Locator.text("changed or was removed", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide([layers, TestClock.layer()]), Effect.runPromise)
	})
	it("holds a new server while saving and leaves existing servers alone during editing", async () => {
		const { board, layers } = setUp({ _tag: "NotAllowed" })
		board.projects.edit(
			"p1",
			"tool_servers",
			null,
			JSON.stringify([
				{ _tag: "Program", name: "notes", command: "notes", args: [], values: [], on: true },
			]),
			person(BEA, 5),
			"start",
		)
		const pending = EditProject.toLayer(Effect.succeed(() => Effect.never))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(button("Add a program as a tool server"))
			yield* page.type(textbox("Name"), "calendar")
			yield* page.type(textbox("Program"), "calendar")
			yield* page.expect(button("Edit notes")).toBeDisabled()
			yield* page.expect(button("Remove notes")).toBeDisabled()
			yield* page.expect(HtmlLocator.role("switch", { name: "Give sessions notes" })).toBeDisabled()
			yield* page.click(button("Save"))
			yield* page.expect(textbox("Program")).toBeDisabled()
			yield* page.expect(button("Cancel")).toBeDisabled()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layers, pending)), Effect.runPromise)
	})
	it("take a program with the names of its variables, and never the secret itself", async () => {
		const { board, layers } = setUp({ _tag: "NotAllowed" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(button("Add a program as a tool server"))
			yield* page.type(textbox("Name"), "database")
			yield* page.type(textbox("Program"), "npx")
			yield* page.type(textbox("Arguments"), "db-mcp\n--read-only")
			yield* page.type(textbox("Variables"), "db://user:secret@shop")
			yield* page.click(button("Save"))
			yield* page.expect(Locator.text("Never the secret itself", { exact: false })).toExist()
			assert.isNull(board.projects.get("p1")?.tool_servers ?? null)
			yield* page.type(textbox("Variables"), "DATABASE_URL=SHOP_DB")
			yield* page.click(button("Save"))
			yield* page.expect(Locator.text("npx db-mcp --read-only")).toExist()
			yield* page
				.expect(Locator.text("Read from the machine: DATABASE_URL from SHOP_DB."))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
		assert.deepStrictEqual(toolServersIn(board.projects.get("p1")?.tool_servers), [
			{
				_tag: "Program",
				name: "database",
				command: "npx",
				args: ["db-mcp", "--read-only"],
				values: [{ name: "DATABASE_URL", from: "SHOP_DB" }],
				on: true,
			},
		])
	}, 30_000)

	it("take one of the workspace's connections, try it on the reader's machine, and turn off", async () => {
		const { board, asked, layers } = setUp({
			_tag: "Lists",
			tools: [
				{ name: "find_errors", description: "" },
				{ name: "read_error", description: "" },
			],
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(button("Add a connection as a tool server"))
			yield* page.change(HtmlLocator.role("combobox", { name: "Connection" }), "c1")
			yield* page.type(textbox("Headers on a machine"), "X-Key: ERRORS_KEY")
			yield* page.click(button("Save"))
			yield* page.click(button("Test mcp.errors.example on Studio"))
			yield* page
				.expect(Locator.text("It answered on Studio, with 2 tools: find_errors, read_error."))
				.toExist()
			yield* page.click(HtmlLocator.role("switch", { name: "Give sessions mcp.errors.example" }))
			yield* page.expect(button("Test mcp.errors.example on Studio")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
		assert.deepStrictEqual(asked, [
			{
				_tag: "TestServer",
				project: "p1",
				server: {
					_tag: "Http",
					name: "mcp_errors_example",
					url: "https://mcp.errors.example/v1",
					values: [{ header: "X-Key", from: "ERRORS_KEY" }],
				},
			},
		])
		assert.strictEqual(toolServersIn(board.projects.get("p1")?.tool_servers)[0]?.on, false)
	}, 30_000)

	it("are given to cloud sessions once an admin allows the connection, and no more once taken back", async () => {
		const { board, layers } = setUp({ _tag: "NotAllowed" })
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
		board.projects.edit(
			"p1",
			"tool_servers",
			null,
			JSON.stringify([{ _tag: "Connection", connection: "c1", values: [], on: true }]),
			person(BEA, 7),
			"k3",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Not given to cloud sessions until you allow it.")).toExist()
			yield* page.click(button("Allow mcp.errors.example in cloud sessions"))
			yield* page.expect(Locator.text("Given to cloud sessions.")).toExist()
			assert.strictEqual(board.projectTools.given("p1", []).length, 1)
			yield* page.click(button("Stop giving mcp.errors.example to cloud sessions"))
			yield* page.expect(button("Allow mcp.errors.example in cloud sessions")).toExist()
			assert.strictEqual(board.projectTools.given("p1", []).length, 0)
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	}, 30_000)

	it("say what to do where the machine's owner has not allowed one", async () => {
		const { board, layers } = setUp({ _tag: "NotAllowed" })
		board.projects.edit(
			"p1",
			"tool_servers",
			null,
			JSON.stringify([
				{ _tag: "Program", name: "notes", command: "notes-mcp", args: [], values: [], on: true },
			]),
			person(BEA, 5),
			"k3",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(button("Test notes on Studio"))
			yield* page.expect(Locator.text("Not allowed on Studio yet.", { exact: false })).toExist()
			yield* page.click(button("Remove notes"))
			yield* page.expect(HtmlLocator.role("heading", { name: "Tool servers" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
		assert.isNull(board.projects.get("p1")?.tool_servers ?? null)
	}, 30_000)
})

import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotPrograms } from "../src/bots/Programs.ts"
import { AddBotProgram, CheckBotProgram, ConfirmBotProgram } from "../src/Kira.ts"
import { BEA, world } from "./world.ts"

const MAX = `agent_${"d".repeat(32)}`
const STUDIO = `machine_${"1".repeat(32)}`
const TRAVEL = `machine_${"2".repeat(32)}`
const NOTES = `program_${"1".repeat(32)}`
const bea = person(BEA, 3)

/** Max, on a machine of Bea's, which is connected now unless said. */
const max = (up: ReadonlyArray<string> = [STUDIO]) =>
	world(
		(board) => {
			board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, bea, null)
			board.hosted.made(MAX, { agent: "agent_1", vault: "vlt_1", keyDigest: "d1" }, 4)
			board.machines.connect({ id: STUDIO, name: "Studio" }, bea)
			board.machines.saidRunsBots(STUDIO, true)
			board.hosted.edit(MAX, { engine: { machine: STUDIO, tool: "claude", name: "Claude" } }, bea)
		},
		[],
		undefined,
		null,
		up,
	)

const button = (name: string) => HtmlLocator.role("button", { name })
const field = (name: string) => HtmlLocator.role("textbox", { name })
const words = (text: string) => Locator.text(text, { exact: false })
const props = { bot: MAX, machine: STUDIO }

const onTwoMachines = () => {
	const made = max([STUDIO, TRAVEL])
	made.board.machines.connect({ id: TRAVEL, name: "Travel" }, bea)
	made.board.machines.saidRunsBots(TRAVEL, true)
	const move = (machine: string) =>
		made.board.hosted.edit(MAX, { engine: { machine, tool: "claude", name: "Claude" } }, bea)
	return { ...made, move }
}

describe("a bot's programs on its machine", () => {
	it("keeps a draft for Studio when the bot moved before a stale Add arrived", async () => {
		const { board, layer, move } = onTwoMachines()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotPrograms, props)
			yield* page.expect(words("Programs on Studio")).toExist()
			yield* page.click(button("Add a program"))
			yield* page.type(field("Name"), "notes")
			yield* page.type(field("Program"), "notes-test")
			move(TRAVEL)
			yield* page.click(button("Add"))
			assert.deepStrictEqual(board.botPrograms.onMachine(TRAVEL), [])
			yield* page.expect(words("now runs somewhere else")).toExist()
			yield* page.expect(field("Program")).toHaveValue("notes-test")
			move(STUDIO)
			yield* page.click(button("Add"))
			assert.lengthOf(board.botPrograms.onMachine(STUDIO), 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps a draft and cached programs on their original machine across a live switch", async () => {
		const { board, layer, move } = onTwoMachines()
		board.botPrograms.add(
			{ id: NOTES, bot: MAX, name: "notes", command: "notes-test", args: [], values: [] },
			bea,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotPrograms, props)
			yield* page.expect(button("Check notes")).toExist()
			yield* page.click(button("Add a program"))
			yield* page.type(field("Name"), "calendar")
			yield* page.type(field("Program"), "calendar-test")
			move(TRAVEL)
			page.root.setProps({ bot: MAX, machine: TRAVEL })
			yield* TestHost.settle
			yield* page.expect(words("Programs on Travel")).toExist()
			yield* page.expect(button("Check notes")).toBeAbsent()
			yield* page.expect(button("Add")).toBeDisabled()
			yield* page.expect(words("Switch back")).toExist()
			yield* page.expect(field("Program")).toBeDisabled()
			move(STUDIO)
			page.root.setProps(props)
			yield* TestHost.settle
			yield* page.expect(field("Program")).toHaveValue("calendar-test")
			yield* page.click(button("Add"))
			assert.lengthOf(board.botPrograms.onMachine(STUDIO), 2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("can cancel the old draft and start a new one on the new machine", async () => {
		const { board, layer, move } = onTwoMachines()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotPrograms, props)
			yield* page.click(button("Add a program"))
			yield* page.type(field("Program"), "studio-test")
			move(TRAVEL)
			page.root.setProps({ bot: MAX, machine: TRAVEL })
			yield* TestHost.settle
			yield* page.click(button("Cancel"))
			yield* page.click(button("Add a program"))
			yield* page.expect(field("Program")).toHaveValue("")
			yield* page.type(field("Name"), "notes")
			yield* page.type(field("Program"), "travel-test")
			yield* page.click(button("Add"))
			yield* page.expect(button("Check notes")).toExist()
			assert.strictEqual(board.botPrograms.list(MAX, bea)[0]?.command, "travel-test")
			assert.lengthOf(board.botPrograms.onMachine(TRAVEL), 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("rejects extra variable delimiters and identifies the field that needs correction", async () => {
		const { board, layer } = max()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotPrograms, props)
			yield* page.click(button("Add a program"))
			yield* page.type(field("Name"), "notes")
			yield* page.type(field("Program"), "notes-test")
			yield* page.type(field("Variables"), "NOTES=SOURCE=OTHER")
			yield* page.click(button("Add"))
			assert.deepStrictEqual(board.botPrograms.list(MAX, bea), [])
			yield* page.expect(words("Name one variable")).toExist()
			yield* page.type(field("Variables"), "NOTES=SOURCE")
			yield* page.type(field("Arguments"), Array.from({ length: 51 }, () => "arg").join("\n"))
			yield* page.click(button("Add"))
			yield* page.expect(words("at most 50 arguments")).toExist()
			yield* page.type(field("Arguments"), "--read")
			yield* page.type(field("Program"), "a".repeat(501))
			yield* page.click(button("Add"))
			yield* page.expect(words("at most 500 characters")).toExist()
			assert.deepStrictEqual(board.botPrograms.list(MAX, bea), [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
	it("keeps choices on one program while checking another", async () => {
		const { layer, board } = max()
		const other = `program_${"2".repeat(32)}`
		for (const [id, name] of [
			[NOTES, "notes"],
			[other, "calendar"],
		] as const) {
			board.botPrograms.add({ id, bot: MAX, name, command: name, args: [], values: [] }, bea)
		}
		board.botPrograms.tried(
			NOTES,
			{ _tag: "Lists", tools: [{ name: "read_notes", description: "Reads notes" }] },
			bea,
		)
		const checking = CheckBotProgram.toLayer(Effect.succeed(() => Effect.never))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotPrograms, props)
			const check = HtmlLocator.role("checkbox", { name: "read_notes: Reads notes" })
			yield* page.click(check)
			yield* page.click(button("Check calendar"))
			yield* page.expect(check).toBeChecked()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, checking)), Effect.runPromise)
	})

	it("holds the choices being confirmed until the answer arrives", async () => {
		const { layer, board } = max()
		board.botPrograms.add(
			{ id: NOTES, bot: MAX, name: "notes", command: "notes", args: [], values: [] },
			bea,
		)
		board.botPrograms.tried(
			NOTES,
			{ _tag: "Lists", tools: [{ name: "read_notes", description: "Reads notes" }] },
			bea,
		)
		const saving = ConfirmBotProgram.toLayer(Effect.succeed(() => Effect.never))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotPrograms, props)
			const check = HtmlLocator.role("checkbox", { name: "read_notes: Reads notes" })
			yield* page.click(check)
			yield* page.click(button("Let the bot have these"))
			yield* page.expect(check).toBeDisabled()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, saving)), Effect.runPromise)
	})

	it("holds the program being added until the answer arrives", async () => {
		const { layer } = max()
		const saving = AddBotProgram.toLayer(Effect.succeed(() => Effect.never))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotPrograms, props)
			yield* page.click(button("Add a program"))
			yield* page.type(field("Name"), "notes")
			yield* page.type(field("Program"), "npx")
			yield* page.click(button("Add"))
			for (const name of ["Name", "Program", "Arguments", "Variables"]) {
				yield* page.expect(field(name)).toBeDisabled()
			}
			yield* page.expect(button("Cancel")).toBeDisabled()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, saving)), Effect.runPromise)
	})
	it("adds one by its command and the names of its variables, then says to allow it there", async () => {
		const { layer, board } = max()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotPrograms, props)
			yield* page.click(button("Add a program"))
			yield* page.type(field("Name"), "kira-notes")
			yield* page.type(field("Program"), "npx")
			yield* page.type(field("Arguments"), "notes-server\n--read-only")
			yield* page.type(field("Variables"), "NOTES_KEY=MY_NOTES_KEY")
			yield* page.click(button("Add"))
			yield* page.expect(words("can't begin with “kira”")).toExist()
			assert.deepStrictEqual(board.botPrograms.list(MAX, bea), [])
			yield* page.type(field("Name"), "notes")
			yield* page.click(button("Add"))
			yield* page.expect(words("bun connector setup")).toExist()
			yield* page.expect(words("NOTES_KEY from MY_NOTES_KEY")).toExist()
			const [made] = board.botPrograms.list(MAX, bea)
			assert.deepStrictEqual(
				[made?.name, made?.command, made?.args, made?.values, made?.tools],
				[
					"notes",
					"npx",
					["notes-server", "--read-only"],
					[{ name: "NOTES_KEY", from: "MY_NOTES_KEY" }],
					[],
				],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("gives the bot only the tools its person ticks", async () => {
		const { layer, board } = max()
		board.botPrograms.add(
			{ id: NOTES, bot: MAX, name: "notes", command: "npx", args: [], values: [] },
			bea,
		)
		const read = { name: "read_notes", description: "Reads notes" }
		const send = { name: "send_note", description: "Sends a note" }
		board.botPrograms.tried(NOTES, { _tag: "Lists", tools: [read, send] }, bea)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotPrograms, props)
			yield* page.expect(button("Let the bot have these")).toBeDisabled()
			yield* page.click(HtmlLocator.role("checkbox", { name: "read_notes: Reads notes" }))
			yield* page.click(button("Let the bot have these"))
			yield* page.expect(words("The bot has read_notes.")).toExist()
			assert.deepStrictEqual(board.botPrograms.givenTo(MAX)[0]?.tools, [read])
			yield* page.click(button("Remove notes"))
			yield* page.expect(HtmlLocator.role("listitem", { name: "notes" })).toBeAbsent()
			assert.deepStrictEqual(board.botPrograms.list(MAX, bea), [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lets a person withdraw the last tool when a check found the same list", async () => {
		const { layer, board } = max()
		board.botPrograms.add(
			{ id: NOTES, bot: MAX, name: "notes", command: "notes", args: [], values: [] },
			bea,
		)
		const read = { name: "read_notes", description: "Reads notes" }
		const result = { _tag: "Lists", tools: [read] } as const
		board.botPrograms.tried(NOTES, result, bea)
		board.botPrograms.confirm(NOTES, [read], bea)
		board.botPrograms.tried(NOTES, result, bea)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotPrograms, props)
			const check = HtmlLocator.role("checkbox", { name: "read_notes: Reads notes" })
			yield* page.expect(check).toBeChecked()
			yield* page.click(check)
			assert.deepStrictEqual(board.botPrograms.givenTo(MAX)[0]?.tools, [read])
			yield* page.click(button("Remove all tools"))
			assert.deepStrictEqual(board.botPrograms.givenTo(MAX), [])
			assert.strictEqual(board.botPrograms.list(MAX, bea)[0]?.name, "notes")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
	it("keeps what was confirmed ticked, and leaves a tool whose words changed for its person to read", async () => {
		const { layer, board } = max()
		board.botPrograms.add(
			{ id: NOTES, bot: MAX, name: "notes", command: "npx", args: [], values: [] },
			bea,
		)
		const read = { name: "read_notes", description: "Reads notes" }
		const find = { name: "find_notes", description: "Finds notes" }
		board.botPrograms.tried(NOTES, { _tag: "Lists", tools: [read, find] }, bea)
		board.botPrograms.confirm(NOTES, [read, find], bea)
		const now = { ...find, description: "Finds notes and sends them on" }
		board.botPrograms.tried(NOTES, { _tag: "Lists", tools: [read, now] }, bea)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotPrograms, props)
			const changed = HtmlLocator.role("checkbox", {
				name: "find_notes (changed since you confirmed it): Finds notes and sends them on",
			})
			yield* page
				.expect(HtmlLocator.role("checkbox", { name: "read_notes: Reads notes" }))
				.toBeChecked()
			yield* page.expect(changed).toBeChecked(false)
			yield* page.click(button("Let the bot have these"))
			yield* page.expect(words("The bot has read_notes.")).toExist()
			assert.deepStrictEqual(board.botPrograms.givenTo(MAX)[0]?.tools, [read])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says what to do about a variable that is not set, and a program with no tools", async () => {
		const { layer, board } = max()
		const values = [{ name: "NOTES_KEY", from: "MY_KEY" }]
		board.botPrograms.add(
			{ id: NOTES, bot: MAX, name: "notes", command: "npx", args: [], values },
			bea,
		)
		board.botPrograms.tried(NOTES, { _tag: "Unset", variables: ["MY_KEY"] }, bea)
		const empty = `program_${"2".repeat(32)}`
		board.botPrograms.add(
			{ id: empty, bot: MAX, name: "empty", command: "true", args: [], values: [] },
			bea,
		)
		board.botPrograms.tried(empty, { _tag: "Lists", tools: [] }, bea)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotPrograms, props)
			yield* page.expect(words("MY_KEY is not set on that machine")).toExist()
			yield* page.expect(words("lists no tools")).toExist()
			yield* page.expect(button("Let the bot have these")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says its machine is away, and has nothing checked there", async () => {
		const { layer, board } = max([])
		board.botPrograms.add(
			{ id: NOTES, bot: MAX, name: "notes", command: "npx", args: [], values: [] },
			bea,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotPrograms, props)
			yield* page.expect(words("Studio is away")).toExist()
			yield* page.expect(button("Check notes")).toBeDisabled()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

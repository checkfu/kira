import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Effect, FileSystem, Schema } from "effect"

// `bun run lives`: each table of packages/board/test/*Life.test.ts, state by move, drawn as a
// Mermaid statechart. CI puts them in the run's summary; they are made from the tables each time
// and never kept. A table it cannot read whole fails it, so a chart never leaves a row out.

const TESTS = new URL("../packages/board/test", import.meta.url).pathname

class LifeUnread extends Schema.TaggedError<LifeUnread>()("LifeUnread", {
	message: Schema.String,
}) {}

/** A state, and where each move takes it. */
interface Row {
	readonly state: string
	readonly moves: ReadonlyArray<readonly [move: string, to: string]>
}

const TABLE = /^const (\w*TABLE) = \{\n(.*?)^\} satisfies/gmsu
const ROW = /^\t(?:"([^"]+)"|(\w+)): \{\n(.*?)^\t\},\n/gmsu
const MOVE = /^\t\t(?:"([^"]+)"|(\w+)):\s+"([^"]+)",\n/gmu

const rowsOf = (table: string): ReadonlyArray<Row> =>
	[...table.matchAll(ROW)].map(([, quoted, bare, moves = ""]) => ({
		state: quoted ?? bare ?? "",
		moves: [...moves.matchAll(MOVE)].map(
			([, name, word, to = ""]) => [name ?? word ?? "", to] as const,
		),
	}))

/** What of a table's text is no row, no move and no comment: nothing, once it is read whole. */
const unread = (table: string) =>
	table
		.replaceAll(/^\t*\/\/.*\n/gmu, "")
		.replaceAll(ROW, (_row, _quoted, _bare, moves: string) => moves.replaceAll(MOVE, ""))
		.trim()

/** The state an outcome is in: "Ended: failed" is Ended, where the table has no such state itself. */
const stateOf = (states: ReadonlyArray<string>, to: string) =>
	states.includes(to)
		? to
		: (states
				.filter((state) => to.startsWith(`${state} `) || to.startsWith(`${state}:`))
				.toSorted((one, other) => other.length - one.length)[0] ?? to)

/** Words as a label holds them: a colon or a semicolon would end it. */
const label = (words: string) =>
	words.replaceAll(";", ",").replaceAll(":", " -").replaceAll('"', "'")

/** The chart: an arrow for every move that leaves a state, those between the same two on one. */
const chart = (rows: ReadonlyArray<Row>) => {
	const states = rows.map((row) => row.state)
	const arrows = new Map<string, { from: string; to: string; moves: Array<string> }>()
	const nodes = new Set(states)
	for (const { state, moves } of rows) {
		for (const [move, outcome] of moves) {
			const to = stateOf(states, outcome)
			if (outcome.startsWith("refused: ") || to === state) {
				continue
			}
			nodes.add(to)
			const key = `${state}\n${to}`
			const arrow = arrows.get(key) ?? { from: state, to, moves: [] }
			arrow.moves.push(move)
			arrows.set(key, arrow)
		}
	}
	const ids = new Map([...nodes].map((state, n) => [state, `s${n}`]))
	return [
		"stateDiagram-v2",
		...[...ids].map(([state, id]) => `\tstate "${label(state)}" as ${id}`),
		...[...arrows.values()].map(
			({ from, to, moves }) =>
				`\t${ids.get(from)} --> ${ids.get(to)} : ${moves.map(label).join("<br>")}`,
		),
	].join("\n")
}

const lives = Effect.gen(function* () {
	const files = yield* FileSystem.FileSystem
	const names = (yield* files.readDirectory(TESTS)).filter((name) => name.endsWith("Life.test.ts"))
	yield* Console.log(
		"# Lives\n\nEvery move that changes a state, from the tables the tests check. A move that is refused or changes nothing is in the table only.",
	)
	for (const name of names.toSorted()) {
		const tables = [...(yield* files.readFileString(`${TESTS}/${name}`)).matchAll(TABLE)]
		if (tables.length === 0) {
			return yield* new LifeUnread({ message: `${name}: no table found in it` })
		}
		for (const [, called, table = ""] of tables) {
			const left = unread(table)
			if (left !== "") {
				return yield* new LifeUnread({ message: `${name}, ${called}: could not read\n${left}` })
			}
			const title = name.replace(".test.ts", "") + (called === "TABLE" ? "" : `, ${called}`)
			yield* Console.log(`\n## ${title}\n\n\`\`\`mermaid\n${chart(rowsOf(table))}\n\`\`\``)
		}
	}
})

NodeRuntime.runMain(
	lives.pipe(
		Effect.tapError((error) => Console.error(error.message)),
		Effect.provide(NodeServices.layer),
	),
	{ disableErrorReporting: true },
)

import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { makeRecords } from "../src/Records.ts"
import { rows } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { channelType } from "../src/Channels.ts"
import { memory } from "./sqlite.ts"

// What keeps kira's parts apart, checked over the whole repo on every run. The board is the core;
// `wire` is the one contract the apps share. An app imports the core and the contract and never
// another app, by name or by path; the board imports nothing of kira's. Each rule is shown to
// catch a planted violation, so a checker that quietly passes everything fails here. Only what
// ships is held to it: a test may drive two parts together, as the connector's drives the server.

const ROOT = fileURLToPath(new URL("../../../", import.meta.url))
const APPS = ["app", "server", "door", "connector"] as const

/** Where a source file lives: an app by name, or a package. */
type Home = { readonly kind: "app" | "package"; readonly name: string }

/** What each part may import of kira's, besides its own files. */
const MAY_IMPORT = new Map<string, ReadonlyArray<string>>([
	["package:board", []],
	["package:wire", ["board"]],
	["app:app", ["board", "wire"]],
	["app:server", ["board", "wire"]],
	["app:door", ["board", "wire"]],
	["app:connector", ["wire"]],
])

/** The kira parts a file's imports reach, by package name or by a path that leaves its home. */
export const reachedBy = (source: string, file: string, home: Home): ReadonlyArray<string> => {
	const reached: Array<string> = []
	for (const [, spec] of source.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/gu)) {
		if (spec === undefined) {
			continue
		}
		const named = /^@kira\/([a-z-]+)/u.exec(spec)?.[1]
		if (named !== undefined) {
			if (named !== home.name) {
				reached.push(named)
			}
			continue
		}
		if (!spec.startsWith(".")) {
			continue
		}
		// a relative path that climbs out of its home names whatever it lands in
		const landed = relative(ROOT, join(file, "..", spec)).split("/")
		const [top, name] = landed
		if ((top === "apps" || top === "packages") && name !== undefined) {
			const kind = top === "apps" ? "app" : "package"
			if (kind !== home.kind || name !== home.name) {
				reached.push(name)
			}
		}
	}
	return reached
}

/** What a file imports that its part may not. */
export const breaches = (source: string, file: string, home: Home): ReadonlyArray<string> => {
	const allowed = new Set(MAY_IMPORT.get(`${home.kind}:${home.name}`) ?? [])
	return reachedBy(source, file, home).filter((name) => !allowed.has(name))
}

/** The files beside it that a file loads as it starts: what it imports, but for types alone. */
const loadsOf = (source: string): ReadonlyArray<string> =>
	[
		...source.matchAll(
			/^(?:import|export) (?:\{[^}]*\}|\*(?: as \w+)?|\w+) from "\.\/([\w.]+)"/gmu,
		),
	].flatMap(([, name]) => (name === undefined ? [] : [name]))

/** The first circle among files that load each other, from a file back to itself. */
const circleIn = (
	loads: ReadonlyMap<string, ReadonlyArray<string>>,
): ReadonlyArray<string> | undefined => {
	const clear = new Set<string>()
	const walk = (file: string, path: ReadonlyArray<string>): ReadonlyArray<string> | undefined => {
		if (path.includes(file)) {
			return [...path.slice(path.indexOf(file)), file]
		}
		if (clear.has(file)) {
			return undefined
		}
		for (const next of loads.get(file) ?? []) {
			const circle = walk(next, [...path, file])
			if (circle !== undefined) {
				return circle
			}
		}
		clear.add(file)
		return undefined
	}
	for (const file of loads.keys()) {
		const circle = walk(file, [])
		if (circle !== undefined) {
			return circle
		}
	}
	return undefined
}

const sourcesUnder = (dir: string): ReadonlyArray<string> => {
	const found: Array<string> = []
	for (const entry of readdirSync(dir)) {
		if (entry === "node_modules" || entry.startsWith(".")) {
			continue
		}
		const path = join(dir, entry)
		if (statSync(path).isDirectory()) {
			found.push(...sourcesUnder(path))
		} else if (/\.tsx?$/u.test(entry)) {
			found.push(path)
		}
	}
	return found
}
const homes: ReadonlyArray<Home & { readonly dir: string }> = [
	{ kind: "package", name: "board", dir: join(ROOT, "packages/board") },
	{ kind: "package", name: "wire", dir: join(ROOT, "packages/wire") },
	...APPS.map((name) => ({ kind: "app" as const, name, dir: join(ROOT, "apps", name) })),
]

describe("what keeps kira's parts apart", () => {
	it("an app imports only the core and the shared contract, never another app; the board imports nothing of kira's", () => {
		const found = homes.flatMap((home) =>
			sourcesUnder(join(home.dir, "src")).flatMap((file) =>
				breaches(readFileSync(file, "utf8"), file, home).map(
					(name) => `${relative(ROOT, file)} imports ${name}`,
				),
			),
		)
		assert.deepStrictEqual(found, [])
	})

	it("catches an app importing another app, by name and by path, and the board importing an app", () => {
		const app = join(ROOT, "apps/app/src/Planted.ts")
		assert.deepStrictEqual(
			breaches(
				`import { x } from "@kira/server/Thing"\nimport { y } from "../../server/src/Thing.ts"\nimport { z } from "./Mine.ts"\nimport { w } from "@kira/board/Values"`,
				app,
				{ kind: "app", name: "app" },
			),
			["server", "server"],
		)
		assert.deepStrictEqual(
			breaches(
				`import { x } from "../../../apps/app/src/App.ts"`,
				join(ROOT, "packages/board/src/Planted.ts"),
				{
					kind: "package",
					name: "board",
				},
			),
			["app"],
		)
		assert.deepStrictEqual(
			breaches(
				`import { x } from "@kira/board/Values"`,
				join(ROOT, "apps/connector/src/Planted.ts"),
				{
					kind: "app",
					name: "connector",
				},
			),
			["board"],
		)
	})

	// SEEN: Issues.ts ran before Bots.ts, whose BotId its schemas are made of, and the board didn't start
	it("no two files of the board wait for each other to start", () => {
		const board = join(ROOT, "packages/board/src")
		const loads = new Map(
			sourcesUnder(board).map((file) => [
				relative(board, file),
				loadsOf(readFileSync(file, "utf8")),
			]),
		)
		assert.isAbove([...loads.values()].flat().length, 500)
		assert.isUndefined(circleIn(loads))
		const planted = new Map([
			["A.ts", loadsOf('import { b } from "./B.ts"')],
			["B.ts", loadsOf('import {\n\tc,\n} from "./C.ts"\nimport type { A } from "./A.ts"')],
			["C.ts", loadsOf('export { b } from "./B.ts"')],
		])
		assert.deepStrictEqual(circleIn(planted), ["B.ts", "C.ts", "B.ts"])
	})

	// `Date.now` and the other globals are the linter's to find; it has no rule for this one alone
	it("the board is given the time: no file of it makes a date of now", () => {
		const ofNow = /\bnew Date(?:\(\s*\)|(?!\s*\())/u
		assert.isTrue(["new Date()", "new Date( )", "new Date"].every((text) => ofNow.test(text)))
		assert.isFalse(ofNow.test("new Date(at)"))
		const board = join(ROOT, "packages/board/src")
		assert.deepStrictEqual(
			sourcesUnder(board)
				.filter((file) => ofNow.test(readFileSync(file, "utf8")))
				.map((file) => relative(ROOT, file)),
			[],
		)
	})

	it("no record type says who may see its records, and one that does is refused", () => {
		const sql = memory()
		const planted = { ...channelType(sql), visibleTo: () => true }
		assert.throws(() => makeRecords(sql, [planted]), /never says who sees it/u)
	})

	it("what a machine says of itself is not history: a heartbeat a second for a minute writes no line", () => {
		const sql = memory()
		const board = makeBoard(sql)
		const ADA = "ada@example.com"
		board.people.join(ADA, "Ada", person(ADA, 1))
		const lines = () =>
			rows(sql, Schema.Struct({ n: Schema.Finite }), "SELECT COUNT(*) AS n FROM changes")[0]?.n ?? 0
		const machine = board.machines.connect(
			{ id: `machine_${"a".repeat(32)}`, name: "Mini" },
			person(ADA, 2),
		)
		const before = lines()
		for (let second = 0; second < 60; second++) {
			board.machines.seen(machine.id, 3000 + second * 1000)
		}
		assert.strictEqual(lines(), before)
		// the count is not blind: a person's change is a line
		board.issues.file({ id: "t", title: "Write the docs" }, person(ADA, 70_000), "k0")
		assert.isAbove(lines(), before)
	})
})

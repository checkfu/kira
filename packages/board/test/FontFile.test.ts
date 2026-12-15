import { assert, describe, it } from "vitest"
import * as Effect from "effect/Effect"
import type { FontRead } from "../src/FontFile.ts"
import { readFont } from "../src/FontFile.ts"

/** Numbers as a font writes them: each with how many bytes it takes. */
const bytesOf = (...parts: ReadonlyArray<readonly [size: 1 | 2 | 4, value: number] | string>) =>
	new Uint8Array(
		parts.flatMap((part) =>
			typeof part === "string"
				? Array.from(part, (letter) => letter.codePointAt(0) ?? 0)
				: Array.from({ length: part[0] }, (_, at) => (part[1] >>> (8 * (part[0] - 1 - at))) & 255),
		),
	)
const joined = (parts: ReadonlyArray<Uint8Array>) =>
	new Uint8Array(parts.flatMap((part) => [...part]))
const fixed = (value: number) => [4, value * 65_536] as const

const nameTable = (names: ReadonlyArray<readonly [id: number, words: string]>) => {
	let at = 0
	const records = names.map(([id, words]) => {
		const record = bytesOf([2, 3], [2, 1], [2, 0x04_09], [2, id], [2, words.length * 2], [2, at])
		at += words.length * 2
		return record
	})
	const letters = names.map(([, words]) =>
		bytesOf(...Array.from(words, (letter) => [2, letter.codePointAt(0) ?? 0] as const)),
	)
	return joined([
		bytesOf([2, 0], [2, names.length], [2, 6 + names.length * 12]),
		...records,
		...letters,
	])
}
const lookTable = (weight: number, selection: number) => {
	const table = new Uint8Array(96)
	table.set(bytesOf([2, weight]), 4)
	table.set(bytesOf([2, selection]), 62)
	return table
}
const axisTable = joined([
	bytesOf([2, 1], [2, 0], [2, 16], [2, 2], [2, 3], [2, 20], [2, 0], [2, 0]),
	bytesOf("wght", fixed(100), fixed(400), fixed(900), [2, 0], [2, 256]),
	bytesOf("slnt", fixed(-10), fixed(0), fixed(0), [2, 0], [2, 999]),
	// hidden: the font's own, not for a person to set
	bytesOf("GRAD", fixed(0), fixed(0), fixed(1), [2, 1], [2, 256]),
])
// three features: tnum, ss01 with a name, and mark, which nobody switches
const featureTable = joined([
	bytesOf([2, 1], [2, 0], [2, 0], [2, 10], [2, 0]),
	bytesOf([2, 3], "tnum", [2, 20], "ss01", [2, 24], "mark", [2, 20]),
	bytesOf([2, 0], [2, 0]),
	bytesOf([2, 4], [2, 0], [2, 0], [2, 257]),
])

type Table = readonly [tag: string, bytes: Uint8Array]

const ttf = (tables: ReadonlyArray<Table>) => {
	let at = 12 + tables.length * 16
	const records = tables.map(([tag, { length }]) => {
		const record = bytesOf(tag, [4, 0], [4, at], [4, length])
		at += length
		return record
	})
	return joined([
		bytesOf([4, 0x00_01_00_00], [2, tables.length], [2, 0], [2, 0], [2, 0]),
		...records,
		...tables.map(([, bytes]) => bytes),
	])
}
/** A table as a WOFF holds it: packed, or as it is when packing makes it no smaller. */
const packedOr = async (bytes: Uint8Array<ArrayBuffer>) => {
	const packed = new Uint8Array(
		await new Response(
			new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate")),
		).arrayBuffer(),
	)
	return packed.length < bytes.length ? packed : bytes
}
const woff = async (tables: ReadonlyArray<Table>, said = 0) => {
	const packed = await Promise.all(tables.map(([, bytes]) => packedOr(new Uint8Array(bytes))))
	let at = 44 + tables.length * 20
	const records = tables.map(([tag, { length }], index) => {
		const size = packed[index]?.length ?? 0
		const record = bytesOf(tag, [4, at], [4, size], [4, said || length], [4, 0])
		at += size
		return record
	})
	const head = new Uint8Array(44)
	head.set(bytesOf("wOFF", [4, 0x00_01_00_00], [4, 0], [2, tables.length]))
	return joined([head, ...records, ...packed])
}

const NAMES = nameTable([
	[1, "Brand Text Light"],
	[16, "Brand Text"],
	[256, "Weight"],
	[257, "Open digits"],
])
const VARIABLE: ReadonlyArray<Table> = [
	["GSUB", featureTable],
	["OS/2", lookTable(400, 0)],
	["fvar", axisTable],
	["name", NAMES],
]
const VARIABLE_READ: FontRead = {
	family: "Brand Text",
	weight: "100 900",
	style: "normal",
	axes: [
		{ tag: "wght", name: "Weight", min: 100, start: 400, max: 900 },
		{ tag: "slnt", name: "slnt", min: -10, start: 0, max: 0 },
	],
	features: [
		{ tag: "ss01", name: "Open digits" },
		{ tag: "tnum", name: "" },
	],
}

const read = (bytes: Uint8Array) => Effect.runPromise(readFont(bytes))

describe("a font file", () => {
	it("says its family, its weight and its slant", async () => {
		const bytes = ttf([
			["OS/2", lookTable(700, 1)],
			["name", nameTable([[1, "Brand & Co.  Text"]])],
		])
		assert.deepStrictEqual(await read(bytes), {
			family: "Brand Co Text",
			weight: "700",
			style: "italic",
			axes: [],
			features: [],
		})
	})

	it("says thin and extra light as CSS does, however old Windows had them written", async () => {
		for (const [written, meant] of [
			[250, "100"],
			[275, "200"],
			[300, "300"],
		] as const) {
			const said = await read(ttf([["OS/2", lookTable(written, 0)]]))
			assert.strictEqual(said?.weight, meant)
		}
	})

	it("says what it varies along and what can be switched, but not what nobody sets", async () => {
		assert.deepStrictEqual(await read(ttf(VARIABLE)), VARIABLE_READ)
	})

	it("says the same packed as a WOFF", async () => {
		assert.deepStrictEqual(await read(await woff(VARIABLE)), VARIABLE_READ)
	})

	it("is read as nothing when it is broken, lies about its size, or is no font", async () => {
		const whole = ttf(VARIABLE)
		assert.isUndefined(await read(whole.subarray(0, whole.length - 20)))
		assert.isUndefined(await read(await woff(VARIABLE, 10_000_000)))
		assert.isUndefined(await read(await woff(VARIABLE, 3)))
		assert.isUndefined(await read(bytesOf("wOF2", [4, 0], [4, 0], [4, 0])))
		assert.isUndefined(await read(bytesOf("<!doctype html><p>Not found</p>")))
		assert.isUndefined(await read(new Uint8Array()))
	})
})

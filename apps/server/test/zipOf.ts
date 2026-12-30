import { crc32 } from "node:zlib"
import type { Paged } from "@kira/board/TrackerImport"
import * as Effect from "effect/Effect"
import type { TrackerSource } from "../src/ImportJob.ts"
import { inHand } from "../src/Zip.ts"

// A zip written by hand for tests, entries deflated by CompressionStream unless stored.

/** Bytes deflated as a zip entry holds them. */
const deflate = async (bytes: Uint8Array<ArrayBuffer>) =>
	new Uint8Array(
		await new Response(
			new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw")),
		).arrayBuffer(),
	)

/** A zip of these files, each deflated unless `stored`. */
export const zipOf = async (
	files: ReadonlyArray<{
		readonly path: string
		readonly bytes: Uint8Array<ArrayBuffer>
		/** a Unix file mode, as a zip made there records it */
		readonly mode?: number
	}>,
	stored = false,
) => {
	const encoder = new TextEncoder()
	const locals: Array<Uint8Array> = []
	const centrals: Array<Uint8Array> = []
	let offset = 0
	for (const file of files) {
		const name = encoder.encode(file.path)
		const crc = crc32(file.bytes)
		const data = stored ? file.bytes : await deflate(file.bytes)
		const local = new Uint8Array(30 + name.length + data.length)
		const lv = new DataView(local.buffer)
		lv.setUint32(0, 0x04_03_4b_50, true)
		lv.setUint16(8, stored ? 0 : 8, true)
		lv.setUint32(14, crc, true)
		lv.setUint32(18, data.length, true)
		lv.setUint32(22, file.bytes.length, true)
		lv.setUint16(26, name.length, true)
		local.set(name, 30)
		local.set(data, 30 + name.length)
		const central = new Uint8Array(46 + name.length)
		const cv = new DataView(central.buffer)
		cv.setUint32(0, 0x02_01_4b_50, true)
		cv.setUint16(8, 0x8_00, true)
		if (file.mode !== undefined) {
			cv.setUint8(5, 3)
			cv.setUint32(38, (file.mode << 16) >>> 0, true)
		}
		cv.setUint16(10, stored ? 0 : 8, true)
		cv.setUint32(16, crc, true)
		cv.setUint32(20, data.length, true)
		cv.setUint32(24, file.bytes.length, true)
		cv.setUint16(28, name.length, true)
		cv.setUint32(42, offset, true)
		central.set(name, 46)
		locals.push(local)
		centrals.push(central)
		offset += local.length
	}
	const size = centrals.reduce((sum, part) => sum + part.length, 0)
	const end = new Uint8Array(22)
	const ev = new DataView(end.buffer)
	ev.setUint32(0, 0x06_05_4b_50, true)
	ev.setUint16(8, files.length, true)
	ev.setUint16(10, files.length, true)
	ev.setUint32(12, size, true)
	ev.setUint32(16, offset, true)
	const all = new Uint8Array(offset + size + 22)
	let at = 0
	for (const part of [...locals, ...centrals, end]) {
		all.set(part, at)
		at += part.length
	}
	return all
}

/** An upload kept in hand, as an import opens one, and the stretches of it that were read. */
export const uploadOf = (bytes: Uint8Array) => {
	const read: Array<number> = []
	const carried: Array<string> = []
	const kept = inHand(bytes)
	return {
		read,
		/** the files it passed on, by the ids they have here */
		carried,
		held: {
			blobOf: () => "blob",
			carry: (_key: string, { id }: { readonly id: string }) =>
				Effect.sync(() => {
					carried.push(id)
					return null
				}),
			isHere: (type: string) => type === "channel",
			cameIn: () => new Set<string>(),
			open: () =>
				Effect.succeed({
					size: kept.size,
					read: (at: number, length: number) => {
						read.push(length)
						return kept.read(at, length)
					},
				}),
		},
	}
}

/** Every page of a kind a source has, from its first. */
export const everyPage = (source: TrackerSource | undefined, kind: Paged) =>
	Effect.gen(function* () {
		const pages: Array<ReadonlyArray<unknown>> = []
		let after: string | null = null
		do {
			const page: Effect.Success<ReturnType<TrackerSource["page"]>> = yield* (
				source?.page(kind, after) ?? Effect.die("that key opens no source")
			)
			pages.push(page.items)
			after = page.next
		} while (after !== null)
		return pages
	})

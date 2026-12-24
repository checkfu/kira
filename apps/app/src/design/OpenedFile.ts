import { empty } from "@kira/board/Canvas"
import type { Op } from "@kira/board/Canvas"
import { fromHtml } from "@kira/board/CanvasHtml"
import type { Drawn } from "@kira/board/CanvasHtml"
import { CANVAS_OPS, FIRST_PAGE } from "@kira/board/Designs"
import { drawnOps } from "@kira/board/DrawOps"
import { kindOfBytes } from "@kira/board/FromWeb"
import { DRAWN_MOST } from "@kira/board/Instances"
import { placeBetween } from "@kira/board/Body"
import { PENDING, PENDING_AT, pendingAt } from "./OpenedAs.ts"
import type { FileSummary, MadeDesign } from "./OpenedAs.ts"
import { readDesignFile } from "../ui/uicontext/components/canvas/DesignFile.ts"
import { archivePages, framed } from "./LayersPaste.ts"
import type { ArchivePage } from "./LayersPaste.ts"
import { writePieces } from "./PastePieces.ts"
import type { Piece } from "./PastePieces.ts"

// A design file saved from another app, as new designs of kira's: what its pages come to, and the
// changes that draw those picked. Pure, and run off the main thread (OpenFileWorker.ts), for a file
// takes seconds to read. Nothing here reaches the board.

/** The most one design is filled with, of the million bytes it may hold: room is left to work in it. */
const DESIGN_BYTES = 900_000

/** A layer straight on a page, drawn. */
interface Unit {
	readonly page: ArchivePage
	readonly name: string
	readonly piece: Piece
}

const layersIn = (pieces: ReadonlyArray<Piece>): number =>
	pieces.reduce((sum, piece) => sum + 1 + layersIn(piece.inside), 0)

/** The family a stack names first, as a layer from a file has it (fontStack). */
const familyIn = (stack: string): string => /^"([^"]+)"/u.exec(stack)?.[1] ?? ""

/** How many layers some draw, those in them and in what they are instances of too. */
const weigh = (units: ReadonlyArray<Unit>): number => layersIn(units.map((unit) => unit.piece))

const familiesIn = (pieces: ReadonlyArray<Piece>): ReadonlyArray<string> => [
	...new Set(
		pieces.flatMap((piece) => {
			const family = familyIn(piece.styles.get("font-family") ?? "")
			return [...(family === "" ? [] : [family]), ...familiesIn(piece.inside)]
		}),
	),
]

const bytesOf = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length

/** About what a change adds to what a design is kept as, where a layer says more than its change does. */
const keptBytes = (op: Op): number =>
	op._tag === "AddLayer" ? bytesOf(op) + 190 : bytesOf("value" in op ? op.value : "") + 60

/** The most one call carries, in bytes: as much as the HTML of one drawing may be. */
const CALL_BYTES = 400_000

/** The changes that make a design, in calls that each take: few enough of them, and small enough. */
const calls = (ops: ReadonlyArray<Op>): ReadonlyArray<ReadonlyArray<Op>> => {
	const made: Array<Array<Op>> = []
	let room = 0
	for (const op of ops) {
		const size = bytesOf(op)
		const last = made.at(-1)
		if (last === undefined || last.length === CANVAS_OPS || size > room) {
			made.push([op])
			room = CALL_BYTES - size
		} else {
			last.push(op)
			room -= size
		}
	}
	return made
}

/** Two halves of a list, about as heavy as each other, neither empty. */
const halved = <A>(list: ReadonlyArray<A>, weight: (each: A) => number) => {
	const half = list.reduce((sum, each) => sum + weight(each), 0) / 2
	let before = 0
	let at = 1
	let off = Number.POSITIVE_INFINITY
	for (const [nth, each] of list.slice(0, -1).entries()) {
		before += weight(each)
		if (Math.abs(before - half) < off) {
			off = Math.abs(before - half)
			at = nth + 1
		}
	}
	return [list.slice(0, at), list.slice(at)] as const
}

export const openedFile = (bytes: Uint8Array) => {
	const file = readDesignFile(bytes)
	const shown = (hash: string) => {
		const held = file.pictures.get(hash)
		return held !== undefined && kindOfBytes(held, "picture") !== undefined
	}
	const { pages, variables } = archivePages(file.archive, (hash) =>
		shown(hash) ? pendingAt(hash) : undefined,
	)
	const units = pages.flatMap((page) =>
		page.tops.flatMap((top): ReadonlyArray<Unit> => {
			const made = top.draw()
			return made === undefined
				? []
				: [
						{
							page,
							name: top.name === "" ? "Frame" : top.name,
							piece: framed(made, top.name, [
								["left", `${Math.round(top.left)}px`],
								["top", `${Math.round(top.top)}px`],
							]),
						},
					]
		}),
	)
	const unitsOn = (those: ReadonlyArray<ArchivePage>) =>
		units.filter((unit) => those.includes(unit.page))

	/** These layers as one design, whatever it comes to. */
	const designOf = (units: ReadonlyArray<Unit>, those: ReadonlyArray<ArchivePage>): MadeDesign => {
		const written = writePieces(units.map((unit) => unit.piece))
		const tokens = variables.namedIn(written.html)
		const left: Array<string> = []
		const drawn = units.flatMap((unit, at): ReadonlyArray<{ unit: Unit; layer: Drawn }> => {
			const read = fromHtml(
				written.tops[at] ?? "",
				(address) => address.startsWith(PENDING),
				Number.POSITIVE_INFINITY,
			)
			if (typeof read === "string") {
				left.push(unit.name)
				return []
			}
			return read.layers.map((layer) => ({ unit, layer }))
		})
		const homes = new Map(
			those.map((page, at) => [page, at === 0 ? FIRST_PAGE : `page_${at + 1}`] as const),
		)
		// a new design has its first page, at this place
		let last = "i"
		const paged = [...homes].flatMap(([page, id]): ReadonlyArray<Op> => {
			const name = page.name === "" ? "Page" : page.name.slice(0, 256)
			last = id === FIRST_PAGE ? last : placeBetween(last, null)
			return [
				id === FIRST_PAGE
					? { _tag: "SetPage", id: `name:${id}`, page: id, slot: "name", value: name }
					: { _tag: "AddPage", id: `add:${id}`, page: id, name, place: last },
				...(page.background === ""
					? []
					: [
							{
								_tag: "SetPage" as const,
								id: `background:${id}`,
								page: id,
								slot: "background" as const,
								value: page.background,
							},
						]),
			]
		})
		const { ops } = drawnOps(
			empty,
			drawn.map(({ layer }) => layer),
			(at) => {
				const unit = drawn[at]?.unit
				return { page: (unit === undefined ? undefined : homes.get(unit.page)) ?? FIRST_PAGE }
			},
			"l",
			{ theme: tokens },
		)
		const all = [...paged, ...ops]
		const text = JSON.stringify(all)
		return {
			calls: calls(all),
			bytes: all.reduce((sum, op) => sum + keptBytes(op), 0),
			pictures: [...new Set(Array.from(text.matchAll(PENDING_AT), ([, hash = ""]) => hash))],
			fonts: familiesIn(units.map((unit) => unit.piece)),
			report: {
				pages: those.length,
				layers: written.count,
				components: written.components,
				tokens: tokens.length,
				pictures: written.pictures,
				copies: written.copies,
				masks: written.masks,
				left,
				plain: variables.plain(),
			},
		}
	}

	/** The designs some layers come to: one, or as many as it takes to fit, cut between pages first. */
	const divided = (
		those: ReadonlyArray<Unit>,
		on: ReadonlyArray<ArchivePage>,
	): ReadonlyArray<MadeDesign> => {
		const design = designOf(those, on)
		if (design.bytes <= DESIGN_BYTES && weigh(those) <= DRAWN_MOST) {
			return [design]
		}
		if (on.length > 1) {
			return halved(on, (page) => weigh(unitsOn([page]))).flatMap((part) =>
				divided(unitsOn(part), part),
			)
		}
		if (those.length > 1) {
			return halved(those, (unit) => weigh([unit])).flatMap((part) => divided(part, on))
		}
		const empty = designOf([], on)
		return [{ ...empty, report: { ...empty.report, left: those.map((unit) => unit.name) } }]
	}

	const summary: FileSummary = {
		pages: pages.map((page) => {
			const those = unitsOn([page])
			const layers = weigh(those)
			return {
				id: page.id,
				name: page.name,
				layers,
				fills: Math.max(designOf(those, [page]).bytes / DESIGN_BYTES, layers / DRAWN_MOST),
			}
		}),
		pictures: file.pictures.size,
		fonts: familiesIn(units.map((unit) => unit.piece)),
	}
	return {
		summary,
		/** The designs the pages with these ids come to, in the file's own order. */
		designs: (picked: ReadonlyArray<string>): ReadonlyArray<MadeDesign> => {
			const on = pages.filter((page) => picked.includes(page.id))
			return on.length === 0 ? [] : divided(unitsOn(on), on)
		},
		pictures: file.pictures,
	}
}

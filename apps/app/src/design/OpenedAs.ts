import type { Op } from "@kira/board/Canvas"
import { Schema } from "effect"

// What a design file from another app comes to, as the worker that reads it (OpenedFile.ts) tells
// the page that makes it: apart from what reads it, which is large and loaded only by the worker.

/** Where a picture is until it is kept with the design that shows it. */
export const PENDING = "/api/files/pending_"
export const PENDING_AT = /\/api\/files\/pending_([0-9a-f]{40})/gu
export const pendingAt = (hash: string) => `${PENDING}${hash}`

/** A page of the file, before anything is made of it. */
export const FilePage = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	/** the layers in it, those in others too */
	layers: Schema.Finite,
	/** about how much of a design it fills, a whole one being 1 */
	fills: Schema.Finite,
})
export type FilePage = typeof FilePage.Type

export const FileSummary = Schema.Struct({
	pages: Schema.Array(FilePage),
	pictures: Schema.Finite,
	/** the fonts its words are set in */
	fonts: Schema.Array(Schema.String),
})
export type FileSummary = typeof FileSummary.Type

/** What did not come across as it was, for whoever opened the file. */
export const Report = Schema.Struct({
	pages: Schema.Finite,
	layers: Schema.Finite,
	components: Schema.Finite,
	tokens: Schema.Finite,
	/** pictures there is no file of, or of a kind no page shows */
	pictures: Schema.Finite,
	/** instances that are the layers they show */
	copies: Schema.Finite,
	masks: Schema.Array(Schema.String),
	/** layers too large or too deep for any design, by name */
	left: Schema.Array(Schema.String),
	/** variables that came as their values */
	plain: Schema.Finite,
})
export type Report = typeof Report.Type

export interface MadeDesign {
	/** the changes that draw it, a call's worth at a time */
	readonly calls: ReadonlyArray<ReadonlyArray<Op>>
	/** about how many bytes of a design it fills */
	readonly bytes: number
	/** the pictures it shows, by the name the file has for each */
	readonly pictures: ReadonlyArray<string>
	readonly fonts: ReadonlyArray<string>
	readonly report: Report
}

/** What the page asks of the worker that reads a file: what is in it, or the designs some pages make. */
export interface FileAsk {
	readonly bytes: ArrayBuffer
	readonly pages: ReadonlyArray<string> | null
}

export type FileAnswer =
	| { readonly _tag: "Summary"; readonly summary: FileSummary }
	| {
			readonly _tag: "Designs"
			readonly designs: ReadonlyArray<MadeDesign>
			/** the pictures they show, by the name the file has for each */
			readonly pictures: ReadonlyMap<string, Uint8Array>
	  }
	| { readonly _tag: "Unread"; readonly reason: string }

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`

/** A few names, and how many more there are. */
const named = (names: ReadonlyArray<string>) =>
	names.length <= 5
		? names.join(", ")
		: `${names.slice(0, 5).join(", ")} and ${names.length - 5} more`

/** What a design opened from a file says of itself: what came, then what did not come as it was. */
export const reportOf = (
	file: string,
	report: Report,
	kept: {
		/** pictures the board did not take */
		readonly lost: number
		/** fonts that could not be brought with it */
		readonly fonts: ReadonlyArray<string>
		/** changes the canvas did not take */
		readonly refused: number
	},
): string => {
	const pictures = report.pictures + kept.lost
	const apart = [
		...(pictures === 0 ? [] : [`${counted(pictures, "picture")} came as gray.`]),
		...(report.copies === 0
			? []
			: [
					`${counted(report.copies, "instance")} came as plain layers: the component is not in this design.`,
				]),
		...(report.plain === 0 ? [] : [`${counted(report.plain, "variable")} came as plain values.`]),
		...(report.masks.length === 0 ? [] : [`Masks left out: ${named(report.masks)}.`]),
		...(report.left.length === 0
			? []
			: [`Too large for a design, so left out: ${named(report.left)}.`]),
		...(kept.fonts.length === 0
			? []
			: [`Fonts to bring to this design yourself: ${named(kept.fonts)}.`]),
		...(kept.refused === 0
			? []
			: [`${counted(kept.refused, "change")} to instances could not be made.`]),
	]
	return [
		`Opened from ${file}: ${counted(report.pages, "page")}, ${counted(report.layers, "layer")}, ${counted(report.components, "component")} and ${counted(report.tokens, "token")}.`,
		...(apart.length === 0
			? []
			: ["What did not come across as it was:", apart.map((line) => `- ${line}`).join("\n")]),
	].join("\n\n")
}

/** A drawing with each picture not kept yet at the address it is kept under, or gray where it was not. */
export const withPictures = (
	ops: ReadonlyArray<Op>,
	kept: ReadonlyMap<string, string>,
): ReadonlyArray<Op> => {
	const placed = (text: string) =>
		text
			.replaceAll(/url\("\/api\/files\/pending_([0-9a-f]{40})"\)/gu, (_, hash: string) => {
				const at = kept.get(hash)
				return at === undefined ? "linear-gradient(#D4D4D8, #D4D4D8)" : `url("${at}")`
			})
			.replaceAll(PENDING_AT, (_, hash: string) => kept.get(hash) ?? "")
	return ops.map((op) =>
		op._tag === "AddLayer"
			? {
					...op,
					content: placed(op.content ?? ""),
					styles: Object.fromEntries(
						Object.entries(op.styles ?? {}).map(([prop, value]) => [prop, placed(value)]),
					),
				}
			: op._tag === "SetPartStyle" && op.value !== null
				? { ...op, value: placed(op.value) }
				: op._tag === "SetPartLayer" && op.value !== null
					? { ...op, value: placed(op.value) }
					: op,
	)
}

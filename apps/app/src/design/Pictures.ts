import { placeBetween } from "@kira/board/Body"
import { fromHtml } from "@kira/board/CanvasHtml"
import { SHOWN_PICTURES } from "@kira/board/Files"
import { ownerOf, pathOf } from "@kira/board/Instances"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import type { Brought } from "../kira/DesignPictures.ts"
import { viewBoxOf } from "./Drawing.ts"
import type { Change } from "./DesignPageRead.ts"
import { isCode } from "./ReadCode.ts"
import { mayHoldLayers } from "./ReadLayers.ts"

// Pictures brought onto a design: pasted, dropped or chosen, and those a pasted page names on
// other sites. Each is kept with the design first (kira/DesignPictures.ts), since a canvas shows
// only its own files; here is which are taken, and the layers they become.

const DRAWING = "image/svg+xml"

/** What a file picker offers: every kind a canvas shows, and drawings. */
export const ACCEPTED_PICTURES = [...SHOWN_PICTURES, DRAWING].join(",")

export const isPicture = (type: string): boolean => SHOWN_PICTURES.has(type) || type === DRAWING

/** The pictures among these files. */
export const heldPictures = (files: Iterable<File>): ReadonlyArray<File> =>
	[...files].filter((file) => isPicture(file.type))

/**
 * Whether a paste is of the pictures on the clipboard, not of its words: a picture copied from a
 * page comes with the HTML that showed it and no words, one copied as a file with its name and no
 * HTML. A table copied with a picture of itself has both, and is pasted as what it is, and so are
 * another design app's layers.
 */
export const pastesPictures = (held: { readonly plain: string; readonly rich: string }): boolean =>
	!mayHoldLayers(held.rich) && (held.rich === "" || held.plain.trim() === "")

const escaped = (text: string) =>
	text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

/**
 * What a paste holds, as HTML: markup copied as text (a layer's Copy) is that markup, a rich copy
 * is its HTML, and plain words are a paragraph of them. A component's source is that source,
 * whatever colors its editor copied with it. "" when it holds none of these.
 */
export const pastedHtml = (held: { readonly plain: string; readonly rich: string }): string =>
	held.plain.trimStart().startsWith("<") || isCode(held.plain)
		? held.plain
		: held.rich !== ""
			? held.rich
			: held.plain.trim() === ""
				? ""
				: `<p>${escaped(held.plain)}</p>`

/** Where pictures go, said as they are let go: the canvas may move while they are being kept. */
export const PictureSpot = UiSchema.TaggedEnum({
	/** at the end of what a frame holds */
	Into: { frame: Schema.String },
	/** in a frame, about a point from its corner; `room` is how wide the frame is */
	Within: {
		frame: Schema.String,
		x: Schema.Finite,
		y: Schema.Finite,
		room: Schema.Finite,
	},
	/** on the page, each in a frame of its own, about a point; with none, after its other frames */
	Free: { at: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })) },
})
export type PictureSpot = typeof PictureSpot.Type

/** The widest a picture starts on the page, and how wide one starts that does not say. */
const WIDEST = 800
const UNSAID = 320
/** How far each of several dropped together is from the last, so none hides another. */
const STEP = 24
/** The space between the frames of several dropped together. */
const BETWEEN = 40

/** What a kept picture is as a layer: a picture its file, a drawing its markup. */
const layerOf = (brought: Brought) => {
	switch (brought._tag) {
		case "Missed":
			return undefined
		case "Stored":
			return {
				kind: "image" as const,
				name: brought.name.slice(0, 80),
				content: `/api/files/${brought.file}`,
				size: brought.size,
			}
		case "Drawing": {
			// read as the board reads a pasted one: what is around the svg in its file is left out
			const read = fromHtml(brought.svg)
			const drawing =
				typeof read === "string" ? undefined : read.layers.find((each) => each.kind === "vector")
			const box = drawing === undefined ? undefined : viewBoxOf(drawing.content)
			return drawing === undefined
				? undefined
				: {
						kind: "vector" as const,
						name: brought.name.slice(0, 80),
						content: drawing.content,
						size: box === undefined ? null : { width: box.width, height: box.height },
					}
		}
	}
}

/** A picture's size as it starts: its own, brought in to `widest` with its shape kept. */
const startSize = (
	size: { readonly width: number; readonly height: number } | null,
	widest: number,
) => {
	const own = size ?? { width: UNSAID, height: 0 }
	const width = Math.max(1, Math.round(Math.min(own.width, widest)))
	return { width, height: Math.round((own.height * width) / own.width) }
}

/** The change that adds pictures, and the layers that are the pictures themselves. */
interface PictureLayers {
	readonly changes: ReadonlyArray<Change>
	readonly picked: ReadonlyArray<string>
}

/**
 * The layers the kept pictures become, as one change: in order, none for one that was not kept.
 * `picked` are the pictures themselves, to be selected.
 */
export const pictureLayers = (
	brought: ReadonlyArray<Brought>,
	spot: PictureSpot,
	on: {
		readonly page: string
		/** the random part of the ids made */
		readonly minted: string
		/** where the last of what is there stands: in the frame, or on the page */
		readonly last: string
		/** what a frame made around a picture starts as, and the room it keeps about it */
		readonly around: Readonly<Record<string, string>>
		readonly room: number
	},
): PictureLayers => {
	const changes: Array<Change> = []
	const picked: Array<string> = []
	let place = on.last
	let across = 0
	for (const picture of brought.flatMap((each) => layerOf(each) ?? [])) {
		const nth = picked.length
		const layer = `picture-${on.minted}-${nth}`
		const { kind, name, content } = picture
		place = placeBetween(place, null)
		picked.push(layer)
		const add = { _tag: "AddLayer" as const, layer, kind, name, content }
		if (spot._tag === "Free") {
			const size = startSize(picture.size, WIDEST)
			const frame = `around-${on.minted}-${nth}`
			const left = (spot.at?.x ?? 0) - size.width / 2 - on.room + across
			const top = (spot.at?.y ?? 0) - size.height / 2 - on.room
			across += size.width + 2 * on.room + BETWEEN
			changes.push(
				{
					_tag: "AddLayer",
					layer: frame,
					kind: "frame",
					home: { page: on.page },
					place,
					name,
					// automatic: the picture in it is carried with it, for as long as it holds just that
					around: true,
					styles: {
						...on.around,
						...(spot.at === null
							? {}
							: { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` }),
					},
				},
				{
					...add,
					home: { parent: frame },
					place: placeBetween("", null),
					styles: { width: `${size.width}px` },
				},
			)
		} else if (spot._tag === "Within") {
			const size = startSize(picture.size, Math.max(1, spot.room))
			changes.push({
				...add,
				home: { parent: spot.frame },
				place,
				styles: {
					position: "absolute",
					left: `${Math.round(spot.x - size.width / 2 + nth * STEP)}px`,
					top: `${Math.round(spot.y - size.height / 2 + nth * STEP)}px`,
					width: `${size.width}px`,
				},
			})
		} else {
			changes.push({
				...add,
				home: { parent: spot.frame },
				place,
				// as wide as it is, and no wider than its frame; a drawing may not say how wide it is
				styles: {
					"max-width": "100%",
					...(kind === "vector" ? { width: `${startSize(picture.size, WIDEST).width}px` } : {}),
				},
			})
		}
	}
	return { changes, picked }
}

/** The change that has a picture show a kept file: the instance's own for one its component draws. */
export const pictureOf = (id: string, address: string): ReadonlyArray<Change> => {
	const layer = ownerOf(id)
	const said = { slot: "content" as const, value: address }
	return [
		layer === id
			? { _tag: "SetLayer", layer, ...said }
			: { _tag: "SetPartLayer", layer, part: pathOf(id, layer), ...said },
	]
}

/** What to say of the pictures that were not kept, or nothing when all were. */
export const missedWords = (brought: ReadonlyArray<Brought>): string | undefined => {
	const missed = brought.flatMap((each) => (each._tag === "Missed" ? [each.reason] : []))
	const [first] = missed
	return first === undefined || missed.length === 1
		? first
		: `${missed.length} pictures couldn't be added. ${first}`
}

// ---- The pictures of a pasted page ------------------------------------------------------------

// A pasted page may leave open as much as it likes: a tag ends where the next begins, and an address
// at the next quote like its own, so none of it is gone through again from each place.
const TAG = /<[a-z](?:"[^"]*"|'[^']*'|[^'"<>])*>/giu
const SRC = /(\ssrc\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/iu
const NAME = /\sdata-name\s*=\s*(?:"[^"]*"|'[^']*')/iu
const STYLE = /(\sstyle\s*=\s*)(?:"([^"]*)"|'([^']*)')/iu
const URL_IN_STYLE =
	/url\(\s*(?:&(?:quot|#34);((?:(?!&(?:quot|#34);).)*)&(?:quot|#34);|&(?:apos|#39);((?:(?!&(?:apos|#39);).)*)&(?:apos|#39);|"([^"]*)"|'([^']*)'|([^"'()\s]+))\s*\)/giu
/** An address outside this design: on another site, or a picture written into the page itself. */
const ELSEWHERE = /^(?:https?:\/\/|data:image\/)/iu

const unescaped = (address: string) => address.trim().replaceAll("&amp;", "&")

/** The page with each picture's address from elsewhere changed; one given none stays as it was. */
const withAddresses = (html: string, to: (address: string) => string | undefined): string => {
	const moved = (written: string) => {
		const address = unescaped(written)
		return ELSEWHERE.test(address) ? to(address) : undefined
	}
	return html.replaceAll(TAG, (tag) => {
		const styled = tag.replace(
			STYLE,
			(whole, start: string, double: string | undefined, single: string | undefined) => {
				const style = double ?? single ?? ""
				const changed = style.replaceAll(
					URL_IN_STYLE,
					(call, ...said: ReadonlyArray<string | undefined>) => {
						// the five ways an address is quoted; what follows them is where it was found
						const address = moved(said.slice(0, 5).find((each) => each !== undefined) ?? "")
						return address === undefined ? call : `url(&quot;${address}&quot;)`
					},
				)
				const quote = double === undefined ? "'" : '"'
				return changed === style ? whole : `${start}${quote}${changed}${quote}`
			},
		)
		return /^<img\b/iu.test(tag)
			? styled.replace(
					SRC,
					(whole, start: string, double?: string, single?: string, bare?: string) => {
						const address = moved(double ?? single ?? bare ?? "")
						return address === undefined ? whole : `${start}"${address}"`
					},
				)
			: styled
	})
}

/** The pictures a pasted page shows from elsewhere, each once. */
export const picturesElsewhere = (html: string): ReadonlyArray<string> => {
	const found = new Set<string>()
	withAddresses(html, (address) => {
		found.add(address)
		return undefined
	})
	return [...found]
}

/** The pasted page showing the design's own copies of its pictures, where they were kept. */
export const withKept = (html: string, brought: ReadonlyArray<Brought>): string => {
	const kept = new Map(
		brought.flatMap((each) =>
			each._tag === "Stored" ? [[each.uri, `/api/files/${each.file}`] as const] : [],
		),
	)
	const drawings = new Map(
		brought.flatMap((each) => {
			const drawn = each._tag === "Drawing" ? layerOf(each) : undefined
			return drawn?.kind === "vector" ? [[each.uri, drawn.content] as const] : []
		}),
	)
	// a drawing is held by its layer, which stands as the picture did
	const drawn = html.replaceAll(TAG, (tag) => {
		if (!/^<img\b/iu.test(tag)) {
			return tag
		}
		const [, , double, single, bare] = SRC.exec(tag) ?? []
		const drawing = drawings.get(unescaped(double ?? single ?? bare ?? ""))
		const said = [STYLE, NAME].map((each) => each.exec(tag)?.[0] ?? "").join("")
		return drawing === undefined ? tag : `<div data-kind="vector"${said}>${drawing}</div>`
	})
	return withAddresses(drawn, (address) => kept.get(address))
}

/** The pictures of a pasted page it shows nowhere: not kept, or a drawing where only a file can be. */
const unshown = (html: string, brought: ReadonlyArray<Brought>): ReadonlyArray<Brought> => {
	const still = new Set(picturesElsewhere(html))
	return brought.filter((each) => each._tag === "Missed" || still.has(each.uri))
}

/** What to say of the pictures a pasted page still shows from elsewhere, or nothing when none are. */
export const leftBehind = (html: string, brought: ReadonlyArray<Brought>): string | undefined => {
	const count = unshown(html, brought).length
	return count === 0
		? undefined
		: count === 1
			? "1 picture couldn't be copied from where it is, so its place is empty."
			: `${count} pictures couldn't be copied from where they are, so their places are empty.`
}

/** A name for a picture on another site: the end of its address, as a file would have. */
export const nameElsewhere = (address: string): string => {
	const end = address.startsWith("data:")
		? ""
		: (address
				.replace(/[?#].*$/u, "")
				.split("/")
				.at(-1) ?? "")
	return end.slice(-100) || "picture"
}

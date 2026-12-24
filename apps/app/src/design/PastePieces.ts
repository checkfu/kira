import { DEFAULT_MODE } from "@kira/board/TokenKinds"

// Layers read from a paste, before they are HTML (LayersPaste.ts): an instance holds all it shows,
// so it can be told from its component, and be written as one that changes some of it.

export interface Piece {
	readonly kind: "frame" | "text" | "vector" | "image"
	/** what it was called where it was copied: an instance's layers have their component's */
	readonly id: string
	readonly name: string
	readonly styles: ReadonlyMap<string, string>
	/** a text's words, a drawing's markup, or where a picture's file is */
	readonly content: string
	readonly inside: ReadonlyArray<Piece>
	readonly hidden: boolean
	readonly is:
		| { readonly _tag: "Layer" }
		| { readonly _tag: "Component" }
		| { readonly _tag: "Instance"; readonly of: string }
	/** pictures on it whose files did not come along */
	readonly pictures: number
	/** the masks in it that were left out, by name */
	readonly masks: ReadonlyArray<string>
}

/** What some pieces came to as HTML. */
export interface Written {
	readonly html: string
	/** the same, each layer straight on the page apart */
	readonly tops: ReadonlyArray<string>
	readonly count: number
	readonly pictures: number
	readonly components: number
	/** instances written as the layers they show */
	readonly copies: number
	readonly masks: ReadonlyArray<string>
}

/** What an instance changes of one layer its component draws. */
interface Change {
	styles?: Record<string, string>
	content?: string
	hidden?: boolean
	master?: string
}
interface AsInstance {
	readonly styles: ReadonlyMap<string, string>
	readonly changes: ReadonlyMap<string, Change>
}

export const escaped = (text: string) =>
	text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")

/** Between the layers of a path to a part of an instance (board/Instances.ts). */
const APART = "~"

/** What undoes a style of its component's on an instance that has none. */
const without = (prop: string) =>
	prop === "mode" ? DEFAULT_MODE : prop === "display" ? "block" : "initial"

/** Every piece, those an instance only shows left out. */
const kept = (pieces: ReadonlyArray<Piece>): ReadonlyArray<Piece> =>
	pieces.flatMap((piece) => [piece, ...(piece.is._tag === "Instance" ? [] : kept(piece.inside))])

/** The pieces with no hidden ones among them. */
export const shownOnly = (pieces: ReadonlyArray<Piece>): ReadonlyArray<Piece> =>
	pieces.flatMap((piece) => (piece.hidden ? [] : [{ ...piece, inside: shownOnly(piece.inside) }]))

export const hiddenIn = (pieces: ReadonlyArray<Piece>): number =>
	pieces.reduce((sum, piece) => sum + (piece.hidden ? 1 : 0) + hiddenIn(piece.inside), 0)

export const writePieces = (tops: ReadonlyArray<Piece>): Written => {
	const components = new Map(
		kept(tops).flatMap((piece) =>
			piece.is._tag === "Component" ? [[piece.id, piece] as const] : [],
		),
	)
	const told = new Map<Piece, AsInstance | undefined>()

	/** An instance as its component and what it changes; undefined when that is not all it shows. */
	const asInstance = (piece: Piece): AsInstance | undefined => {
		if (told.has(piece)) {
			return told.get(piece)
		}
		const component = piece.is._tag === "Instance" ? components.get(piece.is.of) : undefined
		const changes = new Map<string, Change>()
		const instance =
			component !== undefined && compare(component.inside, piece.inside, "", changes)
				? { styles: ownStyles(component.styles, piece.styles), changes }
				: undefined
		told.set(piece, instance)
		return instance
	}

	const ownStyles = (under: Piece["styles"], styles: Piece["styles"]) =>
		new Map([
			...[...under.keys()].flatMap((prop) =>
				styles.has(prop) ? [] : [[prop, without(prop)] as const],
			),
			...[...styles].filter(([prop, value]) => under.get(prop) !== value),
		])

	/** Puts what `now` changes of `was` in `changes`; false when it holds what no change can say. */
	const compare = (
		was: ReadonlyArray<Piece>,
		now: ReadonlyArray<Piece>,
		under: string,
		changes: Map<string, Change>,
	): boolean => {
		const known = new Set(was.map((piece) => piece.id))
		if (now.some((piece) => !known.has(piece.id) && !piece.hidden)) {
			return false
		}
		return was.every((piece) => {
			const path = `${under}${piece.id}`
			const other = now.find((each) => each.id === piece.id)
			if (other === undefined) {
				// it draws nothing now, as a text with no words does
				if (!piece.hidden) {
					changes.set(path, { hidden: true })
				}
				return true
			}
			if (other.kind !== piece.kind) {
				return false
			}
			const change: Change = {}
			const instance = asInstance(piece)
			let base: Pick<Piece, "styles" | "inside"> = piece
			if (
				instance !== undefined &&
				piece.is._tag === "Instance" &&
				other.is._tag === "Instance" &&
				piece.is.of !== other.is.of
			) {
				const swapped = components.get(other.is.of)
				if (swapped === undefined) {
					return false
				}
				change.master = other.is.of
				base = {
					styles: new Map([...swapped.styles, ...instance.styles]),
					inside: swapped.inside,
				}
			}
			const styles = [
				// "" takes away what the component has there
				...[...base.styles.keys()].flatMap((prop) =>
					other.styles.has(prop) ? [] : [[prop, ""] as const],
				),
				...[...other.styles].filter(([prop, value]) => base.styles.get(prop) !== value),
			]
			if (styles.length > 0) {
				change.styles = Object.fromEntries(styles)
			}
			if (other.content !== piece.content) {
				change.content = other.content
			}
			if (other.hidden !== piece.hidden) {
				change.hidden = other.hidden
			}
			if (Object.keys(change).length > 0) {
				changes.set(path, change)
			}
			return compare(base.inside, other.inside, `${path}${APART}`, changes)
		})
	}

	let count = 0
	let pictures = 0
	let copies = 0
	const masks: Array<string> = []

	const write = (piece: Piece, inComponent: boolean): string => {
		count += 1
		pictures += piece.pictures
		const instance = asInstance(piece)
		const styles = [...(instance ?? piece).styles]
			.map(([prop, value]) => `${prop}: ${value}`)
			.join("; ")
		const within = inComponent || piece.is._tag === "Component"
		const attributes = [
			["data-layer", within ? piece.id : ""],
			["style", styles],
		]
			.flatMap(([name = "", value = ""]) => (value === "" ? [] : [` ${name}="${escaped(value)}"`]))
			.join("")
			.concat(piece.hidden ? ' hidden=""' : "")
		if (piece.kind === "image") {
			return `<img alt="${escaped(piece.name)}"${piece.content === "" ? "" : ` src="${escaped(piece.content)}"`}${attributes}>`
		}
		const open = `<div data-kind="${piece.kind}"${piece.name === "" ? "" : ` data-name="${escaped(piece.name)}"`}${attributes}`
		if (instance !== undefined && piece.is._tag === "Instance") {
			const changes =
				instance.changes.size === 0
					? ""
					: ` data-overrides="${escaped(JSON.stringify(Object.fromEntries(instance.changes)))}"`
			return `${open} data-instance-of="${piece.is.of}"${changes}></div>`
		}
		masks.push(...piece.masks)
		copies += piece.is._tag === "Instance" ? 1 : 0
		const component = piece.is._tag === "Component" ? ` data-component="${piece.id}"` : ""
		const inside =
			piece.kind === "text"
				? piece.content.split("\n").map(escaped).join("<br>")
				: piece.kind === "vector"
					? piece.content
					: piece.inside.map((each) => write(each, within)).join("")
		return `${open}${component}>${inside}</div>`
	}

	const written = tops.map((piece) => write(piece, false))
	return {
		html: written.join("\n"),
		tops: written,
		count,
		pictures,
		components: components.size,
		copies,
		masks,
	}
}

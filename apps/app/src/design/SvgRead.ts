import type { PicturesHtml } from "@kira/board/CanvasHtml"
import { BOX_STYLES, TYPE_STYLES } from "./ExportSvg.ts"
import type { Computed, Exported, Laid, Piece, Size } from "./ExportSvg.ts"
import { laidOut } from "./Look.ts"
import type { Rect } from "./Look.ts"

/**
 * Reads a layer as a browser lays it out, for an SVG of it (ExportSvg.ts): each layer's box before
 * it is turned, how it is turned, its styles as computed, and each line of its words where it is
 * drawn. A box on the screen says none of that of a turned layer, so nothing is turned while the
 * boxes are read.
 */

/**
 * Leaves every layer unturned where it is laid out. What is placed in a turned layer is placed from
 * it, so it stays one that others are placed from.
 */
export const UNTURNED =
	'<style>[data-ground] :is([style*="rotate"], [style*="scale"], [style*="transform"], [style*="translate"]) { rotate: none !important; scale: none !important; translate: none !important; transform: translate(0) !important; }</style>'

const stylesOf = (style: CSSStyleDeclaration, props: ReadonlyArray<string>): Computed =>
	Object.fromEntries(props.map((prop) => [prop, style.getPropertyValue(prop)]))

/** How an element is turned about the corner of its own box; undefined for not at all. */
const turnOf = (style: CSSStyleDeclaration, box: Size): DOMMatrix | undefined => {
	const [rotate, scale, translate, transform] = [
		style.rotate,
		style.scale,
		style.translate,
		style.transform,
	]
	if ([rotate, scale, translate, transform].every((each) => each === "none" || each === "")) {
		return undefined
	}
	const [ox = 0, oy = 0] = style.transformOrigin.split(" ").map(Number.parseFloat)
	const lengths = (translate === "none" ? "" : translate).split(" ")
	const moved = (at: number, whole: number) => {
		const said = lengths[at] ?? ""
		const value = Number.parseFloat(said) || 0
		return said.endsWith("%") ? (value / 100) * whole : value
	}
	const [sx = 1, sy = sx] = scale === "none" ? [] : scale.split(" ").map(Number.parseFloat)
	return new DOMMatrix()
		.translate(ox + moved(0, box.width), oy + moved(1, box.height))
		.rotate(rotate === "none" ? 0 : Number.parseFloat(rotate))
		.scale(sx, sy)
		.multiply(new DOMMatrix(transform === "none" ? "" : transform))
		.translate(-ox, -oy)
}

const HAS_RIGHT_TO_LEFT = /[\u0590-\u08FF\uFB1D-\uFEFC]/u
/** Words whose letters are each where the one before ends, with nothing left out between. */
const isPlain = (text: string) =>
	!/^\s|\s$|\s\s|[\t\n\r]/u.test(text) && !HAS_RIGHT_TO_LEFT.test(text)

/** Words as `text-transform` writes them. */
const cased = (text: string, how: string, startsWord: boolean): string =>
	how === "uppercase"
		? text.toLocaleUpperCase()
		: how === "lowercase"
			? text.toLocaleLowerCase()
			: how === "capitalize" && startsWord
				? text.toLocaleUpperCase()
				: text

const elementOver = (node: Node): HTMLElement | undefined =>
	node.parentElement === null || node.parentElement.closest("[data-ground]") === null
		? undefined
		: node.parentElement

/** The lines drawn under or through an element's words: those of what holds it are drawn there too. */
const linesOf = (element: HTMLElement): string => {
	const found = new Set<string>()
	for (let at: HTMLElement | undefined = element; at !== undefined; at = elementOver(at)) {
		for (const line of getComputedStyle(at).textDecorationLine.split(" ")) {
			if (line !== "none" && line !== "") {
				found.add(line)
			}
		}
	}
	return [...found].join(" ")
}

/** Reads how far a font's letters stand over the line they are on, once for each font. */
const makeAscents = (ground: Element) => {
	const known = new Map<string, number>()
	return (styles: Computed): number => {
		const font = TYPE_STYLES.filter((prop) => prop.startsWith("font-"))
		const key = font.map((prop) => styles[prop]).join("|")
		const had = known.get(key)
		if (had !== undefined) {
			return had
		}
		const line = document.createElement("div")
		line.style.cssText = "position: absolute; white-space: pre; line-height: normal"
		for (const prop of font) {
			line.style.setProperty(prop, styles[prop] ?? "")
		}
		const letter = document.createTextNode("x")
		// a box with nothing in it stands on the line
		const foot = document.createElement("span")
		foot.style.cssText = "display: inline-block; width: 0; height: 0"
		line.append(letter, foot)
		ground.append(line)
		const range = document.createRange()
		range.selectNodeContents(letter)
		const ascent = foot.getBoundingClientRect().bottom - range.getBoundingClientRect().top
		line.remove()
		known.set(key, ascent)
		return ascent
	}
}

/** The widest box of a range: a letter where a line breaks has an empty one on the line before. */
const seenAt = (range: Range): DOMRect | undefined =>
	[...range.getClientRects()].toSorted((one, other) => other.width - one.width)[0]

/** Each run of an element's words that is drawn on one line and one way. */
const piecesOf = (
	element: HTMLElement,
	ascentOf: (styles: Computed) => number,
	from: DOMRect,
): ReadonlyArray<Piece> => {
	const pieces: Array<Piece> = []
	const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" })
	const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
	const range = document.createRange()
	for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
		const parent = node.parentElement
		const text = node.nodeValue ?? ""
		if (parent === null || text === "") {
			continue
		}
		const style = getComputedStyle(parent)
		const styles = stylesOf(style, TYPE_STYLES)
		const how = style.textTransform
		const spread = style.textAlign === "justify"
		const lines = linesOf(parent)
		const ascent = ascentOf(styles)
		const drawn: Array<Piece> = []
		range.selectNodeContents(node)
		const whole = [...range.getClientRects()]
		const units =
			whole.length === 1 && isPlain(text) && how !== "capitalize"
				? [{ segment: text, index: 0 }]
				: [...letters.segment(text)]
		let before = " "
		for (const { segment, index } of units) {
			range.setStart(node, index)
			range.setEnd(node, index + segment.length)
			const at = seenAt(range)
			const startsWord = /[\s\p{P}]$/u.test(before)
			before = segment
			if (at === undefined || at.width === 0) {
				continue
			}
			const written = cased(/^\s$/u.test(segment) ? " " : segment, how, startsWord)
			const [left, right] = [at.left - from.left, at.right - from.left]
			const baseline = at.top - from.top + ascent
			const last = drawn.at(-1)
			const goesOn = last !== undefined && Math.abs(last.baseline - baseline) < 0.5
			// words spread to fill their line have more between them than a space
			const apart = spread && last?.text.endsWith(" ") === true
			if (goesOn && !apart && !last.fromRight && Math.abs(last.to - left) < 0.5) {
				drawn[drawn.length - 1] = { ...last, text: last.text + written, to: right }
			} else if (
				goesOn &&
				!apart &&
				Math.abs(last.from - right) < 0.5 &&
				(last.fromRight || last.text.length === 1)
			) {
				drawn[drawn.length - 1] = {
					...last,
					text: last.text + written,
					from: left,
					fromRight: true,
				}
			} else {
				drawn.push({
					text: written,
					from: left,
					to: right,
					baseline,
					fromRight: HAS_RIGHT_TO_LEFT.test(segment),
					lines,
					styles,
				})
			}
		}
		pieces.push(...drawn.filter((each) => each.text.trim() !== "" || each.lines !== ""))
	}
	return pieces
}

const isCut = (element: HTMLElement, style: CSSStyleDeclaration) =>
	(style.textOverflow === "ellipsis" && element.scrollWidth > element.clientWidth) ||
	(!["none", ""].includes(style.getPropertyValue("-webkit-line-clamp")) &&
		element.scrollHeight > element.clientHeight)

/** The order boxes side by side are painted in: by their level, then those placed over the rest. */
const levelOf = (element: HTMLElement): number => {
	const style = getComputedStyle(element)
	const level = Number.parseInt(style.zIndex, 10)
	return Number.isFinite(level) && level !== 0
		? level
		: style.position === "static" && style.opacity === "1" && turnOf(style, NOTHING) === undefined
			? 0
			: 0.5
}
const NOTHING: Size = { width: 0, height: 0 }

const paintOrder = (elements: ReadonlyArray<HTMLElement>) =>
	elements
		.map((element) => ({
			element,
			level: levelOf(element),
			order: Number(getComputedStyle(element).order) || 0,
		}))
		.toSorted((one, other) => one.level - other.level || one.order - other.order)
		.map(({ element }) => element)

const DRAWING = "data:image/svg+xml;charset=utf-8,"

const sizeOf = (src: string): Promise<ReadonlyArray<readonly [string, Size]>> =>
	new Promise((resolve) => {
		const image = new Image()
		image.addEventListener("load", () =>
			resolve(
				image.naturalWidth === 0
					? []
					: [[src, { width: image.naturalWidth, height: image.naturalHeight }]],
			),
		)
		image.addEventListener("error", () => resolve([]))
		image.src = src
	})

/** Where a layer is on the screen, turned, and the boxes and turns of it and all around it. */
export const readForSvg = (ground: PicturesHtml, id: string): Promise<Exported | undefined> =>
	laidOut(ground, async (root) => {
		const base = root.querySelector("[data-ground]")
		const target = [...root.querySelectorAll<HTMLElement>("[data-layer]")].find(
			(each) => each.getAttribute("data-layer") === id,
		)
		if (base === null || target === undefined || target.getClientRects().length === 0) {
			return undefined
		}
		const holders: Array<HTMLElement> = []
		for (let at = elementOver(target); at !== undefined; at = elementOver(at)) {
			if (at.hasAttribute("data-layer")) {
				holders.unshift(at)
			}
		}
		const all = [...holders, target, ...target.querySelectorAll<HTMLElement>("[data-layer]")]
		const turned = target.getBoundingClientRect()
		// a layer's size before it is turned: its place on the screen has it turned
		const turns = new Map(
			all.map((element) => {
				const style = getComputedStyle(element)
				const size = {
					width: Number.parseFloat(style.width) || 0,
					height: Number.parseFloat(style.height) || 0,
				}
				return [element, turnOf(style, size)] as const
			}),
		)
		const orders = new Map(
			all.map((element) => [
				element,
				paintOrder(
					[...element.querySelectorAll<HTMLElement>(":scope > [data-layer]")].filter(
						(each) => each.getClientRects().length > 0 && each.style.visibility !== "hidden",
					),
				),
			]),
		)
		root.querySelector("style")?.insertAdjacentHTML("afterend", UNTURNED)
		const from = target.getBoundingClientRect()
		const boxOf = (element: Element): Rect => {
			const at = element.getBoundingClientRect()
			return {
				x: at.x - from.x,
				y: at.y - from.y,
				width: at.width,
				height: at.height,
			}
		}
		const turnIn = (element: HTMLElement): string | undefined => {
			const turn = turns.get(element)
			if (turn === undefined || turn.isIdentity) {
				return undefined
			}
			const { x, y } = boxOf(element)
			const { a, b, c, d, e, f } = new DOMMatrix().translate(x, y).multiply(turn).translate(-x, -y)
			return `matrix(${[a, b, c, d, e, f].map((each) => Number(each.toFixed(6))).join(" ")})`
		}
		const ascentOf = makeAscents(base)
		const holdsOf = (element: HTMLElement, style: CSSStyleDeclaration): Laid["holds"] => {
			switch (element.getAttribute("data-kind")) {
				case "image":
					return { _tag: "Picture", src: element.getAttribute("src") ?? "" }
				case "vector": {
					const src = element.getAttribute("src") ?? ""
					return src.startsWith(DRAWING)
						? { _tag: "Drawing", markup: decodeURIComponent(src.slice(DRAWING.length)) }
						: { _tag: "Picture", src: "" }
				}
				case "text":
					return {
						_tag: "Words",
						pieces: piecesOf(element, ascentOf, from),
						cut: isCut(element, style),
					}
				case "control":
					return { _tag: "Control" }
				case "shader":
					return { _tag: "Shader" }
				default:
					return { _tag: "Layers", layers: (orders.get(element) ?? []).map(read) }
			}
		}
		const read = (element: HTMLElement): Laid => {
			const style = getComputedStyle(element)
			return {
				id: element.getAttribute("data-layer") ?? "",
				name: element.getAttribute("data-name") ?? "Layer",
				box: boxOf(element),
				turn: turnIn(element),
				styles: stylesOf(style, BOX_STYLES),
				holds: holdsOf(element, style),
			}
		}
		const layer = read(target)
		const around = holders.flatMap((element) => turnIn(element) ?? [])
		const shown = new Set(
			[target, ...target.querySelectorAll<HTMLElement>("[data-layer]")].flatMap((element) => [
				...(element.getAttribute("src")?.startsWith("data:") === true
					? [element.getAttribute("src") ?? ""]
					: []),
				...[...getComputedStyle(element).backgroundImage.matchAll(/url\("(data:[^"]*)"\)/gu)].map(
					(each) => each[1] ?? "",
				),
			]),
		)
		return {
			layer,
			around,
			cut: {
				x: turned.x - from.x,
				y: turned.y - from.y,
				width: turned.width,
				height: turned.height,
			},
			sizes: new Map((await Promise.all([...shown].map(sizeOf))).flat()),
		}
	})

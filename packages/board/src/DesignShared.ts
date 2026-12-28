import {
	colorAround,
	fontsOf,
	layersIn,
	linkedFrame,
	pagesOf,
	tokensFor,
	tokensOf,
} from "./Canvas.ts"
import type { Canvas, Layer } from "./Canvas.ts"
import { aloneHtml, drawingSrc } from "./CanvasHtml.ts"
import { fontRule, fontSources } from "./FontFile.ts"
import type { FontSource } from "./FontFile.ts"
import { controlIn, controlText } from "./Control.ts"
import type { Control } from "./Control.ts"
import { drawnCanvas } from "./Instances.ts"
import { withStill } from "./Shader.ts"
import { digestOf } from "./TextDigest.ts"
import { resolved } from "./TokenKinds.ts"
import { atFrameWidth } from "./Widths.ts"
import { without } from "./Without.ts"

/**
 * What someone outside the workspace may see of a design: its pages as they are drawn, and nothing
 * of how it is made. A guest reads the source of the page, so what is left out here is left out of
 * the HTML, not hidden in it: hidden layers and their pictures, names, ids, components, the names
 * of tokens and text styles, guides, export settings and where a component is in code. Comments,
 * people, versions and edits are not in a canvas at all, and nothing here reads them.
 *
 * Built from nothing up: a layer is given each field it is drawn by, so a field added to a layer
 * later is not sent until someone adds it here.
 *
 * Pure: no document, no clock.
 */

/** A page as a guest is given it. */
interface GuestPage {
	readonly position: string
	readonly name: string
	/** the color behind it, its tokens written out; empty or none draws the viewer's own */
	readonly background: string | undefined
	/** its top layers, the back one first */
	readonly tops: ReadonlyArray<{ readonly layer: Layer; readonly position: string }>
}

/** A design with only what a guest may see in it. */
interface Shared {
	readonly canvas: Canvas
	readonly pages: ReadonlyArray<GuestPage>
	readonly fonts: ReadonlyArray<FontSource>
	/** the pictures and fonts that are drawn, by id: a guest may read these and no other */
	readonly files: ReadonlyArray<string>
}

const STORED = /\/api\/files\/([\w-]{1,80})/gu
const filesIn = (text: string): ReadonlyArray<string> =>
	[...text.matchAll(STORED)].map(([, id = ""]) => id)

/** Not on the page: hidden, or not shown at its frame's width with no state that shows it. */
const unseen = ({ hidden, styles }: Layer): boolean =>
	hidden ||
	(styles.get("display") === "none" && ![...styles.keys()].some((key) => key.endsWith(":display")))

const UNDRAWN = /<!--|<(?:title|desc|metadata)(?=[\s/>])[^<>]*>/u
const endOfUndrawn = (mark: string): RegExp =>
	mark === "<!--"
		? /-->/u
		: mark.endsWith("/>")
			? /(?:)/u
			: new RegExp(`</${/[a-z]+/iu.exec(mark)?.[0] ?? ""}\\s*>`, "u")
/** A drawing without what its maker wrote in it that is not drawn. */
const drawnMarkup = (markup: string): string =>
	without(markup, UNDRAWN, endOfUndrawn).replaceAll(
		/\sdata-[\w-]+\s*=\s*(?:"[^"]*"|'[^']*')/giu,
		"",
	)

type Say = (words: string) => string

const CDATA = "<![CDATA["

/**
 * A drawing with its words, its labels and the addresses it links to said so. The rest of its markup
 * is left alone: its shapes, its style sheet and a picture inside it read like keys.
 */
const drawingSaid = (markup: string, say: Say): string => {
	// what looks like a key goes on to the next space, so what is around the words is not said with them
	const inWords = (words: string) => words.split("]]>").map(say).join("]]>")
	return markup.replaceAll(/(<[^<>]*>)([^<]*)/gu, (_, tag: string, words: string) => {
		const said = tag.startsWith(CDATA)
			? `${CDATA}${inWords(tag.slice(CDATA.length))}`
			: tag.replaceAll(
					/(\s(?:(?:xlink:)?href|aria-label)\s*=\s*)("(?!data:)[^"]*"|'(?!data:)[^']*')/giu,
					(__, name: string, value: string) =>
						`${name}${value.slice(0, 1)}${say(value.slice(1, -1))}${value.slice(-1)}`,
				)
		return `${said}${/^<style\b/iu.test(tag) ? words : inWords(words)}`
	})
}

const controlSaid = (control: Control, say: Say): Control => {
	switch (control._tag) {
		case "Field":
		case "Area":
			return { ...control, placeholder: say(control.placeholder), value: say(control.value) }
		case "Select":
			return {
				...control,
				options: [...new Set(control.options.map(say))],
				value: say(control.value),
			}
		case "Radio":
			return { ...control, group: say(control.group) }
		case "Check":
		case "Switch":
		case "Range":
			return control
	}
}

/** What a layer holds, with its words said so. */
const contentSaid = ({ kind, content }: Layer, say: Say): string => {
	if (kind === "text") {
		return say(content)
	}
	const control = kind === "control" ? controlIn(content) : undefined
	return control === undefined ? content : controlText(controlSaid(control, say))
}

/** Styles with the tokens they name written out; one that names a token that is gone draws nothing. */
const written = (
	styles: Iterable<readonly [string, string]>,
	tokens: ReturnType<typeof tokensFor>,
): ReadonlyMap<string, string> => {
	const all = new Map<string, string>()
	for (const [prop, value] of styles) {
		const said = resolved(value, tokens)
		if (!/var\(\s*--[a-z][a-z0-9-]*\s*\)/u.test(said)) {
			all.set(prop, said)
		}
	}
	// a mode's name is the workspace's own: what it draws is its tokens, and a dark or a light scheme
	const mode = all.get("mode")
	if (mode !== undefined) {
		all.delete("mode")
		if (!all.has("color-scheme")) {
			all.set("color-scheme", mode === "dark" ? "dark" : "light")
		}
	}
	return all
}

/** The canvas a guest is shown, and what is drawn on it. `say` is how words are said to them (GuestKeys.ts). */
export const sharedDesign = (canvas: Canvas, say: Say = (words) => words, link = ""): Shared => {
	// A position in this link's viewer only. Leave out the length of the maker's chosen id.
	const position = (kind: "p" | "f", id: string) =>
		kind + digestOf(JSON.stringify([link, kind, id])).slice(0, 16)
	const drawn = atFrameWidth(drawnCanvas(canvas))
	const inside = new Map<string, Array<Layer>>()
	for (const layer of drawn.layers.values()) {
		if (layer.parent !== null) {
			const beside = inside.get(layer.parent)
			if (beside === undefined) {
				inside.set(layer.parent, [layer])
			} else {
				beside.push(layer)
			}
		}
	}
	const kept: Array<Layer> = []
	/** what a layer is called here: its own id may be words its maker chose */
	const names = new Map<string, string>()
	const keep = (layer: Layer): void => {
		if (layer.deleted || unseen(layer) || names.has(layer.id)) {
			return
		}
		names.set(layer.id, `l${names.size + 1}`)
		kept.push(layer)
		for (const each of inside.get(layer.id) ?? []) {
			keep(each)
		}
	}
	const shown = pagesOf(drawn).map((page) => ({
		...page,
		tops: layersIn(drawn, { page: page.id }),
	}))
	const pageNames = new Map(shown.map(({ id }, at) => [id, `p${at + 1}`]))
	for (const { tops } of shown) {
		for (const layer of tops) {
			keep(layer)
		}
	}
	const layers = new Map<string, Layer>()
	for (const layer of kept) {
		const tokens = tokensFor(drawn, layer)
		const target = linkedFrame(drawn, layer)
		const id = names.get(layer.id) ?? ""
		const content = contentSaid(layer, say)
		layers.set(id, {
			id,
			kind: layer.kind === "shader" ? "frame" : layer.kind,
			page: layer.page === null ? null : (pageNames.get(layer.page) ?? null),
			parent: layer.parent === null ? null : (names.get(layer.parent) ?? null),
			place: layer.place,
			content: layer.kind === "shader" ? "" : content,
			// where each run of a text is counts its letters: one with some hidden is drawn plain
			...(layer.runs === undefined || content !== layer.content
				? {}
				: {
						runs: layer.runs.map(({ from, to, styles }) => ({
							from,
							to,
							styles: Object.fromEntries(written(Object.entries(styles), tokens)),
						})),
					}),
			styles: written(withStill(layer), tokens),
			link: target === undefined ? null : (names.get(target.id) ?? null),
			name: "",
			deleted: false,
			hidden: false,
			locked: false,
			component: false,
			opening: false,
			around: false,
			master: null,
			parts: new Map(),
			given: new Map(),
			props: [],
			source: null,
			textStyle: null,
			guides: null,
		})
	}
	// a drawing goes as a picture of its markup, so none of it is markup of the guest's page
	const colored = { ...drawn, layers }
	for (const layer of kept) {
		const at = layers.get(names.get(layer.id) ?? "")
		if (at?.kind === "vector") {
			layers.set(at.id, {
				...at,
				kind: "image",
				content: drawingSrc(
					drawingSaid(drawnMarkup(layer.content), say),
					tokensFor(drawn, layer),
					colorAround(colored, at),
				),
				styles: new Map([["display", "block"], ...at.styles]),
			})
		}
	}
	const styled = [...layers.values()].flatMap((layer) => [
		...layer.styles.values(),
		...(layer.runs ?? []).flatMap(({ styles }) => Object.values(styles)),
	])
	const values = styled.join("\n")
	const fonts = fontSources(fontsOf(drawn)).filter(({ family }) => values.includes(family))
	const guest: Canvas = {
		pages: new Map(),
		layers,
		tokens: new Map(),
		fonts: new Map(),
		textStyles: new Map(),
		motions: new Map(
			[...drawn.motions].map(([name, motion]) => [
				name,
				{
					...motion,
					steps: motion.steps.map(({ at, styles }) => ({
						at,
						styles: Object.fromEntries(written(Object.entries(styles), tokensOf(drawn))),
					})),
				},
			]),
		),
		seen: new Set(),
	}
	return {
		canvas: guest,
		pages: shown.map(({ id, name, background, tops }, at) => ({
			position: position("p", id),
			name: name.trim() === "" ? `Page ${at + 1}` : say(name),
			background: written([["background", background ?? ""]], tokensOf(drawn)).get("background"),
			tops: tops.flatMap((top) => {
				const layer = layers.get(names.get(top.id) ?? "")
				return layer === undefined ? [] : [{ layer, position: position("f", top.id) }]
			}),
		})),
		fonts,
		files: [
			...new Set([
				...[...layers.values()].flatMap(({ kind, content }) =>
					kind === "image" ? filesIn(content) : [],
				),
				...filesIn(values),
				...fonts.flatMap(({ file }) => filesIn(file)),
			]),
		],
	}
}

/** Where a layer's HTML and its rules load a stored file, as they are written: words that name one stay words. */
const LOADED = /(<img\b[^>]*? src="|url\((?:&quot;|")?)\/api\/files\/([\w-]{1,80})/gu

/** A top layer as HTML to stand by itself, its files read from the guest's addresses. */
export const guestHtml = ({ canvas }: Shared, layer: Layer, at: (file: string) => string): string =>
	aloneHtml(canvas, layer).replaceAll(
		LOADED,
		(_, before: string, id: string) => `${before}${at(id)}`,
	)

/** The rules that load the fonts a guest sees. */
export const guestFaces = ({ fonts }: Shared, at: (file: string) => string): string =>
	fonts
		.map((font) =>
			fontRule(
				font,
				font.file.replaceAll(STORED, (_, id: string) => at(id)),
			),
		)
		.join("\n")

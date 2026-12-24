import { fontsOf, isGenericFamily, partAt, TEXT_STYLE_PARTS, tokensOf } from "./Canvas.ts"
import type { Canvas, Layer } from "./Canvas.ts"
import type { CanvasChange } from "./Designs.ts"
import { ownerOf } from "./Instances.ts"
import type { Run } from "./Runs.ts"
import { kindOf, resolved } from "./TokenKinds.ts"

// The fonts a design is set in, wherever one can be named: a layer's type, a part of its words,
// what an instance or a component's choice changes, a text style and a token.
//
// A stack is read by the font it names first: that is the one it means to be drawn in, and what
// follows is only what to draw while that one is not there.

type Change = typeof CanvasChange.Type

const PROP = "font-family"

/** What kira's own page, or nearly every computer, draws without the design's help. */
const EVERYWHERE = new Set([
	"inter",
	"georgia",
	"times new roman",
	"courier new",
	// how older stacks ask for the computer's own font
	"-apple-system",
	"blinkmacsystemfont",
])

/** The font a stack names first; undefined when it names none by itself. */
export const familyIn = (stack: string): string | undefined => {
	const [first = ""] = stack.split(",")
	const family = first.trim().replaceAll(/^["']|["']$/gu, "")
	return family === "" || family.includes("(") ? undefined : family
}

/** Whether a layer is on a page that is shown, with nothing around it deleted. */
const isKept = (canvas: Canvas, layer: Layer): boolean => {
	let at: Layer | undefined = layer
	for (let steps = 0; at !== undefined && steps <= canvas.layers.size; steps += 1) {
		if (at.deleted) {
			return false
		}
		if (at.parent === null) {
			return canvas.pages.get(at.page ?? "")?.deleted === false
		}
		// what is in an instance's slot goes where the instance does
		at = canvas.layers.get(ownerOf(at.parent))
	}
	return false
}

/**
 * Goes over every place the design names a font, and answers the edits that have each say what
 * `now` makes of it: none while it is left as it was. `layer` is the layer picked to see that
 * place, or null for what the whole design shares.
 */
const eachStack = (
	canvas: Canvas,
	now: (stack: string, layer: string | null) => string,
): ReadonlyArray<Change> => {
	const restyled = (styles: Readonly<Record<string, string>> | undefined, layer: string) => {
		const was = styles?.[PROP]
		// "" is an instance taking its component's font away: no font is named
		const is = was === undefined || was === "" ? was : now(was, layer)
		return is === was ? undefined : { ...styles, [PROP]: is ?? "" }
	}
	/** The runs with their fonts said again; undefined when none changed. */
	const rerun = (runs: ReadonlyArray<Run> | undefined, layer: string) => {
		let changed = false
		const said = (runs ?? []).map((run) => {
			const styles = restyled(run.styles, layer)
			changed ||= styles !== undefined
			return styles === undefined ? run : { ...run, styles }
		})
		return changed ? said : undefined
	}
	const tokens = tokensOf(canvas)
	return [
		...tokens
			.filter((token) => kindOf(token, tokens) === "family")
			.flatMap((token): ReadonlyArray<Change> => {
				const value = now(token.value, null)
				return value === token.value ? [] : [{ _tag: "SetToken", token: token.name, value }]
			}),
		// before the layers: it writes its texts' type itself, and they go on using it
		...[...canvas.textStyles.values()].flatMap((style): ReadonlyArray<Change> => {
			const fontFamily = style.deleted ? style.fontFamily : now(style.fontFamily, null)
			const value = { ...style, fontFamily }
			return fontFamily === style.fontFamily
				? []
				: [
						{
							_tag: "SetTextStyle",
							style: style.name,
							value: {
								fontFamily,
								fontSize: value.fontSize,
								fontWeight: value.fontWeight,
								lineHeight: value.lineHeight,
								letterSpacing: value.letterSpacing,
							},
						},
					]
		}),
		...[...canvas.layers.values()]
			.filter((layer) => isKept(canvas, layer))
			.flatMap((layer): ReadonlyArray<Change> => {
				const { id, content } = layer
				const own = layer.styles.get(PROP)
				const stack = own === undefined ? undefined : now(own, id)
				const runs = rerun(layer.runs, id)
				let choices = false
				const props = layer.props.map((prop) => {
					if (prop._tag !== "Choice") {
						return prop
					}
					const options = prop.options.map((option) => ({
						...option,
						parts: Object.fromEntries(
							Object.entries(option.parts).map(([path, part]) => {
								const styles = restyled(part.styles, id)
								const partRuns = rerun(part.runs, id)
								choices ||= styles !== undefined || partRuns !== undefined
								return [
									path,
									{
										...part,
										...(styles !== undefined && { styles }),
										...(partRuns !== undefined && { runs: partRuns }),
									},
								]
							}),
						),
					}))
					return { ...prop, options }
				})
				return [
					...(stack === undefined || stack === own
						? []
						: [{ _tag: "SetStyle" as const, layer: id, prop: PROP, value: stack }]),
					...(runs === undefined
						? []
						: [
								{
									_tag: "SetLayer" as const,
									layer: id,
									slot: "content" as const,
									value: content,
									runs,
								},
							]),
					...(choices
						? [
								{
									_tag: "SetLayer" as const,
									layer: id,
									slot: "props" as const,
									value: JSON.stringify(props),
									strict: true,
									before: JSON.stringify(layer.props),
								},
							]
						: []),
					...[...layer.parts].flatMap(([part, held]): ReadonlyArray<Change> => {
						// a change to a part its component no longer draws names no font anyone sees
						if (partAt(canvas, layer, part) === undefined) {
							return []
						}
						const styles = restyled(Object.fromEntries(held.styles ?? []), id)
						const partRuns = rerun(held.runs, id)
						return [
							...(styles === undefined
								? []
								: [
										{
											_tag: "SetPartStyle" as const,
											layer: id,
											part,
											prop: PROP,
											value: styles[PROP] ?? null,
										},
									]),
							...(partRuns === undefined || held.content === undefined
								? []
								: [
										{
											_tag: "SetPartLayer" as const,
											layer: id,
											part,
											slot: "content" as const,
											value: held.content,
											runs: partRuns,
										},
									]),
						]
					}),
				]
			}),
	]
}

/** A font the design is set in, and where it comes from. */
export interface FontUse {
	readonly family: string
	/** a file of the design's, what every computer has, or nowhere the design can say */
	readonly from: "carried" | "builtIn" | "missing"
	/** the layers that name it, themselves or for a part; none while only the theme does */
	readonly layers: ReadonlyArray<string>
}

/** The fonts the design is set in, by name. */
export const fontsUsed = (canvas: Canvas): ReadonlyArray<FontUse> => {
	const tokens = tokensOf(canvas)
	const carried = new Map(fontsOf(canvas).map(({ family }) => [family.toLowerCase(), family]))
	const found = new Map<string, { readonly family: string; readonly layers: Set<string> }>()
	eachStack(canvas, (stack, layer) => {
		const family = familyIn(resolved(stack, tokens))
		if (family !== undefined) {
			const key = family.toLowerCase()
			const use = found.get(key) ?? {
				family: carried.get(key) ?? family,
				layers: new Set<string>(),
			}
			found.set(key, use)
			if (layer !== null) {
				use.layers.add(layer)
			}
		}
		return stack
	})
	return [...found]
		.toSorted(([one], [other]) => (one < other ? -1 : 1))
		.map(([key, { family, layers }]) => ({
			family,
			from: carried.has(key)
				? "carried"
				: isGenericFamily(key) || EVERYWHERE.has(key)
					? "builtIn"
					: "missing",
			layers: [...layers],
		}))
}

/** The edits that have everything set in one font set in another, given as a stack. */
export const fontReplaced = (
	canvas: Canvas,
	family: string,
	stack: string,
): ReadonlyArray<Change> =>
	eachStack(canvas, (was) => (familyIn(was)?.toLowerCase() === family.toLowerCase() ? stack : was))

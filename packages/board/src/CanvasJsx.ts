import { parse } from "@babel/parser"
import { Predicate, Result } from "effect"
import { readStyles } from "./CanvasHtml.ts"
import type { OptionChange, PropDef } from "./Canvas.ts"
import { inKey, readKey } from "./States.ts"
import type { State, When } from "./States.ts"
import { readClasses } from "./TailwindRead.ts"

/**
 * A React component's source as the HTML a design is drawn from (CanvasHtml.ts): what CanvasReact.ts
 * and CanvasTailwind.ts write, and what people write by hand. The source is parsed and never run.
 * Each named function is a component; a prop drawn as words is a Text prop, one that shows or hides
 * a part a Toggle, one compared with a word a Choice, and `children` a slot. What only running it
 * would tell is a frame that says so, listed in `left` with its line.
 *
 * Whole libraries come with the parser: load this only when there is source to read.
 */

interface CodeRead {
	readonly html: string
	/** whether it is components, and what is made of them: frames of their own, not part of one */
	readonly whole: boolean
	/** what of it was not read, each with its line */
	readonly left: ReadonlyArray<string>
}

type Statement = ReturnType<typeof parse>["program"]["body"][number]
type Expression = Extract<Statement, { type: "ExpressionStatement" }>["expression"]
type Element = Extract<Expression, { type: "JSXElement" }>
type Child = Element["children"][number]
type Attribute = Extract<Element["openingElement"]["attributes"][number], { type: "JSXAttribute" }>
type FunctionLike = Extract<
	Expression | Statement,
	{ type: "ArrowFunctionExpression" | "FunctionExpression" | "FunctionDeclaration" }
>
type Parameter = FunctionLike["params"][number]
type Pattern = Extract<Parameter, { type: "ObjectPattern" }>
type Members = Extract<Statement, { type: "TSInterfaceDeclaration" }>["body"]["body"]
type Type = Extract<Statement, { type: "TSTypeAliasDeclaration" }>["typeAnnotation"]
type Literal = string | number | boolean | null

/** An element as it will be written. */
interface Box {
	readonly tag: string
	readonly attrs: Map<string, string>
	readonly css: Array<string>
	readonly inside: Array<Box | string>
	/** a drawing's markup, written as it is */
	readonly raw?: string
}

/** A prop as the code reads it, with what it is when nobody says. */
interface Taken {
	readonly name: string
	readonly unsaid?: Expression | undefined
}

type Condition =
	| { readonly _tag: "Flag"; readonly prop: Taken; readonly not: boolean }
	| {
			readonly _tag: "Is"
			readonly prop: Taken
			readonly option: string
			readonly not: boolean
	  }

type Change = { -readonly [K in keyof typeof OptionChange.Type]: (typeof OptionChange.Type)[K] }

/** What a component's prop was found to do. */
interface Use {
	readonly name: string
	unsaid: Literal | undefined
	text: string | undefined
	picture: string | undefined
	readonly shows: Array<string>
	readonly options: Set<string>
	chooses: boolean
	/** what each option changes, by the layer's id */
	readonly parts: Map<string, Map<string, Change>>
	/** layers there only while it is one option */
	readonly only: Array<{ readonly option: string; readonly id: string }>
}

interface Component {
	readonly name: string
	readonly line: number
	readonly make: FunctionLike
}

interface Built {
	readonly root: Box
	readonly defs: ReadonlyArray<PropDef>
	/** props that show a part, whose default the code does not say */
	readonly unsaid: ReadonlySet<string>
	readonly slot: boolean
	/** the components it draws, and those they draw */
	readonly holds: ReadonlySet<string>
}

/** What names mean where an expression stands. */
interface Scope {
	readonly consts: Map<string, Expression>
	/** the name all props are held under */
	param: string | undefined
	/** the props taken out by name, by the name they go by here */
	readonly names: Map<string, Taken>
	readonly uses: Map<string, Use>
	/** the rules of its style elements, by class */
	readonly sheet: Map<string, Array<When & { readonly css: string }>>
	slot: boolean
	readonly holds: Set<string>
}

/** Props whose number is not a length. */
const UNITLESS =
	/^(?:animation-iteration-count|aspect-ratio|column-count|columns|fill-opacity|flex|flex-grow|flex-shrink|font-weight|grid-(?:area|column|row)(?:-(?:start|end))?|line-height|opacity|order|orphans|scale|stop-opacity|stroke-(?:dasharray|dashoffset|miterlimit|opacity|width)|tab-size|widows|z-index|zoom|-webkit-line-clamp|--.*)$/u

/** The functions that join classes, by the names they are imported under. */
const JOINS = /^(?:cn|cx|clsx|classnames|classNames|twMerge|twJoin)$/u

const VOID = /^(?:img|input|br|hr)$/u
const INLINE = /^(?:span|b|strong|i|em|u|s|br)$/u
/** What draws itself and holds no layers. */
const LEAF = /^(?:img|input|textarea|select|svg)$/u

/** An svg's attributes that keep their capitals. */
const CAPITALS =
	/^(?:viewBox|preserveAspectRatio|gradient(?:Units|Transform)|spreadMethod|pattern(?:Units|ContentUnits|Transform)|clipPathUnits|mask(?:Units|ContentUnits)|marker(?:Units|Width|Height)|ref[XY]|path[Ll]ength|textLength|lengthAdjust|stdDeviation|baseFrequency|numOctaves|tableValues|edgeMode|kernelMatrix|surfaceScale|specular(?:Constant|Exponent)|diffuseConstant|startOffset)$/u

/** The rule under a field's placeholder that Control.ts writes: not a look of the layer's own. */
const DIM = "color: color-mix(in srgb, currentColor 50%, transparent); opacity: 1;"

/** The states a style sheet's rule may be for, by its name there. */
const RULE_STATES: ReadonlyMap<string, State> = new Map([
	["hover", "hover"],
	["focus", "focus"],
	["focus-visible", "focus"],
	["active", "pressed"],
	["checked", "checked"],
	["disabled", "disabled"],
	["placeholder", "placeholder"],
])

/** The most of what was left that is named. */
const NAMED_LEFT = 6
/** How deep names are followed into what they name: one may name itself. */
const DEEP = 20

const escaped = (text: string) =>
	text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")

const box = (tag: string, css: ReadonlyArray<string> = []): Box => ({
	tag,
	attrs: new Map(),
	css: [...css],
	inside: [],
})

/** A style object's key as CSS writes it. */
const propOf = (key: string): string =>
	key.startsWith("--")
		? key
		: key.replaceAll(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`).replace(/^ms-/u, "-ms-")

/** An expression without what only TypeScript reads. */
const bare = (expression: Expression): Expression =>
	expression.type === "TSAsExpression" ||
	expression.type === "TSSatisfiesExpression" ||
	expression.type === "TSNonNullExpression" ||
	expression.type === "TSTypeAssertion" ||
	expression.type === "ParenthesizedExpression"
		? bare(expression.expression)
		: expression

const asFunction = (expression: Expression | null | undefined): FunctionLike | undefined => {
	if (expression === null || expression === undefined) {
		return undefined
	}
	const it = bare(expression)
	if (it.type === "ArrowFunctionExpression" || it.type === "FunctionExpression") {
		return it
	}
	// memo(function …), forwardRef((props, ref) => …)
	const [first] = it.type === "CallExpression" ? it.arguments : []
	return first === undefined ||
		first.type === "SpreadElement" ||
		first.type === "ArgumentPlaceholder"
		? undefined
		: asFunction(first)
}

const lineOf = (node: {
	readonly loc?: { readonly start: { readonly line: number } } | null | undefined
}) => node.loc?.start.line ?? 1

/** The words between tags, as JSX reads them: a line's ends are layout, and a line break a space. */
const wordsIn = (written: string): string => {
	const lines = written.split(/\r\n|\n|\r/u)
	const last = lines.findLastIndex((line) => /[^ \t]/u.test(line))
	return lines
		.flatMap((line, at) => {
			const from = at === 0 ? line : line.replace(/^[ \t]+/u, "")
			const words = at === lines.length - 1 ? from : from.replace(/[ \t]+$/u, "")
			return words === "" ? [] : [at === last ? words : `${words} `]
		})
		.join("")
}

const isBlank = (part: Box | string) => typeof part === "string" && part.trim() === ""

/** Whether an element is one text: words, and what says how some of them look. */
const isWords = (each: Box): boolean =>
	each.raw === undefined &&
	!LEAF.test(each.tag) &&
	each.tag !== "button" &&
	each.attrs.get("data-kind") !== "frame" &&
	each.inside.length > 0 &&
	each.inside.every(
		(part) => typeof part === "string" || (INLINE.test(part.tag) && !part.attrs.has("data-layer")),
	)

/** Whether some words in it are given no size by it or what it is in. */
const unsized = (each: Box): boolean =>
	!each.css.some((said) => /^font-size:/u.test(said)) &&
	each.inside.some((part) => (typeof part === "string" ? part.trim() !== "" : unsized(part)))

const written = (each: Box | string, plain: boolean): string => {
	if (typeof each === "string") {
		return escaped(each)
	}
	if (each.raw !== undefined && each.tag === "svg") {
		return each.raw
	}
	// with Tailwind's reset a tag looks like nothing of its own
	const attrs = new Map([
		...(plain && !INLINE.test(each.tag) ? [["data-kind", ""] as const] : []),
		...each.attrs,
		...(each.css.length === 0 ? [] : [["style", each.css.join("; ")] as const]),
	])
	// a line's end in a text that keeps its lines is a break; in any other it is a space
	const lines = each.css.some((said) => /^white-space:\s*(?:pre|break)/u.test(said))
	const open = `<${each.tag}${[...attrs].map(([name, value]) => ` ${name}="${escaped(value)}"`).join("")}>`
	return VOID.test(each.tag)
		? open
		: `${open}${
				each.raw ??
				each.inside
					.map((part) => {
						const words = written(part, plain)
						return typeof part === "string" && lines ? words.replaceAll("\n", "<br>") : words
					})
					.join("")
			}</${each.tag}>`
}

const usedAs = (scope: Scope, name: string): Use => {
	const held = scope.uses.get(name)
	if (held !== undefined) {
		return held
	}
	const made: Use = {
		name,
		unsaid: undefined,
		text: undefined,
		picture: undefined,
		shows: [],
		options: new Set(),
		chooses: false,
		parts: new Map(),
		only: [],
	}
	scope.uses.set(name, made)
	return made
}

/** Has what is said of one layer said of another it became part of. */
const renamed = (scope: Scope, from: string, to: string): void => {
	for (const use of scope.uses.values()) {
		use.text = use.text === from ? to : use.text
		for (const change of use.parts.values()) {
			const its = change.get(from)
			if (its !== undefined) {
				change.delete(from)
				change.set(to, { ...change.get(to), ...its })
			}
		}
	}
}

/** What an option changes of one layer, to be added to. */
const changeOf = (use: Use, option: string, id: string): Change => {
	use.chooses = true
	use.options.add(option)
	const parts = use.parts.get(option) ?? new Map<string, Change>()
	use.parts.set(option, parts)
	const change = parts.get(id) ?? {}
	parts.set(id, change)
	return change
}

/** A component's props as the design holds them, in the order its type says them. */
const defsOf = (uses: ReadonlyArray<Use>): ReadonlyArray<PropDef> =>
	uses.flatMap((use): ReadonlyArray<PropDef> => {
		const { name } = use
		const options = [...use.options]
		for (const { option, id } of use.only) {
			for (const other of options.filter((each) => each !== option)) {
				changeOf(use, other, id).hidden = true
			}
		}
		const words = use.text ?? use.picture
		return [
			...(words === undefined
				? []
				: [
						{
							_tag: use.text === undefined ? ("Picture" as const) : ("Text" as const),
							id: name,
							name,
							layer: words,
						},
					]),
			...(use.shows.length === 0
				? []
				: [
						{
							_tag: "Toggle" as const,
							// one prop may be a part's words and whether it is there: two of the design's
							id: words === undefined ? name : `show ${name}`,
							name: words === undefined ? name : `show ${name}`,
							layers: use.shows,
							shown: use.unsaid !== false,
						},
					]),
			...(use.chooses && options.length > 0
				? [
						{
							_tag: "Choice" as const,
							id: name,
							name,
							options: options.map((option) => ({
								id: option,
								name: option,
								parts: Object.fromEntries(use.parts.get(option) ?? []),
							})),
							default: typeof use.unsaid === "string" ? use.unsaid : (options[0] ?? ""),
						},
					]
				: []),
		]
	})

interface SheetRead {
	/** its keyframes, as they are */
	readonly moves: string
	readonly left: ReadonlyArray<string>
}

/** The rules of a style element, by the class each is for, and its keyframes as they are. */
const readSheet = (css: string, sheet: Scope["sheet"]): SheetRead => {
	const moves: Array<string> = []
	const left: Array<string> = []
	const rules = css
		.replaceAll(/\/\*[\s\S]*?\*\//gu, "")
		.replaceAll(/@keyframes\s[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/gu, (each) => {
			moves.push(each)
			return ""
		})
	// the rules of any width, and then those from one up
	const wide = [
		...rules.matchAll(
			/@media\s*\(\s*(?:width\s*>=|min-width\s*:)\s*([\d.]+)(px|rem|em)\s*\)\s*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/gu,
		),
	]
	const all = [
		{ width: undefined, css: wide.reduce((rest, [whole]) => rest.replace(whole, ""), rules) },
		...wide.map(([, count = "", unit = "", inside = ""]) => ({
			width: String(Math.round(Number(count) * (unit === "px" ? 1 : 16))),
			css: inside,
		})),
	].flatMap(({ width, css: some }) =>
		[...some.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].map(
			([, selectors = "", said = ""]) => ({ width, selectors, said }) as const,
		),
	)
	for (const { width, selectors, said } of all) {
		for (const selector of selectors.split(",")) {
			const plain = selector
				.replaceAll(/:not\([^()]*\)/gu, "")
				.replaceAll(/:where|[()]/gu, "")
				.trim()
			const found = /^(?:\.[\w-]+:([\w-]+)\s+)?\.([\w-]+)(?:::?([\w-]+))?$/u.exec(plain)
			const when = found?.[1] ?? found?.[3]
			const state = when === undefined ? undefined : RULE_STATES.get(when)
			const name = found?.[2]
			if (name === undefined || (when !== undefined && state === undefined)) {
				left.push(`the rule ${selector.trim()}`)
				continue
			}
			const held = sheet.get(name) ?? []
			sheet.set(name, held)
			held.push({ state, width, css: said.trim() })
		}
	}
	return { moves: moves.join("\n"), left }
}

/** The words of a type that is one of some words: `"small" | "large"`. */
const optionsOf = (
	type: Type | undefined,
	types: ReadonlyMap<string, Type>,
): ReadonlyArray<string> => {
	if (type === undefined) {
		return []
	}
	if (type.type === "TSTypeReference") {
		const named = type.typeName.type === "Identifier" ? types.get(type.typeName.name) : undefined
		return named === undefined || named.type === "TSTypeReference" ? [] : optionsOf(named, types)
	}
	const all = type.type === "TSUnionType" ? type.types : [type]
	const words = all.flatMap((each) =>
		each.type === "TSLiteralType" && each.literal.type === "StringLiteral"
			? [each.literal.value]
			: [],
	)
	return all.every((each) => each.type === "TSLiteralType" || each.type === "TSUndefinedKeyword")
		? words
		: []
}

interface Given {
	/** the design's tokens: Tailwind's short names may be theirs */
	readonly tokens: Iterable<string>
	/** where its stored pictures are read from in code written here */
	readonly origin: string
}

/** Source that does not parse, and the line it stops at. */
interface CodeUnread {
	readonly line: number
}

const parsed = (source: string) =>
	parse(source, {
		sourceType: "module",
		plugins: ["typescript", "jsx"],
		allowReturnOutsideFunction: true,
	})

/** Source as its tree, or the line the parser stops at. */
const attempt = (source: string) =>
	Result.try({
		try: () => parsed(source),
		catch: (error) =>
			Predicate.hasProperty(error, "loc") &&
			Predicate.hasProperty(error.loc, "line") &&
			Predicate.isNumber(error.loc.line)
				? error.loc.line
				: 1,
	})

/** A component's source, or some JSX, as the HTML that draws it. */
export const readJsx = (source: string, { tokens, origin }: Given): CodeRead | CodeUnread => {
	const plainly = attempt(source)
	// several elements side by side are a paste of part of a component
	const fragment = `<>${source}\n</>`
	const whole = Result.isSuccess(plainly) ? plainly : attempt(fragment)
	if (Result.isFailure(whole)) {
		return { line: Result.isFailure(plainly) ? plainly.failure : 1 }
	}
	const file = whole.success
	const text = whole === plainly ? source : fragment

	const left = new Map<string, string>()
	const note = (what: string, node: Parameters<typeof lineOf>[0]) => {
		const short = what.replaceAll(/\s+/gu, " ").slice(0, 60)
		const line = lineOf(node)
		left.set(`${short}:${line}`, `${short} (line ${line})`)
	}
	const sourceOf = (node: { readonly start?: number | null; readonly end?: number | null }) =>
		text.slice(node.start ?? 0, node.end ?? 0)

	// ---- what the file names

	const consts = new Map<string, Expression>()
	const types = new Map<string, Type>()
	const members = new Map<string, Members>()
	const components = new Map<string, Component>()
	const roots: Array<Expression> = []
	const theme = new Set(tokens)
	/** what goes in the drawing's style element */
	const themed: Array<string> = []
	const defined = new Map<string, string>()
	let tailwind = false

	for (const { value } of file.comments ?? []) {
		// the theme CanvasTailwind.ts says to add
		for (const [block] of value.matchAll(/@theme[^{]*\{[^{}]*\}/gu)) {
			themed.push(block)
			for (const [, name = ""] of block.matchAll(/--([\w-]+)\s*:/gu)) {
				theme.add(name)
			}
		}
		if (value.includes("@keyframes")) {
			themed.push(readSheet(value.slice(value.indexOf("@keyframes")), new Map()).moves)
		}
	}

	const named = (name: string, value: Expression | null | undefined) => {
		const make = /^[A-Z]/u.test(name) ? asFunction(value) : undefined
		if (make !== undefined) {
			components.set(name, { name, line: lineOf(make), make })
		} else if (value !== null && value !== undefined) {
			consts.set(name, value)
		}
	}
	const top = (statement: Statement): void => {
		switch (statement.type) {
			case "FunctionDeclaration": {
				const name = statement.id?.name ?? "Component"
				if (/^[A-Z]/u.test(name)) {
					components.set(name, { name, line: lineOf(statement), make: statement })
				}
				return
			}
			case "VariableDeclaration":
				for (const { id, init } of statement.declarations) {
					if (id.type === "Identifier") {
						named(id.name, init)
					}
				}
				return
			case "TSInterfaceDeclaration":
				members.set(statement.id.name, statement.body.body)
				return
			case "TSTypeAliasDeclaration":
				if (statement.typeAnnotation.type === "TSTypeLiteral") {
					members.set(statement.id.name, statement.typeAnnotation.members)
				} else {
					types.set(statement.id.name, statement.typeAnnotation)
				}
				return
			case "ExportNamedDeclaration":
				if (statement.declaration !== null && statement.declaration !== undefined) {
					top(statement.declaration)
				}
				return
			case "ExportDefaultDeclaration": {
				const it = statement.declaration
				if (it.type === "FunctionDeclaration") {
					top(it)
				} else if (it.type !== "TSDeclareFunction" && it.type !== "ClassDeclaration") {
					if (asFunction(it) === undefined) {
						top({ ...statement, type: "ExpressionStatement", expression: it })
					} else {
						named("Component", it)
					}
				}
				return
			}
			case "ClassDeclaration":
				note(`the class ${statement.id?.name ?? ""}`, statement)
				return
			case "ExpressionStatement": {
				const it = bare(statement.expression)
				if (it.type === "JSXElement" || it.type === "JSXFragment") {
					roots.push(it)
				}
				return
			}
			case "ReturnStatement":
				if (statement.argument !== null && statement.argument !== undefined) {
					roots.push(statement.argument)
				}
				return
			default:
		}
	}
	file.program.body.forEach(top)

	// ---- expressions

	const taken = (expression: Expression, scope: Scope): Taken | undefined => {
		const it = bare(expression)
		if (it.type === "Identifier") {
			return scope.names.get(it.name)
		}
		if (it.type === "MemberExpression") {
			return it.object.type === "Identifier" &&
				it.object.name === scope.param &&
				!it.computed &&
				it.property.type === "Identifier"
				? { name: it.property.name }
				: undefined
		}
		if (it.type === "LogicalExpression" && it.operator !== "&&") {
			const prop = taken(it.left, scope)
			return prop === undefined || prop.unsaid !== undefined
				? undefined
				: { name: prop.name, unsaid: it.right }
		}
		return undefined
	}
	/** What an expression always is; undefined when only running it would tell. */
	const literal = (
		expression: Expression | null | undefined,
		scope: Scope,
		deep = 0,
	): { readonly value: Literal } | undefined => {
		if (expression === null || expression === undefined || deep > DEEP) {
			return undefined
		}
		const it = bare(expression)
		const prop = taken(it, scope)
		if (prop !== undefined) {
			return literal(prop.unsaid, scope, deep + 1)
		}
		switch (it.type) {
			case "StringLiteral":
			case "NumericLiteral":
			case "BooleanLiteral":
				return { value: it.value }
			case "NullLiteral":
				return { value: null }
			case "Identifier":
				return it.name === "undefined"
					? { value: null }
					: literal(scope.consts.get(it.name), scope, deep + 1)
			case "UnaryExpression": {
				const held = literal(it.argument, scope, deep + 1)
				return it.operator === "-" && typeof held?.value === "number"
					? { value: -held.value }
					: undefined
			}
			case "BinaryExpression": {
				const one = it.left.type === "PrivateName" ? undefined : literal(it.left, scope, deep + 1)
				const other = literal(it.right, scope, deep + 1)
				return it.operator === "+" && one !== undefined && other !== undefined
					? typeof one.value === "number" && typeof other.value === "number"
						? { value: one.value + other.value }
						: { value: `${one.value ?? ""}${other.value ?? ""}` }
					: undefined
			}
			case "TemplateLiteral": {
				const parts = it.expressions.map((each) =>
					isExpression(each) ? literal(each, scope, deep + 1) : undefined,
				)
				return parts.includes(undefined)
					? undefined
					: {
							value: it.quasis
								.map(({ value }, at) => `${value.cooked ?? value.raw}${parts[at]?.value ?? ""}`)
								.join(""),
						}
			}
			default:
				return undefined
		}
	}
	const condition = (expression: Expression, scope: Scope): Condition | undefined => {
		const it = bare(expression)
		if (it.type === "UnaryExpression" && it.operator === "!") {
			const held = condition(it.argument, scope)
			return held === undefined ? undefined : { ...held, not: !held.not }
		}
		if (it.type === "BinaryExpression" && it.left.type !== "PrivateName") {
			const prop = taken(it.left, scope)
			const option = literal(it.right, scope)?.value
			return prop !== undefined && typeof option === "string" && /^[!=]==?$/u.test(it.operator)
				? { _tag: "Is", prop, option, not: it.operator.startsWith("!") }
				: undefined
		}
		const prop = taken(it, scope)
		return prop === undefined ? undefined : { _tag: "Flag", prop, not: false }
	}
	/** The prop's use, its default kept the first time the code says it. */
	const using = (prop: Taken, scope: Scope): Use => {
		const use = usedAs(scope, prop.name)
		use.unsaid ??= literal(prop.unsaid, scope)?.value
		return use
	}

	// ---- elements

	let ids = 0
	const idOf = (each: Box): string => {
		const held = each.attrs.get("data-layer")
		if (held !== undefined) {
			return held
		}
		ids += 1
		each.attrs.set("data-layer", `j${ids}`)
		return `j${ids}`
	}
	/** Has a layer there only while a condition holds. */
	const visibleIf = (each: Box, when: Condition, node: Expression, scope: Scope): void => {
		const use = using(when.prop, scope)
		if (when._tag === "Flag") {
			if (when.not) {
				note(sourceOf(node), node)
			} else {
				use.shows.push(idOf(each))
			}
		} else if (when.not) {
			changeOf(use, when.option, idOf(each)).hidden = true
		} else {
			use.chooses = true
			use.options.add(when.option)
			use.only.push({ option: when.option, id: idOf(each) })
		}
	}
	const optionStyles = (each: Box, when: Condition, css: string, scope: Scope): void => {
		if (when._tag === "Is" && !when.not && css !== "") {
			const change = changeOf(using(when.prop, scope), when.option, idOf(each))
			change.styles = {
				...change.styles,
				...Object.fromEntries(readStyles(css, () => true).styles),
			}
		}
	}

	const classed = (classes: string, node: Expression | Attribute): string => {
		const read = readClasses(classes, theme)
		tailwind ||= read.known > 0
		for (const each of read.left) {
			note(each, node)
		}
		return read.css.join("; ")
	}
	/** The classes an expression says, and those it says only sometimes. */
	const classesIn = (
		expression: Expression,
		scope: Scope,
		add: (classes: string, when: Condition | undefined, node: Expression) => void,
		when?: Condition,
	): void => {
		const it = bare(expression)
		const said = literal(it, scope)
		if (said !== undefined) {
			if (typeof said.value === "string") {
				add(said.value, when, it)
			}
			return
		}
		const both = (test: Expression, yes: Expression, no: Expression | undefined) => {
			const now = when === undefined ? condition(test, scope) : undefined
			if (now === undefined || now._tag === "Flag") {
				note(sourceOf(it), it)
				if (no !== undefined) {
					classesIn(no, scope, add, when)
				}
				return
			}
			const [here, otherwise] = now.not ? [no, yes] : [yes, no]
			if (otherwise !== undefined) {
				classesIn(otherwise, scope, add)
			}
			if (here !== undefined) {
				classesIn(here, scope, add, { ...now, not: false })
			}
		}
		switch (it.type) {
			case "TemplateLiteral":
				it.quasis.forEach(({ value }, at) => {
					add(value.cooked ?? value.raw, when, it)
					const next = it.expressions[at]
					if (next !== undefined && isExpression(next)) {
						classesIn(next, scope, add, when)
					}
				})
				return
			case "CallExpression":
				if (it.callee.type === "Identifier" && JOINS.test(it.callee.name)) {
					for (const each of it.arguments) {
						if (isExpression(each)) {
							classesIn(each, scope, add, when)
						}
					}
					return
				}
				break
			case "ArrayExpression":
				for (const each of it.elements) {
					if (each !== null && isExpression(each)) {
						classesIn(each, scope, add, when)
					}
				}
				return
			case "ObjectExpression":
				for (const each of it.properties) {
					if (each.type === "ObjectProperty" && isExpression(each.value)) {
						const name = keyIn(each.key)
						if (name !== undefined) {
							both(each.value, { ...it, type: "StringLiteral", value: name }, undefined)
						}
					}
				}
				return
			case "LogicalExpression":
				if (it.operator === "&&") {
					both(it.left, it.right, undefined)
					return
				}
				break
			case "ConditionalExpression":
				both(it.test, it.consequent, it.alternate)
				return
			case "MemberExpression": {
				// a look for each option, by its name: sizes[size]
				const prop =
					it.computed && isExpression(it.property) ? taken(it.property, scope) : undefined
				const table = it.object.type === "Identifier" ? scope.consts.get(it.object.name) : undefined
				const held = table === undefined ? undefined : bare(table)
				if (prop !== undefined && held?.type === "ObjectExpression") {
					const unsaid = literal(prop.unsaid, scope)?.value
					held.properties.forEach((each, at) => {
						const option = each.type === "ObjectProperty" ? keyIn(each.key) : undefined
						if (
							option === undefined ||
							each.type !== "ObjectProperty" ||
							!isExpression(each.value)
						) {
							return
						}
						if (unsaid === undefined ? at === 0 : option === unsaid) {
							classesIn(each.value, scope, add)
						}
						classesIn(each.value, scope, add, { _tag: "Is", prop, option, not: false })
					})
					return
				}
				break
			}
			default:
		}
		// the class a component is handed is its user's to say
		if (taken(it, scope)?.name !== "className") {
			note(sourceOf(it), it)
		}
	}
	const dressed = (each: Box, attribute: Attribute, scope: Scope): void => {
		const value = attribute.value
		const said =
			value?.type === "StringLiteral"
				? value
				: value?.type === "JSXExpressionContainer" && isExpression(value.expression)
					? value.expression
					: undefined
		if (said === undefined) {
			return
		}
		const plain: Array<string> = []
		const sometimes: Array<{ readonly classes: string; readonly when: Condition }> = []
		classesIn(said, scope, (classes, when) => {
			if (when === undefined) {
				plain.push(classes)
			} else {
				sometimes.push({ classes, when })
			}
		})
		const field = LEAF.test(each.tag)
		const rest: Array<string> = []
		for (const name of plain
			.join(" ")
			// what makes a button a plain box is written after its own classes, and is no look of it
			.replace(/\bgroup grid content-start\b/u, "group")
			.replace(/\[text-align:inherit\]/u, "")
			.replace(each.tag === "img" ? /\bmax-w-none$/u : /$^/u, "")
			.split(/\s+/u)) {
			const rules = scope.sheet.get(name)
			if (rules === undefined) {
				rest.push(name)
				continue
			}
			const layer = /^([A-Z]\w*)-\d+$/u.exec(name)?.[1]
			if (layer !== undefined && field) {
				// it says all of its look itself
				each.attrs.set("data-kind", "control")
			} else if (layer !== undefined) {
				each.attrs.set("data-name", layer)
			}
			for (const { css, ...when } of rules) {
				if (/^all:\s*unset/u.test(css)) {
					each.attrs.set("data-kind", "frame")
				} else if (!(inKey(when, "") === "" && field && layer !== undefined) && css !== DIM) {
					each.css.push(
						...css
							.split(/;(?![^(]*\))/u)
							.flatMap((one) => (one.trim() === "" ? [] : [inKey(when, one.trim())])),
					)
				}
			}
		}
		const css = classed(rest.join(" "), attribute)
		if (css !== "") {
			each.css.push(...kept(css.split(/;(?![^(]*\)) /u)))
		}
		for (const { classes, when } of sometimes) {
			optionStyles(each, when, classed(classes, attribute), scope)
		}
	}
	/** Declarations, but for the tokens among them: those are the design's. */
	const kept = (css: ReadonlyArray<string>): ReadonlyArray<string> =>
		css.filter((each) => {
			const token = /^--([\w-]+):\s*([\s\S]*)$/u.exec(each)
			if (token === null) {
				return true
			}
			const [, name = "", value = ""] = token
			if (!defined.has(name)) {
				defined.set(name, value)
			}
			return false
		})
	const styled = (each: Box, expression: Expression, scope: Scope): void => {
		const it = bare(expression)
		const held = it.type === "Identifier" ? scope.consts.get(it.name) : undefined
		const object = held === undefined ? it : bare(held)
		if (object.type !== "ObjectExpression") {
			if (taken(object, scope)?.name !== "style") {
				note(sourceOf(it), it)
			}
			return
		}
		const css: Array<string> = []
		for (const entry of object.properties) {
			if (entry.type === "SpreadElement") {
				const spread = bare(entry.argument)
				const when =
					spread.type === "ConditionalExpression" ? condition(spread.test, scope) : undefined
				if (spread.type === "ConditionalExpression" && when?._tag === "Is" && !when.not) {
					const look = box("div")
					styled(look, spread.consequent, scope)
					optionStyles(each, when, look.css.join("; "), scope)
				} else {
					styled(each, spread, scope)
				}
				continue
			}
			const key = entry.type === "ObjectProperty" ? keyIn(entry.key) : undefined
			const value =
				entry.type === "ObjectProperty" && isExpression(entry.value)
					? literal(entry.value, scope)?.value
					: undefined
			if (key === undefined || value === undefined || typeof value === "boolean") {
				note(sourceOf(entry), entry)
			} else if (value !== null) {
				const prop = propOf(key)
				css.push(
					`${prop}: ${typeof value === "number" && value !== 0 && !UNITLESS.test(prop) ? `${value}px` : value}`,
				)
			}
		}
		each.css.push(...kept(css))
	}

	/** A frame that stands for what only running the code would draw. */
	const standIn = (name: string, node: Expression): Box => {
		note(name, node)
		const frame = box("div", ["border: 1px dashed #9ca3af", "border-radius: 4px", "padding: 8px"])
		frame.attrs.set("data-kind", "frame")
		frame.attrs.set("data-name", name.replaceAll(/\s+/gu, " ").slice(0, 60))
		const words = box("div", ["font-size: 12px", "line-height: 16px", "color: #6b7280"])
		words.inside.push(name.replaceAll(/\s+/gu, " ").slice(0, 60))
		frame.inside.push(words)
		return frame
	}

	/** Words a prop, or the option chosen, says; undefined when an expression is not that. */
	const saidWords = (
		expression: Expression,
		scope: Scope,
	): { readonly words: string; readonly on: (id: string) => void } | undefined => {
		const it = bare(expression)
		const prop = taken(it, scope)
		const cases: Array<{
			readonly when: Extract<Condition, { _tag: "Is" }>
			readonly words: string
		}> = []
		let rest: Expression | undefined = prop === undefined ? it : prop.unsaid
		while (rest !== undefined) {
			const each: Expression = bare(rest)
			if (each.type !== "ConditionalExpression") {
				break
			}
			const when = condition(each.test, scope)
			const words = literal(each.consequent, scope)
			if (when?._tag !== "Is" || when.not || words === undefined) {
				return undefined
			}
			cases.push({ when, words: String(words.value ?? "") })
			rest = each.alternate
		}
		const last = literal(rest, scope)
		if ((prop === undefined && cases.length === 0) || (cases.length > 0 && last === undefined)) {
			return undefined
		}
		return {
			// what nobody has said yet is drawn as the prop's name
			words: String(last?.value ?? prop?.name ?? ""),
			on: (id) => {
				if (prop !== undefined) {
					usedAs(scope, prop.name).text ??= id
				}
				for (const { when, words } of cases) {
					changeOf(using(when.prop, scope), when.option, id).content = words
				}
			},
		}
	}

	const slotIn = (parent: Box, scope: Scope): Box | undefined => {
		if (scope.slot) {
			return undefined
		}
		scope.slot = true
		const slot = box("div", ["display: flex", "flex-direction: column", "min-height: 40px"])
		slot.attrs.set("data-kind", "frame")
		slot.attrs.set("data-name", "children")
		slot.attrs.set("data-slot", "children")
		parent.inside.push(slot)
		return slot
	}

	/** What an expression between tags draws, put in its parent. */
	const drawn = (parent: Box, expression: Expression, scope: Scope, among: boolean): void => {
		const it = bare(expression)
		const said = literal(it, scope)
		if (said !== undefined && taken(it, scope) === undefined) {
			if (typeof said.value === "string" || typeof said.value === "number") {
				parent.inside.push(String(said.value))
			}
			return
		}
		if (it.type === "JSXElement" || it.type === "JSXFragment") {
			parent.inside.push(...element(it, scope))
			return
		}
		if (taken(it, scope)?.name === "children") {
			slotIn(parent, scope)
			return
		}
		const words = saidWords(it, scope)
		if (words !== undefined) {
			if (among) {
				// part of a line of words: the design's props say whole texts
				note(`${sourceOf(it)} within other words`, it)
				parent.inside.push(words.words)
				return
			}
			const text = box("div")
			text.attrs.set("data-kind", "text")
			text.inside.push(words.words)
			words.on(idOf(text))
			parent.inside.push(text)
			return
		}
		const some = (side: Expression, when: Condition | undefined, test: Expression) => {
			const before = parent.inside.length
			drawn(parent, side, scope, among)
			for (const each of parent.inside.slice(before)) {
				if (typeof each !== "string" && when !== undefined) {
					visibleIf(each, when, test, scope)
				}
			}
		}
		switch (it.type) {
			case "LogicalExpression": {
				if (it.operator !== "&&") {
					drawn(parent, it.right, scope, among)
					note(sourceOf(it.left), it)
					return
				}
				const when = condition(it.left, scope)
				if (when === undefined) {
					note(sourceOf(it.left), it)
				}
				some(it.right, when, it.left)
				return
			}
			case "ConditionalExpression": {
				const when = condition(it.test, scope)
				const nothing = literal(it.alternate, scope)?.value === null
				some(it.consequent, when, it.test)
				if (when?._tag === "Is") {
					some(it.alternate, { ...when, not: !when.not }, it.test)
				} else if (!nothing || when === undefined) {
					note(`${sourceOf(it.test)} ? … : …`, it)
				}
				return
			}
			case "ArrayExpression":
				for (const each of it.elements) {
					if (each !== null && isExpression(each)) {
						drawn(parent, each, scope, among)
					}
				}
				return
			case "Identifier": {
				const held = scope.consts.get(it.name)
				const known = held === undefined ? undefined : bare(held)
				if (known?.type === "JSXElement" || known?.type === "JSXFragment") {
					scope.consts.delete(it.name)
					drawn(parent, known, scope, among)
					scope.consts.set(it.name, known)
					return
				}
				note(it.name, it)
				parent.inside.push(it.name)
				return
			}
			case "MemberExpression":
			case "OptionalMemberExpression":
			case "TemplateLiteral":
				// words it would be told: their place is kept by what they are called
				note(sourceOf(it), it)
				parent.inside.push(sourceOf(it).replaceAll(/^`|`$|[${}]/gu, ""))
				return
			case "CallExpression":
				parent.inside.push(standIn(sourceOf(it.callee), it))
				return
			default:
				parent.inside.push(standIn(sourceOf(it), it))
		}
	}

	const held = (parent: Box, children: ReadonlyArray<Child>, scope: Scope): void => {
		const real = children.filter(
			(child) =>
				!(child.type === "JSXText" && wordsIn(child.value) === "") &&
				!(
					child.type === "JSXExpressionContainer" && child.expression.type === "JSXEmptyExpression"
				),
		)
		const among = real.some((child) => child.type === "JSXText" && child.value.trim() !== "")
		for (const child of real) {
			if (child.type === "JSXText") {
				parent.inside.push(wordsIn(child.value))
			} else if (child.type === "JSXElement" || child.type === "JSXFragment") {
				parent.inside.push(...element(child, scope))
			} else if (child.type === "JSXExpressionContainer" && isExpression(child.expression)) {
				drawn(parent, child.expression, scope, among)
			} else {
				note(sourceOf(child), child)
			}
		}
		// an element about nothing but a text a prop says, or a slot, is that text, or that slot
		const [only] = parent.inside
		if (
			parent.inside.length === 1 &&
			typeof only === "object" &&
			parent.tag !== "button" &&
			!parent.attrs.has("data-kind") &&
			(only.attrs.get("data-kind") === "text" || only.attrs.has("data-slot")) &&
			real[0]?.type === "JSXExpressionContainer" &&
			![...scope.uses.values()].some(({ shows }) =>
				shows.includes(only.attrs.get("data-layer") ?? "-"),
			)
		) {
			const slot = only.attrs.has("data-slot")
			const [inner, outer] = [only, parent].map((each) => each.attrs.get("data-layer"))
			if (inner !== undefined && outer !== undefined) {
				renamed(scope, inner, outer)
				only.attrs.set("data-layer", outer)
			}
			for (const [name, value] of only.attrs) {
				if (!(slot && name === "data-kind")) {
					parent.attrs.set(name, value)
				}
			}
			parent.inside.splice(0, 1, ...only.inside)
		}
	}

	/** An svg as its markup, its own look apart: that is the layer's. */
	const markup = (node: Element, scope: Scope, look?: Box): string => {
		const tag = nameOf(node)
		const attrs = node.openingElement.attributes.flatMap((attribute) => {
			if (attribute.type !== "JSXAttribute" || attribute.name.type !== "JSXIdentifier") {
				return []
			}
			const { name } = attribute.name
			if (name === "className" || name === "style") {
				const own = look ?? box(tag)
				looked(own, attribute, scope)
				return look === undefined && own.css.length > 0
					? [` style="${escaped(own.css.join("; "))}"`]
					: []
			}
			const said = valueOf(attribute, scope)
			return said === undefined || typeof said.value === "boolean" || said.value === null
				? []
				: [
						` ${CAPITALS.test(name) ? name : propOf(name).replace(/^xlink-/u, "xlink:")}="${escaped(String(said.value))}"`,
					]
		})
		const inside = node.children.map((child) =>
			child.type === "JSXElement"
				? markup(child, scope)
				: child.type === "JSXText"
					? escaped(wordsIn(child.value))
					: "",
		)
		const own =
			look === undefined || look.css.length === 0 ? "" : ` style="${escaped(look.css.join("; "))}"`
		return `<${tag}${attrs.join("")}${own}>${inside.join("")}</${tag}>`
	}
	const valueOf = (attribute: Attribute, scope: Scope): { readonly value: Literal } | undefined => {
		const { value } = attribute
		return value === null || value === undefined
			? { value: true }
			: value.type === "StringLiteral"
				? { value: value.value }
				: value.type === "JSXExpressionContainer" && isExpression(value.expression)
					? literal(value.expression, scope)
					: undefined
	}
	const looked = (each: Box, attribute: Attribute, scope: Scope): void => {
		if (attribute.name.name === "className") {
			dressed(each, attribute, scope)
		} else if (
			attribute.value?.type === "JSXExpressionContainer" &&
			isExpression(attribute.value.expression)
		) {
			styled(each, attribute.value.expression, scope)
		}
	}

	/** An element that is a component: one of this file's as an instance of it, any other a frame. */
	const instance = (node: Element, name: string, scope: Scope): Box => {
		const attributes = node.openingElement.attributes.flatMap((each) =>
			each.type === "JSXAttribute" ? [each] : [],
		)
		// a component in its own slot would draw itself (Canvas.ts): one inside another is a frame
		const whole = build(name)
		const built =
			whole === undefined || within.has(name) || [...whole.holds].some((each) => within.has(each))
				? undefined
				: whole
		if (built === undefined) {
			const children = box("div")
			for (const attribute of attributes) {
				if (attribute.name.name === "className" || attribute.name.name === "style") {
					looked(children, attribute, scope)
				}
			}
			const frame = standIn(name, node)
			held(children, node.children, scope)
			const sized = children.css.some((each) => /^(?:width|height):/u.test(each))
			frame.css.push(...children.css)
			if (children.inside.length > 0 || sized) {
				frame.inside.splice(0, 1, ...children.inside)
			}
			return frame
		}
		needed.add(name)
		for (const each of [name, ...built.holds]) {
			scope.holds.add(each)
		}
		const each = box("div")
		const given: Record<string, string> = {}
		for (const attribute of attributes) {
			const prop = String(attribute.name.name)
			const said = valueOf(attribute, scope)
			const defs = built.defs.filter(({ id }) => id === prop || id === `show ${prop}`)
			if (prop === "key" || prop === "ref" || /^on[A-Z]/u.test(prop)) {
				continue
			}
			if (defs.length === 0 || said === undefined) {
				note(`${prop} of ${name}`, attribute)
			}
			for (const def of defs) {
				given[def.id] =
					def._tag === "Toggle"
						? said === undefined || Boolean(said.value)
							? "1"
							: ""
						: String(said?.value ?? "")
			}
		}
		for (const def of built.defs) {
			if (built.unsaid.has(def.id) && !(def.id in given)) {
				given[def.id] = ""
			}
		}
		each.attrs.set("data-kind", "frame")
		each.attrs.set("data-name", name)
		each.attrs.set("data-instance-of", name)
		if (Object.keys(given).length > 0) {
			each.attrs.set("data-props", JSON.stringify(given))
		}
		if (built.slot) {
			const slot = box("div")
			slot.attrs.set("data-slot", "children")
			within.add(name)
			held(slot, node.children, scope)
			within.delete(name)
			if (slot.inside.length > 0) {
				each.inside.push(slot)
			}
		} else if (
			node.children.some((child) => child.type !== "JSXText" || child.value.trim() !== "")
		) {
			note(`what is in ${name}`, node)
		}
		return each
	}

	/** What an element draws: a fragment, what is in it; a style element, nothing. */
	const element = (
		node: Extract<Expression, { type: "JSXElement" | "JSXFragment" }>,
		scope: Scope,
	): ReadonlyArray<Box | string> => {
		if (node.type === "JSXFragment") {
			const around = box("div")
			around.attrs.set("data-kind", "frame")
			held(around, node.children, scope)
			return around.inside
		}
		const tag = nameOf(node)
		if (tag === "Fragment" || tag === "React.Fragment") {
			const around = box("div")
			around.attrs.set("data-kind", "frame")
			held(around, node.children, scope)
			return around.inside
		}
		if (tag === "style" || tag === "script") {
			return []
		}
		if (!/^[a-z][\w-]*$/u.test(tag)) {
			return [instance(node, tag, scope)]
		}
		if (tag === "svg") {
			const look = box("svg")
			const raw = markup(node, scope, look)
			return [{ ...look, raw }]
		}
		const each = box(tag)
		let raw: string | undefined
		for (const attribute of node.openingElement.attributes) {
			// what is spread on it, or named in a space of its own, is no look
			if (attribute.type !== "JSXAttribute" || attribute.name.type !== "JSXIdentifier") {
				continue
			}
			const { name } = attribute.name
			const expression =
				attribute.value?.type === "JSXExpressionContainer" &&
				isExpression(attribute.value.expression)
					? attribute.value.expression
					: undefined
			const said = valueOf(attribute, scope)
			switch (name) {
				case "className":
				case "style":
					looked(each, attribute, scope)
					break
				case "hidden":
					if (expression === undefined) {
						each.attrs.set("hidden", "")
						break
					}
					for (const one of eitherOf(expression)) {
						const when = condition(one, scope)
						const always = when === undefined ? literal(one, scope)?.value : undefined
						if (when !== undefined) {
							visibleIf(each, { ...when, not: !when.not }, one, scope)
						} else if (always === undefined) {
							note(sourceOf(one), one)
						} else if (always === true) {
							each.attrs.set("hidden", "")
						}
					}
					break
				case "disabled": {
					let rest = expression
					while (rest !== undefined) {
						const one: Expression = bare(rest)
						if (one.type !== "ConditionalExpression") {
							break
						}
						const when = condition(one.test, scope)
						if (when?._tag !== "Is" || when.not) {
							break
						}
						optionStyles(
							each,
							when,
							`press: ${literal(one.consequent, scope)?.value === true ? "disabled" : "button"}`,
							scope,
						)
						rest = one.alternate
					}
					if (
						literal(rest, scope)?.value === true ||
						(rest === undefined && said?.value === true)
					) {
						each.attrs.set("disabled", "")
					}
					break
				}
				case "dangerouslySetInnerHTML": {
					const object = expression === undefined ? undefined : bare(expression)
					const [entry] = object?.type === "ObjectExpression" ? object.properties : []
					const html =
						entry?.type === "ObjectProperty" && isExpression(entry.value)
							? literal(entry.value, scope)?.value
							: undefined
					if (typeof html === "string") {
						raw = html
					} else {
						note(sourceOf(attribute), attribute)
					}
					break
				}
				case "src": {
					const prop = expression === undefined ? undefined : taken(expression, scope)
					if (prop !== undefined) {
						usedAs(scope, prop.name).picture ??= idOf(each)
					}
					if (typeof said?.value === "string") {
						each.attrs.set(
							"src",
							origin !== "" && said.value.startsWith(`${origin}/api/files/`)
								? said.value.slice(origin.length)
								: said.value,
						)
					} else if (prop === undefined) {
						note(`the picture ${expression === undefined ? "" : sourceOf(expression)}`, attribute)
					}
					break
				}
				case "defaultValue":
				case "value":
					if (typeof said?.value === "string" || typeof said?.value === "number") {
						if (tag === "textarea") {
							each.inside.push(String(said.value))
						} else {
							each.attrs.set("value", String(said.value))
						}
					}
					break
				case "defaultChecked":
				case "checked":
					if (said?.value === true) {
						each.attrs.set("checked", "")
					}
					break
				default:
					if (
						/^(?:alt|type|placeholder|name|role|min|max|width|height|aria-label)$/u.test(name) &&
						(typeof said?.value === "string" || typeof said?.value === "number")
					) {
						each.attrs.set(name, String(said.value))
					}
			}
		}
		if (raw !== undefined) {
			each.attrs.set("data-kind", "vector")
			return [{ ...each, raw }]
		}
		if (!VOID.test(tag) && tag !== "textarea") {
			held(each, node.children, scope)
		}
		const picked = each.attrs.get("value")
		if (tag === "select" && picked !== undefined) {
			for (const option of each.inside) {
				if (typeof option !== "string" && option.inside.join("") === picked) {
					option.attrs.set("selected", "")
				}
			}
		}
		return [each]
	}

	// ---- components

	const scopeOf = (make?: FunctionLike): Scope => {
		const scope: Scope = {
			consts: new Map(consts),
			param: undefined,
			names: new Map(),
			uses: new Map(),
			sheet: new Map(),
			slot: false,
			holds: new Set(),
		}
		const [first] = make?.params ?? []
		const param = first?.type === "AssignmentPattern" ? first.left : first
		if (param?.type === "Identifier") {
			scope.param = param.name
		} else if (param?.type === "ObjectPattern") {
			takeOut(param, scope)
		}
		const type =
			(param?.type === "Identifier" || param?.type === "ObjectPattern") &&
			param.typeAnnotation?.type === "TSTypeAnnotation"
				? param.typeAnnotation.typeAnnotation
				: undefined
		const said =
			type?.type === "TSTypeLiteral"
				? type.members
				: type?.type === "TSTypeReference" && type.typeName.type === "Identifier"
					? members.get(type.typeName.name)
					: undefined
		for (const each of said ?? []) {
			const name = each.type === "TSPropertySignature" ? keyIn(each.key) : undefined
			if (name === undefined || each.type !== "TSPropertySignature") {
				continue
			}
			const use = usedAs(scope, name)
			const options = optionsOf(each.typeAnnotation?.typeAnnotation, types)
			for (const option of options) {
				use.options.add(option)
				use.chooses = true
			}
		}
		const body = make?.body.type === "BlockStatement" ? make.body.body : []
		for (const statement of body) {
			if (statement.type !== "VariableDeclaration") {
				continue
			}
			for (const { id, init } of statement.declarations) {
				if (id.type === "Identifier" && init !== null && init !== undefined) {
					scope.consts.set(id.name, init)
				} else if (
					id.type === "ObjectPattern" &&
					init?.type === "Identifier" &&
					init.name === scope.param
				) {
					takeOut(id, scope)
				}
			}
		}
		return scope
	}
	const read = (expression: Expression, scope: Scope): ReadonlyArray<Box> => {
		for (const css of sheetsIn(bare(expression))) {
			const said = literal(css, scope)?.value
			if (typeof said !== "string") {
				note("a style element", css)
				continue
			}
			const { moves, left: rules } = readSheet(said, scope.sheet)
			themed.push(moves)
			for (const each of rules) {
				note(each, css)
			}
		}
		const around = box("div")
		around.attrs.set("data-kind", "frame")
		drawn(around, expression, scope, false)
		const all = around.inside.filter((each) => !isBlank(each))
		return all.map((each) => {
			if (typeof each !== "string") {
				return each
			}
			const words = box("div")
			words.inside.push(each)
			return words
		})
	}

	const made = new Map<string, Built | undefined>()
	const needed = new Set<string>()
	/** the components whose slots are being filled */
	const within = new Set<string>()
	/** A component of this file, read once; undefined for any other, and for one inside itself. */
	const build = (name: string): Built | undefined => {
		const component = components.get(name)
		if (component === undefined || made.has(name)) {
			return made.get(name)
		}
		made.set(name, undefined)
		const shows = returned(component.make)
		if (shows === undefined) {
			return undefined
		}
		const scope = scopeOf(component.make)
		const boxes = read(shows, scope)
		const [only] = boxes
		if (only === undefined) {
			return undefined
		}
		const uses = [...scope.uses.values()]
		const at = only.attrs.get("data-layer") ?? "-"
		const plain =
			boxes.length === 1 &&
			!isWords(only) &&
			!LEAF.test(only.tag) &&
			only.raw === undefined &&
			!only.attrs.has("data-instance-of") &&
			!only.attrs.has("data-slot") &&
			// what a prop says, shows or hides is a layer in the component
			!uses.some(
				({ text: words, picture, shows: there, only: some }) =>
					words === at || picture === at || there.includes(at) || some.some(({ id }) => id === at),
			)
		if (plain) {
			// what an option changes of the component itself has no path
			renamed(scope, at, "")
			only.attrs.delete("data-layer")
		}
		const wrapped = box("div")
		wrapped.attrs.set("data-kind", "frame")
		wrapped.inside.push(...boxes)
		const built = {
			root: plain ? only : wrapped,
			defs: defsOf(uses),
			unsaid: new Set(
				uses.flatMap(({ name: prop, unsaid, text, picture }) =>
					unsaid === undefined
						? [text === undefined && picture === undefined ? prop : `show ${prop}`]
						: [],
				),
			),
			slot: scope.slot,
			holds: scope.holds,
		}
		made.set(name, built)
		return built
	}

	const tops: Array<Box> = []
	for (const { name } of components.values()) {
		build(name)
	}
	for (const [name, built] of made) {
		if (built === undefined) {
			continue
		}
		const { root, defs, slot } = built
		const [only] = root.inside
		const alone =
			!needed.has(name) &&
			defs.length === 0 &&
			!slot &&
			root.inside.length === 1 &&
			typeof only === "object" &&
			root.css.length === 0 &&
			root.attrs.size === 1 &&
			root.attrs.get("data-kind") === "frame" &&
			root.tag === "div"
		if (alone) {
			// a text, a picture or a drawing: no frame, so no component
			tops.push(only)
			continue
		}
		root.attrs.set("data-component", name)
		root.attrs.set("data-name", name)
		if (defs.length > 0) {
			root.attrs.set("data-prop-defs", JSON.stringify(defs))
		}
		tops.push(root)
	}
	for (const root of roots) {
		tops.push(...read(root, scopeOf()))
	}
	for (const root of tops) {
		if (
			!needed.has(root.attrs.get("data-component") ?? "") &&
			widens(root) &&
			!root.css.some((said) => FIXED.test(said))
		) {
			// as wide as its window: on the canvas, one it is seen wide in
			root.css.push(`width: ${WINDOW}px`)
		}
		if (!root.attrs.has("data-instance-of") && unsized(root)) {
			// a page's own size, where the canvas's is another
			root.css.unshift("font-size: 16px")
		}
	}
	const theming = [
		...themed,
		...(defined.size === 0
			? []
			: [`@theme { ${[...defined].map(([name, value]) => `--${name}: ${value};`).join(" ")} }`]),
	].filter((each) => each !== "")
	const all = [...left.values()]
	return {
		whole: tops.every(({ attrs }) => attrs.has("data-component") || attrs.has("data-instance-of")),
		html: [
			...(theming.length === 0 ? [] : [`<style>${theming.join("\n")}</style>`]),
			...tops.map((each) => written(each, tailwind)),
		].join("\n"),
		left:
			all.length <= NAMED_LEFT + 1
				? all
				: [...all.slice(0, NAMED_LEFT), `${all.length - NAMED_LEFT} more`],
	}
}

const isExpression = (node: { readonly type: string }): node is Expression =>
	!NOT_VALUES.test(node.type)
/** Whether it, or something in it, changes from a width up. */
const widens = (each: Box | string): boolean =>
	typeof each !== "string" &&
	(each.css.some((said) => readKey(said).width !== undefined) || each.inside.some(widens))
/** A width that is one whatever holds it. */
const FIXED = /^\s*width:\s*[\d.]+(?:px|rem)/u
const WINDOW = 1280
const NOT_VALUES =
	/^(?:SpreadElement|ArgumentPlaceholder|JSXEmptyExpression|JSXNamespacedName|PrivateName|RestElement|\w+Pattern|TS\w+(?:Type|Keyword|Reference))$/u

const keyIn = (it: {
	readonly type: string
	readonly name?: unknown
	readonly value?: unknown
}): string | undefined => {
	return it.type === "Identifier" && typeof it.name === "string"
		? it.name
		: it.type === "StringLiteral" && typeof it.value === "string"
			? it.value
			: undefined
}

/** An element's name as it is written: `div`, `Card`, `Card.Title`. */
const nameOf = (node: Element): string => {
	const read = (name: Element["openingElement"]["name"]): string =>
		name.type === "JSXIdentifier"
			? name.name
			: name.type === "JSXNamespacedName"
				? `${name.namespace.name}:${name.name.name}`
				: `${read(name.object)}.${name.property.name}`
	return read(node.openingElement.name)
}

/** The conditions any one of which holds. */
const eitherOf = (expression: Expression): ReadonlyArray<Expression> => {
	const it = bare(expression)
	return it.type === "LogicalExpression" && it.operator === "||"
		? [...eitherOf(it.left), ...eitherOf(it.right)]
		: [it]
}

/** The props a pattern takes out, with the defaults it gives them. */
const takeOut = (pattern: Pattern, scope: Scope): void => {
	for (const each of pattern.properties) {
		const name = each.type === "ObjectProperty" ? keyIn(each.key) : undefined
		if (name === undefined || each.type !== "ObjectProperty") {
			continue
		}
		const { value } = each
		if (value.type === "Identifier") {
			scope.names.set(value.name, { name })
		} else if (value.type === "AssignmentPattern" && value.left.type === "Identifier") {
			scope.names.set(value.left.name, { name, unsaid: value.right })
		}
	}
}

/** What a component's function draws: what it returns last. */
const returned = (make: FunctionLike): Expression | undefined => {
	if (make.body.type !== "BlockStatement") {
		return make.body
	}
	const last = make.body.body.findLast((each) => each.type === "ReturnStatement")
	return last?.type === "ReturnStatement" ? (last.argument ?? undefined) : undefined
}

/** What the style elements in some JSX hold. */
const sheetsIn = (node: Expression | Child): ReadonlyArray<Expression> => {
	if (node.type !== "JSXElement" && node.type !== "JSXFragment") {
		return []
	}
	return node.type === "JSXElement" && nameOf(node) === "style"
		? node.children.flatMap((child) =>
				child.type === "JSXExpressionContainer" && isExpression(child.expression)
					? [child.expression]
					: [],
			)
		: node.children.flatMap(sheetsIn)
}

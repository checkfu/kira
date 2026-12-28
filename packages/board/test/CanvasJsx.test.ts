import { assert, describe, it } from "vitest"
import { apply } from "../src/Canvas.ts"
import type { Canvas, Layer, Op, PropDef } from "../src/Canvas.ts"
import { fromHtml, readStyles } from "../src/CanvasHtml.ts"
import { readJsx } from "../src/CanvasJsx.ts"
import { layerReact } from "../src/CanvasReact.ts"
import { classesOf, layerTailwind } from "../src/CanvasTailwind.ts"
import { controlText } from "../src/Control.ts"
import { FIRST_PAGE } from "../src/Designs.ts"
import { drawnOps } from "../src/DrawOps.ts"
import { drawnOf } from "../src/Instances.ts"
import { readClasses } from "../src/TailwindRead.ts"

const EMPTY: Canvas = {
	pages: new Map([[FIRST_PAGE, { id: FIRST_PAGE, name: "Page", place: "i", deleted: false }]]),
	layers: new Map(),
	tokens: new Map(),
	fonts: new Map(),
	textStyles: new Map(),
	motions: new Map(),
	seen: new Set(),
}

const styles = (text: string) => readStyles(text, () => true).styles

const run = (canvas: Canvas, ops: ReadonlyArray<Op>): Canvas =>
	ops.reduce((before, op) => {
		const { canvas: after, outcome } = apply(before, op)
		assert.strictEqual(outcome, "applied", JSON.stringify(op))
		return after
	}, canvas)

/** What source draws on an empty page, as a paste of it does, and what it left. */
const pasted = (source: string, origin = "", on = EMPTY) => {
	const code = readJsx(source, { tokens: [], origin })
	if (!("html" in code)) {
		assert.fail(`stopped at line ${code.line}`)
	}
	const read = fromHtml(code.html, () => true)
	if (typeof read === "string") {
		assert.fail(read)
	}
	const { ops, tops } = drawnOps(
		on,
		read.layers,
		() => (on === EMPTY ? { page: FIRST_PAGE } : { parent: "board" }),
		"p-",
		{
			theme: read.tokens,
			moved: read.motions,
		},
	)
	const canvas = run(on, ops)
	return {
		canvas,
		tops: tops.flatMap((id) => canvas.layers.get(id) ?? []),
		left: [...code.left, ...read.left],
	}
}

let made = 0
const add = (
	layer: string,
	home: { readonly page: string } | { readonly parent: string },
	kind: Layer["kind"],
	name: string,
	css: string,
	content = "",
): Op => {
	made += 1
	return {
		_tag: "AddLayer",
		id: `o${made}`,
		layer,
		kind:
			kind === "text"
				? "text"
				: kind === "image"
					? "image"
					: kind === "vector"
						? "vector"
						: kind === "control"
							? "control"
							: "frame",
		home,
		place: `a${String.fromCodePoint(97 + made)}`,
		name,
		content,
		styles: Object.fromEntries(styles(css)),
	}
}
const set = (layer: string, slot: "props" | "component" | "hidden", value: string): Op => {
	made += 1
	return { _tag: "SetLayer", id: `o${made}`, layer, slot, value }
}

const BOARD = run(EMPTY, [add("board", { page: FIRST_PAGE }, "frame", "Board", "")])

const PROPS: ReadonlyArray<PropDef> = [
	{ _tag: "Text", id: "a", name: "title", layer: "title" },
	{ _tag: "Toggle", id: "b", name: "sale", layers: ["badge"], shown: false },
	{
		_tag: "Choice",
		id: "c",
		name: "size",
		options: [
			{ id: "small", name: "Small", parts: {} },
			{
				id: "large",
				name: "Large",
				parts: {
					"": { styles: { "padding-top": "32px" } },
					title: { styles: { "font-size": "30px" } },
					note: { content: "More room" },
					photo: { hidden: true },
				},
			},
		],
		default: "small",
	},
	{ _tag: "Picture", id: "d", name: "photo", layer: "photo" },
]

const CARD = run(EMPTY, [
	{ _tag: "SetToken", id: "t1", token: "color-brand", value: "#112233" },
	{ _tag: "SetToken", id: "t2", token: "edge", value: "#445566" },
	add(
		"card",
		{ page: FIRST_PAGE },
		"frame",
		"Pricing card",
		"display: flex; flex-direction: column; row-gap: 8px; column-gap: 8px; padding: 16px 24px; width: 390px; border: 1px solid var(--edge); border-radius: 12px 12px 0 0; background-color: var(--color-brand); box-shadow: 0 1px 2px rgb(0 0 0 / 0.1), 0 4px 8px -2px rgb(0 0 0 / 0.2); -webkit-line-clamp: 2",
	),
	add(
		"title",
		{ parent: "card" },
		"text",
		"Title",
		"font-size: 20px; line-height: 1.25; font-weight: 600; color: #ffffff; letter-spacing: -0.025em",
		"Hello <there> & {you}",
	),
	add("badge", { parent: "card" }, "frame", "Badge", "width: 40px; height: 50%; opacity: 0.5"),
	add(
		"note",
		{ parent: "card" },
		"text",
		"",
		"white-space: pre-wrap; margin-top: -8px",
		"One\ntwo",
	),
	add(
		"photo",
		{ parent: "card" },
		"image",
		"A photo",
		"width: 40px; height: 40px; border-radius: 9999px; object-fit: cover",
		"/api/files/file_a1",
	),
	add(
		"mark",
		{ parent: "card" },
		"vector",
		"Mark",
		"width: 24px; height: 24px; rotate: 45deg",
		'<svg viewBox="0 0 24 24"><path d="M4 12h16" stroke="currentColor"/></svg>',
	),
	add(
		"buy",
		{ parent: "card" },
		"frame",
		"Buy button",
		"press: button; padding: 8px 12px; background-color: #ffffff; hover:background-color: #eeeeee; pressed:opacity: 0.8; transition: background-color 150ms ease-out",
	),
	add(
		"buy-words",
		{ parent: "buy" },
		"text",
		"",
		"color: #111111; hover:color: var(--color-brand)",
		"Buy",
	),
	add(
		"field",
		{ parent: "card" },
		"control",
		"Email",
		"width: 200px; border: 1px solid #cccccc; focus:border-color: #0000ff; placeholder:color: #999999",
		controlText({
			_tag: "Field",
			type: "email",
			placeholder: "you@site",
			value: "",
			disabled: false,
		}),
	),
	set("card", "component", "1"),
	set("card", "props", JSON.stringify(PROPS)),
])

const root = (canvas: Canvas, id: string): Layer => {
	const layer = canvas.layers.get(id)
	return layer ?? assert.fail(id)
}
const AT = "https://kira.example"

describe("code read back as layers", () => {
	it("keeps hidden inline text hidden through React and Tailwind round trips", () => {
		const label = pasted(
			"function Label() { return <div style={{width: 200}}><p>Active <span hidden={true}>Draft</span><br/>Now</p></div> }",
		)
		const component = label.tops[0] ?? assert.fail()
		for (const result of [
			label,
			pasted(layerReact(label.canvas, component)),
			pasted(layerTailwind(label.canvas, component)),
		]) {
			assert.deepStrictEqual(result.left, [])
			const texts = [...result.canvas.layers.values()].filter((each) => each.kind === "text")
			assert.deepStrictEqual(
				texts.filter((each) => !each.hidden).map((each) => each.content),
				["Active\nNow"],
			)
			assert.deepStrictEqual(
				texts.filter((each) => each.hidden).map((each) => each.content),
				["Draft"],
			)
		}
	})

	it("is the same code again, as React and in Tailwind's classes", () => {
		for (const write of [layerReact, layerTailwind]) {
			const code = write(CARD, root(CARD, "card"), AT)
			const { canvas, tops, left } = pasted(code, AT)
			assert.deepStrictEqual(left, [])
			assert.strictEqual(tops.length, 1)
			const [card] = tops
			assert.strictEqual(write(canvas, card ?? assert.fail(), AT), code)
		}
	})

	it("reads each class the writer writes as the style it was", () => {
		for (const css of [
			"padding: 8px 16px; margin: -8px auto 0 1px; inset: 0",
			"width: 50%; height: calc(100% - 2px); min-width: fit-content; max-width: none",
			"border: 2px dashed red",
			"border-bottom: 1px solid #d4d4d8; border-top: 3px solid var(--edge)",
			"flex: 1; align-self: flex-end; justify-content: space-between; order: -1; z-index: 10",
			"grid-template-columns: repeat(3, minmax(0, 1fr)); grid-template-rows: 1fr auto; grid-column-start: 2",
			"background-image: linear-gradient(90deg, #ff0000 0%, #0000ff 100%); background-size: cover",
			"background-image: url(/api/files/a_b); background-color: transparent",
			'font-family: "Some Font", sans-serif; font-weight: 650; font-size: 13px',
			"font-size: 18px; line-height: 28px; letter-spacing: 0.02em; color: var(--ink)",
			"border-radius: 8px 8px 0 0; opacity: 0.55; aspect-ratio: 16 / 9; rotate: -12deg",
			"transform: skewX(4deg); filter: blur(4px); mix-blend-mode: multiply",
			"transition: opacity 200ms linear 50ms; overflow: hidden auto",
		]) {
			const { classes, styles: rest } = classesOf(styles(css))
			const read = readClasses(classes.join(" "), new Set())
			assert.deepStrictEqual(read.left, [], css)
			const back = styles(read.css.join("; "))
			const normal = (all: ReadonlyMap<string, string>) =>
				[...all]
					.map(([prop, value]) =>
						value === "0"
							? `${prop}: 0px`
							: `${prop}: ${value}`
									.replaceAll('"', "'")
									.replaceAll(/,\s+/gu, ",")
									.replaceAll(/\s*\/\s*/gu, "/"),
					)
					.toSorted((one, other) => one.localeCompare(other))
			assert.deepStrictEqual(
				normal(new Map([...back, ...rest])),
				normal(styles(css)),
				classes.join(" "),
			)
		}
	})

	it("reads a card written by hand as a component with a text and a part that may be hidden", () => {
		const { canvas, tops, left } = pasted(`
import { useState } from "react"
import { Star } from "./icons"

interface Props {
	title: string
	badge?: string
	size?: "sm" | "lg"
	children?: React.ReactNode
}

const Badge = ({ label = "New" }: { label?: string }) => (
	<span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">{label}</span>
)

export function Card({ title, badge, size = "sm", children }: Props) {
	const [open, setOpen] = useState(false)
	return (
		<section className={cn("flex flex-col gap-4 rounded-xl border bg-white p-6 shadow-sm", size === "lg" && "p-10")}>
			<header className="flex items-center justify-between" onClick={() => setOpen(!open)}>
				<h3 className="text-lg font-semibold text-zinc-900">{title}</h3>
				{badge && <Badge label="Sale" />}
			</header>
			<p className="text-sm text-zinc-500">
				Everything in it,
				<b>twice</b>.
			</p>
			<Star className="size-4" />
			{items.map((item) => <li key={item.id}>{item.name}</li>)}
			<div className="mt-2">{children}</div>
		</section>
	)
}
`)
		assert.deepStrictEqual(
			tops.map(({ name, component }) => [name, component]),
			[
				["Badge", true],
				["Card", true],
			],
		)
		const card = tops[1] ?? assert.fail()
		assert.strictEqual(card.styles.get("padding-top"), "24px")
		assert.strictEqual(card.styles.get("border-top-style"), "solid")
		assert.strictEqual(card.styles.get("background-color"), "#ffffff")
		const named = (name: string) =>
			[...canvas.layers.values()].find((each) => each.name === name) ?? assert.fail(name)
		const said = card.props.map((def) => [def._tag, def.name])
		assert.deepStrictEqual(said, [
			["Text", "title"],
			["Toggle", "badge"],
			["Choice", "size"],
		])
		const [title, , size] = card.props
		const words =
			title?._tag === "Text" ? canvas.layers.get(title.layer.split("~").at(-1) ?? "") : undefined
		assert.strictEqual(words?.content, "title")
		assert.strictEqual(words?.styles.get("color"), "#18181b")
		assert.deepStrictEqual(
			size?._tag === "Choice"
				? [
						size.default,
						size.options.map(({ id, parts }) => [id, parts[""]?.styles?.["padding-top"]]),
					]
				: [],
			[
				"sm",
				[
					["sm", undefined],
					["lg", "40px"],
				],
			],
		)
		// the badge is the other component, saying what this one gives it
		const badge = [...canvas.layers.values()].find(({ master }) => master === tops[0]?.id)
		assert.deepStrictEqual([...(badge?.given ?? [])], [["label", "Sale"]])
		assert.isTrue(named("Star").kind === "frame" && named("items.map").kind === "frame")
		assert.isTrue([...canvas.layers.values()].some(({ opening }) => opening))
		assert.deepStrictEqual(left, ["Star (line 28)", "items.map (line 29)"])
	})

	it("puts what an instance is given into the component's slot, instances too", () => {
		const { canvas, tops, left } = pasted(`
const Mark = ({ word = "New" }) => <b style={{ color: "red" }}>{word}</b>
const Box = ({ children, on = true }) => <div style={{ padding: 8 }}><i hidden={!on}>!</i><div>{children}</div></div>
export default () => <Box on={false}><Mark word="In" /><Box><p>Deeper</p></Box></Box>
`)
		const page = tops[2] ?? assert.fail()
		const drawn = [...drawnOf(canvas, page.id).layers.values()]
		const words = drawn.flatMap(({ kind, content, id }) =>
			kind === "text" && !canvas.layers.has(id) ? [content] : [],
		)
		assert.deepStrictEqual(words, ["!", "In", "Deeper"])
		assert.strictEqual(tops[1]?.styles.get("padding-left"), "8px")
		assert.deepStrictEqual(left, ["Box (line 4)"])
	})

	it("reads elements with no function around them, and says where source stops being source", () => {
		const { tops } = pasted(`<h1 style={{ fontSize: 40 }}>One</h1>\n<p>Two</p>`, "", BOARD)
		assert.deepStrictEqual(
			tops.map(({ kind, content }) => [kind, content]),
			[
				["text", "One"],
				["text", "Two"],
			],
		)
		assert.deepStrictEqual(
			readJsx("const A = () => (\n\t<div>\n\t\t<p>\n\t</div>\n)", { tokens: [], origin: "" }),
			{
				line: 4,
			},
		)
	})

	it("never throws on what it can't read", () => {
		for (const source of [
			"export const A = () => <A />",
			"const Box = ({ children }) => <div>{children}</div>; const P = () => <Box>x</Box>; export const A = () => <Box><P /></Box>",
			"const B = () => <i><C /></i>; const C = ({ children }) => <div>{children}<B /></div>; export const A = () => <C><B /><C /></C>",
			"export const A = () => <div>{A()}{...b}{b?.c}{`x ${y()}`}{a ? <b/> : <i/>}{x || <u>1</u>}{async () => 1}</div>",
			"const a = b; const b = a; export function A() { return <p style={a} className={a}>{a}</p> }",
			"export function A(props) { if (x) { return null } return <a.b {...props} c:d='1'><c:d /></a.b> }",
			"class A extends B { render() { return <div /> } }",
			"export const A = () => <svg className={x} {...p}><path strokeWidth={2} d={d} />{y}</svg>",
			"export const A = ({ t }) => <div style={{ ...t, width: w, [k]: 1 }} dangerouslySetInnerHTML={t} hidden={t || q} />",
		]) {
			const read = readJsx(source, { tokens: [], origin: "" })
			assert.isTrue("html" in read, source)
			assert.notStrictEqual(typeof ("html" in read ? fromHtml(read.html) : ""), "string", source)
		}
	})
})

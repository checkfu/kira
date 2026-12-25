import { Option, Schema } from "effect"
import { fromMarkdown } from "./Blocks.ts"
import type { Block, Inline } from "./Blocks.ts"
import {
	answerWords,
	inDollars,
	inOrder,
	leftOutWords,
	measureWords,
	valueWords,
} from "./ChartWords.ts"
import { PRIORITY_WORDS, STATUS_WORDS } from "./FieldWords.ts"
import { CHART_BLOCK, chartAsked } from "./Questions.ts"
import type { Answer, Question } from "./Questions.ts"
import { withoutKeys } from "./Scrubbed.ts"

/**
 * A doc as someone outside the workspace is given it: a copy kept when a member shares it, or brings
 * it up to date, and drawn from that copy alone. So a guest never asks the workspace a question, and
 * a change to the doc is not published until a member says so.
 *
 * The copy is built field by field: what a block gains later is not in it until someone adds it here.
 * Left out: addresses in the workspace (a link to an issue is its words), who is named (a mention is
 * "@someone", a person in a chart "Person 1"), files that are no picture, comments, edits.
 */

const Words = Schema.Struct({
	text: Schema.String,
	marks: Schema.Array(Schema.Literals(["bold", "italic", "underline", "strike", "code"])),
	/** an address outside the workspace */
	href: Schema.NullOr(Schema.String),
	color: Schema.NullOr(Schema.String),
	highlight: Schema.NullOr(Schema.String),
})
type Words = typeof Words.Type
const Line = Schema.Array(Words)

const Row = Schema.Struct({
	label: Schema.String,
	series: Schema.NullOr(Schema.String),
	value: Schema.NullOr(Schema.Finite),
	/** the value as it is said: "At least $1.20" */
	said: Schema.String,
})

const GuestBlock = Schema.Union([
	Schema.TaggedStruct("Text", {
		as: Schema.Literals(["p", "h2", "h3", "h4", "quote", "callout"]),
		words: Line,
		indent: Schema.Int,
		color: Schema.NullOr(Schema.String),
	}),
	Schema.TaggedStruct("Item", {
		/** its mark: "•", "3." or a box */
		mark: Schema.String,
		words: Line,
		indent: Schema.Int,
		color: Schema.NullOr(Schema.String),
	}),
	Schema.TaggedStruct("Code", { text: Schema.String }),
	Schema.TaggedStruct("Rule", {}),
	Schema.TaggedStruct("Picture", { file: Schema.String, words: Line }),
	Schema.TaggedStruct("Table", { header: Schema.Boolean, rows: Schema.Array(Schema.Array(Line)) }),
	Schema.TaggedStruct("Chart", {
		title: Schema.String,
		shape: Schema.Literals(["table", "number", "bar", "line"]),
		measure: Schema.String,
		rows: Schema.Array(Row),
		/** what its amounts leave out */
		without: Schema.NullOr(Schema.String),
	}),
	/** a chart there is and a guest is not shown */
	Schema.TaggedStruct("NoChart", {}),
])
type GuestBlock = typeof GuestBlock.Type

const Kept = Schema.Struct({
	title: Schema.String,
	icon: Schema.NullOr(Schema.String),
	cover: Schema.NullOr(Schema.String),
	at: Schema.Int,
	blocks: Schema.Array(GuestBlock),
})
type Kept = typeof Kept.Type
const KeptText = Schema.fromJsonString(Kept)

/** The most charts a guest's copy holds, and the most rows of each. */
const CHARTS_MOST = 20
const ROWS_MOST = 200

/** "@ada@example.com" and "@agent_…": who a text names, as it is kept. */
const NAMED =
	/@(?:agent_[0-9a-f]{32}(?![0-9a-z_])|[^\s@]+@[^\s@]+\.[^\s@,;:!?)\]]*[^\s@,;:!?)\].])/gu
const STORED = /^\/api\/files\/([A-Za-z0-9_-]{1,64})$/u

/** The columns that hold a record's id. */
const RECORDS = new Set(["project", "milestone", "cycle", "automation", "bot", "by"])

/** What a copy is made with. */
interface Copying {
	/** this workspace's own address, whose pages are not a guest's to be sent to */
	readonly site: string | null
	/** a chart's rows now; it throws where the question can't be asked */
	readonly ask: (question: Question) => ReadonlyArray<Answer>
	/** a record a chart's label names by its id */
	readonly titleOf: (id: string) => string | undefined
	/** the cycles' ids, in the order they come */
	readonly cycles: ReadonlyArray<string>
	/** whether the charts are shown: not those a bot chose after reading words from outside */
	readonly charts: boolean
	readonly at: number
}

const wordsOf = (content: ReadonlyArray<Inline>, site: string | null): ReadonlyArray<Words> =>
	content.map(({ text, marks, href, color, highlight }) => ({
		text: text.replaceAll(NAMED, "@someone"),
		marks: marks ?? [],
		href:
			href !== undefined &&
			/^(?:https?:|mailto:)/iu.test(href) &&
			(site === null || !href.toLowerCase().startsWith(site.toLowerCase()))
				? href
				: null,
		color: color ?? null,
		highlight: highlight ?? null,
	}))

/** The words a chart's own values are said in; a record by its title, and a person by a number. */
const labelling = ({ titleOf }: Copying) => {
	const people: Array<string> = []
	return (column: string | undefined, value: string | null): string => {
		if (value === null) {
			return column === "model" ? "Not known" : "None"
		}
		if (value.includes("@")) {
			if (!people.includes(value)) {
				people.push(value)
			}
			return `Person ${people.indexOf(value) + 1}`
		}
		return (
			valueWords(column, value) ??
			Object.entries(STATUS_WORDS).find(([status]) => status === value)?.[1] ??
			Object.entries(PRIORITY_WORDS).find(([priority]) => priority === value)?.[1] ??
			titleOf(value) ??
			(column !== undefined && RECORDS.has(column) ? "No longer here" : value)
		)
	}
}

const chartOf = (block: Block, copying: Copying): GuestBlock => {
	const asked = chartAsked(block.content.map(({ text }) => text).join(""))
	if (Option.isNone(asked) || !copying.charts) {
		return { _tag: "NoChart" }
	}
	const { title, question } = asked.value
	try {
		const answered = copying.ask({ ...question, limit: Math.min(question.limit, ROWS_MOST) })
		const answers =
			question.group === "cycle" && question.bucket === undefined && question.order === "label"
				? inOrder(answered, copying.cycles)
				: answered
		const said = labelling(copying)
		return {
			_tag: "Chart",
			title: title.replaceAll(NAMED, "@someone"),
			shape: question.shape,
			measure: measureWords(question),
			rows: answers.map((row) => ({
				label: said(question.bucket === undefined ? question.group : undefined, row.label),
				series: row.series === null ? null : said(question.group, row.series),
				value: row.value,
				said: inDollars(question)
					? answerWords(question, row)
					: row.value === null
						? "None"
						: row.value.toLocaleString("en"),
			})),
			without: leftOutWords(answers),
		}
	} catch {
		return { _tag: "NoChart" }
	}
}

/**
 * A picture another site holds: a link that names the site, which a guest may press. It never loads
 * by itself, as it doesn't for a member. Nothing for an address of this workspace, or no address.
 */
const elsewhere = (
	src: string,
	alt: string,
	caption: ReadonlyArray<Words>,
	site: string | null,
	indent: number,
): ReadonlyArray<GuestBlock> => {
	const found = URL.canParse(src) ? new URL(src).host : ""
	const said = caption.map(({ text }) => text).join("") || alt
	const words = wordsOf([{ text: `${said === "" ? "Picture" : said} (${found})`, href: src }], site)
	return found === "" || words.every(({ href }) => href === null)
		? []
		: [{ _tag: "Text", as: "p", words, indent, color: null }]
}

const HEADS = { heading1: "h2", heading2: "h3", heading3: "h4" } as const

const blocksOf = (text: string, copying: Copying): ReadonlyArray<GuestBlock> => {
	let made = 0
	let charts = 0
	/** the number each depth of a numbered list has come to */
	const counts: Array<number> = []
	const guestBlocks = (block: Block): ReadonlyArray<GuestBlock> => {
		const words = wordsOf(block.content, copying.site)
		const indent = block.indent ?? 0
		const color = block.color ?? null
		counts.length = block.type === "numbered" ? Math.min(counts.length, indent + 1) : 0
		switch (block.type) {
			case "heading1":
			case "heading2":
			case "heading3":
				return [{ _tag: "Text", as: HEADS[block.type], words, indent, color }]
			case "paragraph":
			case "quote":
			case "callout":
				return [
					{
						_tag: "Text",
						as: block.type === "paragraph" ? "p" : block.type,
						words,
						indent,
						color,
					},
				]
			case "bulleted":
			case "toggle":
				return [{ _tag: "Item", mark: "•", words, indent, color }]
			case "todo":
				return [{ _tag: "Item", mark: block.checked === true ? "☑" : "☐", words, indent, color }]
			case "numbered": {
				const count = block.start ?? (counts[indent] ?? 0) + 1
				counts[indent] = count
				return [{ _tag: "Item", mark: `${count}.`, words, indent, color }]
			}
			case "code":
				if (block.language !== CHART_BLOCK) {
					return [
						{
							_tag: "Code",
							text: block.content
								.map((run) => run.text)
								.join("")
								.replaceAll(NAMED, "@someone"),
						},
					]
				}
				charts += 1
				return charts > CHARTS_MOST ? [{ _tag: "NoChart" }] : [chartOf(block, copying)]
			case "divider":
				return [{ _tag: "Rule" }]
			case "image": {
				const src = block.image?.src ?? ""
				const file = STORED.exec(src)?.[1]
				return file === undefined
					? elsewhere(src, block.image?.alt ?? "", words, copying.site, indent)
					: [{ _tag: "Picture", file, words }]
			}
			case "table":
				return [
					{
						_tag: "Table",
						header: block.table?.header === true,
						rows: (block.table?.rows ?? []).map((row) =>
							row.map((cell) => wordsOf(cell, copying.site)),
						),
					},
				]
			// a list of its headings, and what the app alone draws
			case "toc":
			case "embed":
			case "database":
			case "button":
				return []
		}
	}
	return fromMarkdown(text, () => String((made += 1))).flatMap(guestBlocks)
}

/** The copy of a doc its guests are shown, as it is kept with the link. */
export const guestCopy = (
	doc: {
		readonly title: string
		readonly icon: string | null
		readonly cover: string | null
		readonly text: string
	},
	copying: Copying,
): string =>
	Schema.encodeSync(KeptText)({
		title: doc.title.replaceAll(NAMED, "@someone"),
		icon: doc.icon,
		cover: doc.cover,
		at: copying.at,
		blocks: blocksOf(doc.text, copying),
	})

/** A page of this workspace, after its address: the id in it is no key, and opens nothing for a guest. */
const OWN_PAGE = /^\/(?:doc|row|table|design|whiteboard|project|code)\/[\w-]+/u

/** A line as it reads, and where its links lead. */
const saidIn = (line: ReadonlyArray<Words>): ReadonlyArray<string> => [
	line.map(({ text }) => text).join(""),
	...line.flatMap(({ href }) => (href === null ? [] : [href])),
]

const saidBy = (block: GuestBlock): ReadonlyArray<string> => {
	switch (block._tag) {
		case "Text":
		case "Item":
		case "Picture":
			return saidIn(block.words)
		case "Code":
			return block.text.split("\n")
		case "Table":
			return block.rows.flatMap((row) => row.flatMap(saidIn))
		// a chart's words are the workspace's own names and numbers
		case "Chart":
		case "NoChart":
		case "Rule":
			return []
	}
}

/**
 * The lines of a doc's copy that hold what looks like a key or a password, each with it put as "…".
 * The page asks a member about them before they share it, and the board refuses until they say so:
 * both ask here, of what a guest would be given.
 */
export const keysShown = (
	doc: { readonly title: string; readonly text: string },
	site: string | null,
): ReadonlyArray<string> => {
	const blocks = blocksOf(doc.text, {
		site,
		at: 0,
		ask: () => [],
		titleOf: () => undefined,
		cycles: [],
		charts: false,
	})
	const lines = [doc.title, ...blocks.flatMap(saidBy)].flatMap((line) => {
		const [first = "", ...rest] = site === null ? [line] : line.split(site)
		const { text, keys } = withoutKeys(
			[first, ...rest.map((after) => after.replace(OWN_PAGE, ""))].join(site ?? ""),
		)
		return keys ? [text.trim()] : []
	})
	return [...new Set(lines)]
}

const read = Schema.decodeUnknownOption(KeptText)

/** The files a copy shows, by id. */
export const copyFiles = (kept: string | null): ReadonlyArray<string> =>
	Option.match(read(kept), {
		onNone: () => [],
		onSome: ({ cover, blocks }) => [
			...(cover === null ? [] : [cover]),
			...blocks.flatMap((block) => (block._tag === "Picture" ? [block.file] : [])),
		],
	})

const escaped = (words: string): string =>
	words
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")

const TONES = ["gray", "red", "orange", "yellow", "green", "blue", "indigo", "purple"]
const HUES = [0, 25, 55, 90, 150, 250, 275, 305]
const tones = TONES.map((tone, at) => {
	const chroma = tone === "gray" ? 0 : 1
	const hue = HUES[at] ?? 0
	return `.c-${tone}{color:light-dark(oklch(.5 ${0.15 * chroma} ${hue}),oklch(.8 ${0.12 * chroma} ${hue}))}.h-${tone}{background:light-dark(oklch(.94 ${0.05 * chroma} ${hue}),oklch(.34 ${0.06 * chroma} ${hue}))}`
}).join("")

const STYLE = `
:root{color-scheme:light dark;font:16px/1.6 ui-sans-serif,system-ui,sans-serif}
body{margin:0;background:light-dark(#fff,#111113);color:light-dark(#18181b,#fafafa)}
main{max-width:720px;margin:0 auto;padding:40px 20px 80px;overflow-wrap:break-word}
.cover{display:block;width:100%;height:200px;object-fit:cover}
h1{font-size:30px;line-height:1.25;margin:0 0 24px}h2{font-size:24px;margin:32px 0 8px}h3{font-size:20px;margin:24px 0 8px}h4{font-size:17px;margin:20px 0 4px}
p,.words{white-space:pre-wrap}p{margin:0 0 12px}a{color:light-dark(#4338ca,#a5b4fc)}
code,pre{font-family:ui-monospace,monospace;font-size:.875em}code{background:light-dark(#f4f4f5,#27272a);border-radius:4px;padding:1px 4px}
pre{background:light-dark(#f4f4f5,#1c1c1f);border-radius:8px;padding:12px 16px;overflow-x:auto;margin:0 0 12px}
blockquote{margin:0 0 12px;padding:0 0 0 14px;border-inline-start:3px solid light-dark(#d4d4d8,#52525b)}
.callout{padding:12px 16px;border-radius:8px;margin:0 0 12px}.callout:not([class*=h-]){background:light-dark(#f4f4f5,#27272a)}
.item{display:flex;gap:8px;margin:0 0 4px}.item>span:first-child{min-width:18px;flex-shrink:0;font-variant-numeric:tabular-nums}.item>.words{min-width:0}
.item+:not(.item){margin-top:12px}hr{border:0;border-top:1px solid light-dark(#e4e4e7,#3f3f46);margin:24px 0}
figure{margin:0 0 16px}img{max-width:100%;border-radius:6px}figcaption,footer,.none{color:light-dark(#71717a,#a1a1aa);font-size:14px}
.across{overflow-x:auto;margin:0 0 16px}table{border-collapse:collapse;width:100%;font-size:15px}th,td{text-align:start;vertical-align:top;padding:6px 10px;border-bottom:1px solid light-dark(#e4e4e7,#3f3f46)}
.chart{border:1px solid light-dark(#e4e4e7,#3f3f46);border-radius:10px;padding:14px 16px;margin:0 0 16px}.chart figcaption{color:inherit;font-weight:500;margin:0 0 10px}
.chart td:last-child,.chart th:last-child{text-align:end;font-variant-numeric:tabular-nums;white-space:nowrap}.chart th,.chart td{vertical-align:middle}.chart tbody th{font-weight:400}.chart .across{margin:0}.bar{width:50%}.bar span{display:block;height:14px;min-width:1px;border-radius:3px;background:light-dark(#4f46e5,#818cf8)}
.number{font-size:32px;font-weight:600;line-height:1.2}.line{display:block;width:100%;height:160px;overflow:visible}.line polyline{fill:none;stroke:light-dark(#4f46e5,#818cf8);stroke-width:2;vector-effect:non-scaling-stroke}
footer{margin-top:48px}${tones}
`

const html = (line: ReadonlyArray<Words>): string =>
	line
		.map(({ text, marks, href, color, highlight }) => {
			const tag = { bold: "strong", italic: "em", underline: "u", strike: "s", code: "code" }
			const tone = [
				...(color === null ? [] : [`c-${color}`]),
				...(highlight === null ? [] : [`h-${highlight}`]),
			]
			const marked = marks.reduce(
				(inside, mark) => `<${tag[mark]}>${inside}</${tag[mark]}>`,
				escaped(text),
			)
			const toned =
				tone.length === 0 ? marked : `<span class="${escaped(tone.join(" "))}">${marked}</span>`
			return href === null
				? toned
				: `<a href="${escaped(href)}" rel="noopener noreferrer nofollow">${toned}</a>`
		})
		.join("")

type Chart = Extract<GuestBlock, { readonly _tag: "Chart" }>

/** A line through one series' values, evenly along; a value nobody knows is passed over. */
const lineOf = ({ rows, title }: Chart): string => {
	const known = rows.flatMap(({ value }, at) => (value === null ? [] : [{ at, value }]))
	const most = Math.max(...known.map(({ value }) => value), 1e-9)
	const points = known
		.map(({ at, value }) => `${(at / (rows.length - 1)) * 100},${100 - (value / most) * 100}`)
		.join(" ")
	return `<svg class="line" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="${escaped(title)}"><polyline points="${points}"/></svg>`
}

const rowsOf = ({ rows, shape, measure }: Chart): string => {
	const split = rows.some(({ series }) => series !== null)
	const most = Math.max(...rows.map(({ value }) => value ?? 0), 1e-9)
	const bars = shape === "bar"
	return `<div class="across"><table><thead><tr><td></td>${split ? "<td></td>" : ""}${bars ? "<td></td>" : ""}<th scope="col">${escaped(measure)}</th></tr></thead><tbody>${rows
		.map(
			({ label, series, value, said }) =>
				`<tr><th scope="row">${escaped(label)}</th>${split ? `<td>${escaped(series ?? "")}</td>` : ""}${bars ? `<td class="bar"><span style="width:${Math.max(0, ((value ?? 0) / most) * 100)}%"></span></td>` : ""}<td>${escaped(said)}</td></tr>`,
		)
		.join("")}</tbody></table></div>`
}

const chartHtml = (chart: Chart): string => {
	const { title, shape, rows, without, measure } = chart
	const lined = shape === "line" && rows.length > 1 && rows.every(({ series }) => series === null)
	const drawn =
		shape === "number"
			? `<div class="number">${escaped(rows[0]?.said ?? "0")}</div><div class="none">${escaped(measure)}</div>`
			: rows.length === 0
				? `<div class="none">Nothing to count yet.</div>`
				: lined
					? `${lineOf(chart)}<details><summary>The numbers</summary>${rowsOf(chart)}</details>`
					: rowsOf(chart)
	return `<figure class="chart"><figcaption>${escaped(title)}</figcaption>${drawn}${without === null ? "" : `<div class="none">${escaped(without)}</div>`}</figure>`
}

const inset = (indent: number): string =>
	indent === 0 ? "" : ` style="margin-inline-start:${indent * 24}px"`
const toned = (color: string | null, as: "c" | "h"): string =>
	color === null ? "" : ` ${as}-${escaped(color)}`

const blockHtml = (block: GuestBlock, at: (file: string) => string): string => {
	switch (block._tag) {
		case "Text": {
			const words = html(block.words)
			const where = inset(block.indent)
			if (block.as === "quote") {
				return `<blockquote class="words${toned(block.color, "c")}"${where}>${words}</blockquote>`
			}
			return block.as === "callout"
				? `<div class="callout words${toned(block.color, "h")}"${where}>${words}</div>`
				: `<${block.as} class="words${toned(block.color, "c")}"${where}>${words}</${block.as}>`
		}
		case "Item":
			return `<div class="item${toned(block.color, "c")}"${inset(block.indent)}><span>${block.mark}</span><span class="words">${html(block.words)}</span></div>`
		case "Code":
			return `<pre>${escaped(block.text)}</pre>`
		case "Rule":
			return "<hr>"
		case "Picture": {
			const said = block.words.map(({ text }) => text).join("")
			return `<figure><img src="${escaped(at(block.file))}" alt="${escaped(said)}">${said === "" ? "" : `<figcaption>${html(block.words)}</figcaption>`}</figure>`
		}
		case "Table":
			return `<div class="across"><table>${block.rows
				.map((row, line) => {
					const cell = block.header && line === 0 ? "th" : "td"
					return `<tr>${row.map((each) => `<${cell} class="words">${html(each)}</${cell}>`).join("")}</tr>`
				})
				.join("")}</table></div>`
		case "Chart":
			return chartHtml(block)
		case "NoChart":
			return `<p class="none">A chart is not shown here.</p>`
	}
}

const dayOf = (at: number): string =>
	new Date(at).toLocaleDateString("en", { dateStyle: "long", timeZone: "UTC" })

/** What a guest is given of a doc, from its copy. `at` is a file's address in the page. */
export const guestDoc = (kept: string | null, at: (file: string) => string) =>
	Option.getOrUndefined(
		Option.map(read(kept), (copy: Kept) => {
			const title = copy.title.trim() === "" ? "Untitled" : copy.title
			return {
				title,
				style: STYLE,
				script: null,
				body: `${copy.cover === null ? "" : `<img class="cover" src="${escaped(at(copy.cover))}" alt="">`}<main><h1>${copy.icon === null ? "" : `${escaped(copy.icon)} `}${escaped(title)}</h1>${copy.blocks.map((block) => blockHtml(block, at)).join("")}<footer>As it was on ${dayOf(copy.at)}</footer></main>`,
			}
		}),
	)

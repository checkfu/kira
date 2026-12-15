import { pdfViewOf } from "@kira/board/Files"
import { Schema } from "effect"
import { storedFileOf } from "./DescriptionBlocks.ts"
import { STATUSES, statusLabel } from "./Issue.ts"
import type { Status } from "./Issue.ts"
import { asWritten, CARD, frameSrc, pageOnLine } from "./ui/uicontext/components/Blocks.ts"
import type { Block } from "./ui/uicontext/components/Blocks.ts"
import type { LinkChoice } from "./ui/uicontext/components/Editor.core.ts"

// A record's card in a doc: an issue's, or another doc's. A doc is kept as markdown, and a card is
// not a kind of block there: a line that is nothing but a link to one of this workspace's issues
// or docs is drawn as that record's card, with the record as it is now. The doc keeps the line,
// never a copy of the record.

/** An issue's address in this app: its page, by key, with or without the words after it. */
const ISSUE_PATH = /^\/(?:issue|task)\/[A-Za-z][A-Za-z0-9]*-([1-9][0-9]{0,8})(?:\/[^/?#]*)?$/u

/**
 * The number of the issue an address is the page of, when it is this workspace's own: a path of
 * this app, or a whole address on `origin`. Any other address is only a link.
 */
export const issueNumberOf = (href: string, origin: string): number | undefined => {
	const trimmed = href.trim()
	const path = trimmed.startsWith(`${origin}/`) ? trimmed.slice(origin.length) : trimmed
	const found = ISSUE_PATH.exec(path)
	return found?.[1] === undefined ? undefined : Number(found[1])
}

/** A doc's address in this app. One a bot made has an id of another length than a page's. */
const DOC_PATH = /^\/doc\/(doc_[0-9a-z_]{1,190})$/u

/** The id of the doc an address is the page of, when it is this workspace's own. */
export const docIdOf = (href: string, origin: string): string | undefined => {
	const trimmed = href.trim()
	const path = trimmed.startsWith(`${origin}/`) ? trimmed.slice(origin.length) : trimmed
	return DOC_PATH.exec(path)?.[1]
}

/** A row's address in this app. */
const ROW_PATH = /^\/row\/([^/?#\s]{1,200})$/u

/** The id of the row an address is the page of, when it is this workspace's own. */
export const rowIdOf = (href: string, origin: string): string | undefined => {
	const trimmed = href.trim()
	const path = trimmed.startsWith(`${origin}/`) ? trimmed.slice(origin.length) : trimmed
	const found = ROW_PATH.exec(path)?.[1]
	return found === undefined ? undefined : decodeURIComponent(found)
}

/** A line that is a link and nothing else: one run of plain text, all of it the link. */
export const soleLink = (
	block: Block,
): { readonly href: string; readonly label: string } | undefined => {
	const [only, ...more] = block.content
	if (block.type !== "paragraph" || only === undefined || more.length > 0) {
		return undefined
	}
	if (only.href === undefined || only.mention !== undefined || (only.marks ?? []).length > 0) {
		return undefined
	}
	return { href: only.href, label: only.text }
}

/** The record a block is a link to and nothing else. */
const linked = (block: Block, origin: string) => {
	const only = soleLink(block)
	if (only === undefined) {
		return undefined
	}
	const number = issueNumberOf(only.href, origin)
	if (number !== undefined) {
		return { kind: "issue" as const, number, href: only.href, label: only.label }
	}
	const doc = docIdOf(only.href, origin)
	if (doc !== undefined) {
		return { kind: "doc" as const, doc, href: only.href, label: only.label }
	}
	const file = storedFileOf(only.href)
	if (file !== undefined) {
		return { kind: "file" as const, file, href: only.href, label: only.label }
	}
	const row = rowIdOf(only.href, origin)
	return row === undefined
		? undefined
		: { kind: "row" as const, row, href: only.href, label: only.label }
}

/**
 * What a line's note says when the page it links to is shown in the doc: the word alone for the page
 * itself, or with the address the page gives to be shown at, `embed=https://…`.
 */
export const EMBED_NOTE = "embed"
const EMBED_AT = `${EMBED_NOTE}=`

/** A note is words with spaces between, and never holds this mark: the address is written without it. */
const noted = (address: string) => new URL(address).href.replaceAll("|", "%7C")

/** What a line's note says when its link is drawn as a card, its words the page's title. */
export const PREVIEW_NOTE = "preview"

const LINK_CHOICES: ReadonlyArray<LinkChoice> = [
	{ id: "link", label: "Link", description: "Keep the address as a link", glyph: "↗" },
	{
		id: "preview",
		label: "Preview",
		description: "A card with the page's title",
		glyph: "▤",
		note: PREVIEW_NOTE,
	},
]

/** The address last pasted on a line of its own, and what shows it in a frame: null until its page says. */
export const PastedPage = Schema.Struct({
	href: Schema.String,
	frame: Schema.NullOr(Schema.String),
})

/**
 * The ways a pasted address may show in a doc: the first is the link it already is. Embed comes
 * last, and only once the page has said where it may be shown: one that can't be is never offered.
 */
export const linkChoices = (page: typeof PastedPage.Type | null): ReadonlyArray<LinkChoice> =>
	page === null || page.frame === null || frameSrc(page.frame) === undefined
		? LINK_CHOICES
		: [
				...LINK_CHOICES,
				{
					id: "embed",
					label: "Embed",
					description: "Show the page here",
					glyph: "▭",
					note:
						noted(page.frame) === noted(page.href) ? EMBED_NOTE : `${EMBED_AT}${noted(page.frame)}`,
				},
			]

/** The one action of a link shown as a card or a page: the line is a link again. */
export const AS_LINK = "link"

const says = (block: Block, word: string) => block.note?.split(" ").includes(word) === true

/** The line as a plain link again: its note no longer says how it is shown. */
export const asLink = (block: Block): Block => {
	const { note, ...rest } = block
	const left = (note ?? "")
		.split(" ")
		.filter(
			(word) =>
				word !== "" && word !== EMBED_NOTE && !word.startsWith(EMBED_AT) && word !== PREVIEW_NOTE,
		)
	return left.length === 0 ? rest : { ...rest, note: left.join(" ") }
}

/**
 * The link a person just chose to preview, whose page is to be asked its title: the line was the
 * same link before, with no card. One that comes back by an undo, or in another's edit, asks nothing.
 */
export const toTitle = (
	was: ReadonlyArray<Block>,
	now: ReadonlyArray<Block>,
): { readonly block: string; readonly href: string } | undefined => {
	const before = new Map(was.map((block) => [block.id, block]))
	for (const block of now) {
		const href = says(block, PREVIEW_NOTE) ? pageOnLine(block) : undefined
		const old = href === undefined ? undefined : before.get(block.id)
		if (
			href !== undefined &&
			old !== undefined &&
			!says(old, PREVIEW_NOTE) &&
			pageOnLine(old) === href &&
			plainWords(block) === href
		) {
			return { block: block.id, href }
		}
	}
	return undefined
}

/** The blocks with a previewed link's words its page's title, if the line is still that bare link. */
export const titled = (
	blocks: ReadonlyArray<Block>,
	id: string,
	href: string,
	title: string,
): ReadonlyArray<Block> =>
	blocks.map((block) =>
		block.id === id &&
		says(block, PREVIEW_NOTE) &&
		pageOnLine(block) === href &&
		plainWords(block) === href
			? { ...block, content: [{ text: title, href }] }
			: block,
	)

const plainWords = (block: Block) => block.content.map((inline) => inline.text).join("")

/**
 * The other site's page a line shows, and the address it is framed from, when its note says so and
 * both are ones the page may frame. This app's own address is never framed in it: the frame could
 * then act as the page around it.
 */
const embedded = (block: Block, origin: string) => {
	const href = pageOnLine(block)
	const word = block.note
		?.split(" ")
		.find((each) => each === EMBED_NOTE || each.startsWith(EMBED_AT))
	if (href === undefined || word === undefined) {
		return undefined
	}
	const frame = word === EMBED_NOTE ? href : frameSrc(word.slice(EMBED_AT.length))
	return frame === undefined || [href, frame].some((each) => new URL(each).origin === origin)
		? undefined
		: { href, frame }
}

/** The number of the issue a block is the card of, when it is one. */
export const cardIssueOf = (block: Block, origin: string): number | undefined => {
	const found = linked(block, origin)
	return found?.kind === "issue" ? found.number : undefined
}

/** A link to this workspace's own page, kept as its path: the doc means the same under any address. */
const ownPath = (href: string, origin: string) =>
	href.startsWith(`${origin}/`) ? href.slice(origin.length) : href

/**
 * The blocks to keep from what the editor hands back: in a block the person just changed, a whole
 * address of this app (pasted, say) becomes its path. A block nobody touched is kept as it is, so
 * reading a doc never rewrites it.
 */
export const ownPaths = (
	edited: ReadonlyArray<Block>,
	kept: ReadonlyArray<Block>,
	origin: string,
): ReadonlyArray<Block> => {
	const before = new Map(kept.map((block) => [block.id, JSON.stringify(block)]))
	return edited.map((block) =>
		before.get(block.id) === JSON.stringify(block) ||
		!block.content.some((inline) => inline.href?.startsWith(`${origin}/`) === true)
			? block
			: {
					...block,
					content: block.content.map((inline) =>
						inline.href === undefined
							? inline
							: {
									...inline,
									href: ownPath(inline.href, origin),
									// a pasted address is its own words: they become the path too
									text: inline.text === inline.href ? ownPath(inline.text, origin) : inline.text,
								},
					),
				},
	)
}

/** The issues a doc's words name as mentions, by number: their titles are read with the cards'. */
export const mentionedNumbers = (blocks: ReadonlyArray<Block>): ReadonlyArray<number> =>
	blocks.flatMap((block) =>
		block.content.flatMap((inline) => {
			const key = inline.mention?.kind === "issue" ? inline.mention.id : undefined
			const number = key === undefined ? undefined : Number(key.slice(key.lastIndexOf("-") + 1))
			return number === undefined || !Number.isInteger(number) ? [] : [number]
		}),
	)

/** The issues a doc's lines name as cards, each once: what one read fetches. */
export const cardNumbers = (
	blocks: ReadonlyArray<Block>,
	origin: string,
): ReadonlyArray<number> => [
	...new Set(
		blocks.flatMap((block) => {
			const found = linked(block, origin)
			return found?.kind === "issue" ? [found.number] : []
		}),
	),
]

/** The rows a doc's lines name as cards, each once: what one read fetches. */
export const cardRowIds = (blocks: ReadonlyArray<Block>, origin: string): ReadonlyArray<string> => [
	...new Set(
		blocks.flatMap((block) => {
			const found = linked(block, origin)
			return found?.kind === "row" ? [found.row] : []
		}),
	),
]

/** A row as its card shows it. */
export interface CardRow {
	readonly title: string
	/** its table, and its status when it has one: "Launch tasks · On it" */
	readonly detail: string
}

/** An issue as its card shows it. */
export interface CardIssue {
	readonly number: number
	readonly key: string
	readonly title: string
	/** its status, and who has it: "In Progress · Ada" */
	readonly detail: string
	/** what its status can be set from, here on the card; an archived issue has none */
	readonly change?: { readonly id: string; readonly status: Status }
}

const SET_STATUS = "status"
const TO = "status:"

/**
 * What an issue's card offers: "Set status", and once that is pressed (`open`), the statuses
 * it could have instead. A duplicate is marked on the issue's own page, where its original is named.
 */
export const cardActions = (status: Status, open: boolean) =>
	open
		? STATUSES.filter((each) => each !== status && each !== "duplicate").map((each) => ({
				id: `${TO}${each}`,
				label: statusLabel[each],
			}))
		: [{ id: SET_STATUS, label: "Set status" }]

/** What a pressed card action asks for: the statuses to be offered, or one of them chosen. */
export const cardActionOf = (action: string): "offer" | Status | undefined =>
	action === SET_STATUS
		? "offer"
		: STATUSES.find((each) => each !== "duplicate" && action === `${TO}${each}`)

/** A file stored with the doc as its card shows it. */
export interface CardFile {
	/** the line's own words stand for it until the doc's files are read again */
	readonly name?: string
	/** "2.4 MB" */
	readonly size?: string
	/** a PDF: read in the page above its card where the browser can, else its card alone */
	readonly pdf?: "page" | "card"
}

/** What a PDF's card offers: to read it in a tab of its own, or to keep it. */
export const OPEN_PDF = "open"
export const DOWNLOAD_PDF = "download"
const PDF_ACTIONS = [
	{ id: OPEN_PDF, label: "Open" },
	{ id: DOWNLOAD_PDF, label: "Download" },
]

/** The stored file a block is the card of, when it is one. */
export const cardFileOf = (block: Block, origin: string): string | undefined => {
	const found = linked(block, origin)
	return found?.kind === "file" ? found.file : undefined
}

/** Another doc as its card shows it. */
export interface CardDoc {
	readonly title: string
	/** its project's name, when it has one */
	readonly detail?: string
}

/**
 * The blocks to draw: each line that is only an issue's or a doc's link becomes that record's
 * card, and one that is only a file of this doc's, the file's. `issues` and `docs` are undefined until their reads answer, and those lines stay links
 * till then; an issue the read did not find is drawn as purged, a doc as archived or gone. The
 * card keeps the line's own words, to write them back unchanged.
 */
export const withCards = (
	blocks: ReadonlyArray<Block>,
	origin: string,
	known: {
		readonly issues: ReadonlyMap<number, CardIssue> | undefined
		readonly docs: ReadonlyMap<string, CardDoc> | undefined
		readonly rows?: ReadonlyMap<string, CardRow> | undefined
		readonly files?: ReadonlyMap<string, CardFile> | undefined
	},
	keyOf: (number: number) => string,
	/** the card whose statuses are offered: its block */
	open?: string | null,
	/** whether an embedded page offers to be a link again: not in a doc that is only read */
	acting = false,
): ReadonlyArray<Block> =>
	blocks.map((block): Block => {
		const framed = embedded(block, origin)
		const page = framed?.href ?? (says(block, PREVIEW_NOTE) ? pageOnLine(block) : undefined)
		if (page !== undefined) {
			const label = plainWords(block)
			const { host } = new URL(page)
			return {
				...block,
				type: "embed",
				content: [],
				embed: {
					kind: framed === undefined ? "Link" : "Page",
					id: `${CARD}${label}`,
					title: label === page ? host : label,
					...(label === page ? {} : { detail: host }),
					href: page,
					...(framed === undefined ? {} : { media: "frame" as const, src: framed.frame }),
					...(acting ? { actions: [{ id: AS_LINK, label: "Show as link" }] } : {}),
				},
			}
		}
		const found = linked(block, origin)
		if (found === undefined) {
			return block
		}
		const card = (shown: {
			readonly kind: string
			readonly title: string
			readonly detail?: string | undefined
			readonly line?: boolean
			readonly actions?: ReadonlyArray<{ readonly id: string; readonly label: string }> | undefined
			/** the PDF shown above the card: its address */
			readonly pdf?: string | undefined
		}): Block => ({
			...block,
			type: "embed",
			content: [],
			embed: {
				kind: shown.kind,
				// the line's own words, kept for `withoutCards`
				id: `${CARD}${found.label}`,
				title: shown.title,
				...(shown.detail === undefined ? {} : { detail: shown.detail }),
				href: found.href,
				...(shown.line === undefined ? {} : { line: shown.line }),
				...(shown.actions === undefined ? {} : { actions: shown.actions }),
				...(shown.pdf === undefined ? {} : { media: "pdf" as const, src: shown.pdf }),
			},
		})
		if (found.kind === "issue") {
			if (known.issues === undefined) {
				return block
			}
			const issue = known.issues.get(found.number)
			return card({
				kind: issue?.key ?? keyOf(found.number),
				title: issue?.title ?? "This issue was purged",
				detail: issue?.detail,
				actions:
					issue?.change === undefined
						? undefined
						: cardActions(issue.change.status, open === block.id),
			})
		}
		if (found.kind === "file") {
			// a file this doc does not hold stays the link it is
			const file = known.files?.get(found.file)
			return file === undefined
				? block
				: card({
						kind: file.pdf === undefined ? "File" : "PDF",
						title: file.name ?? found.label,
						detail: file.size,
						actions: file.pdf === undefined ? undefined : PDF_ACTIONS,
						pdf: file.pdf === "page" ? pdfViewOf(found.file) : undefined,
					})
		}
		if (found.kind === "row") {
			if (known.rows === undefined) {
				return block
			}
			const row = known.rows.get(found.row)
			return card({
				kind: "Row",
				title: row?.title ?? "This row is gone",
				detail: row?.detail,
			})
		}
		if (known.docs === undefined) {
			return block
		}
		const doc = known.docs.get(found.doc)
		return card({
			kind: "Doc",
			// a doc named on a line of its own is a line of the text
			line: true,
			title: doc?.title ?? "This doc is archived or gone",
			detail: doc?.detail,
		})
	})

/** The blocks to keep: each card or live list is the line it was drawn from again, word for word. */
export const withoutCards = (blocks: ReadonlyArray<Block>): ReadonlyArray<Block> =>
	blocks.map(asWritten)

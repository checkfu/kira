import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { resolveGiven } from "@kira/board/ResolveGiven"
import { AppCommand } from "../AppCommand.ts"

// A page with style sheets, pasted or opened from its file: this browser lays it out in a frame
// nobody sees, and its rules are worked into its elements there (board/ResolveHtml.ts). The frame
// runs no script and its policy asks the network for nothing.

const HTML_FILE = /\.html?$/iu
const SHEET_FILE = /\.css$/iu

/** What a file picker offers for a page: it, its style sheets and its pictures. */
export const PAGE_FILES = ".html,.htm,.css,image/*"

/** Whether these files are a page, with or without what is beside it. */
export const holdsPage = (files: Iterable<File>): boolean =>
	[...files].some((file) => HTML_FILE.test(file.name))

/** Whether HTML says its look in style sheets; a layer copied from a design says it all itself. */
export const hasSheets = (html: string): boolean =>
	/<style[\s>]/iu.test(html) && !/\sdata-layer=/iu.test(html)

/** Where a page goes: `at` a point of the design's page, or after its other frames. */
export const PageSpot = Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite }))
export type PageSpot = typeof PageSpot.Type

export const PageRead = UiSchema.TaggedEnum({
	/** its HTML, every look inline, and what of it a design can't draw */
	Resolved: {
		html: Schema.String,
		left: Schema.Array(Schema.String),
		/** a page, which is a frame of its own; otherwise part of one */
		whole: Schema.Boolean,
	},
	/** it couldn't be; why, as its person is told */
	Unread: { reason: Schema.String },
})
export type PageRead = typeof PageRead.Type

/** What is said of a page's parts that stayed behind; undefined when all of it came. */
export const leftOut = (left: ReadonlyArray<string>): string | undefined => {
	const last = left.at(-1)
	return last === undefined
		? undefined
		: `Left out: ${left.length === 1 ? last : `${left.slice(0, -1).join(", ")} and ${last}`}.`
}

/** The window a page is laid out in. */
const WINDOW = { width: 1280, height: 900 }
/** How long the frame has to lay the page out. */
const LAID_OUT_WITHIN = "10 seconds"
const POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"

const COULD_NOT = "That page couldn't be read here. Try pasting part of it."

const lastPart = (address: string) =>
	decodeURI(address.replace(/[?#].*$/u, ""))
		.split("/")
		.at(-1) ?? ""

/** An address on another site, or a picture written into the page: kept as it is. */
const ELSEWHERE = /^(?:https?:|data:image\/)/iu
const URL_CALL = /url\(\s*(["']?)(.*?)\1\s*\)/giu
/** An address that is no picture's: what the resolver takes for one that is missing. */
const NOWHERE = "about:blank"

/** The page with only what a layout needs: no script, nothing to fetch, its own files put in. */
const cleaned = (
	html: string,
	sheets: ReadonlyMap<string, string>,
	pictures: ReadonlyMap<string, string>,
): string => {
	const page = new DOMParser().parseFromString(html, "text/html")
	const addressOf = (written: string): string | undefined =>
		ELSEWHERE.test(written)
			? written
			: written.startsWith("//")
				? `https:${written}`
				: pictures.get(lastPart(written))
	const styled = (css: string) =>
		css.replaceAll(URL_CALL, (_whole, _quote, written: string) =>
			written.startsWith("#") ? "none" : `url("${addressOf(written) ?? NOWHERE}")`,
		)
	const used = new Set<string>()
	for (const link of page.querySelectorAll("link")) {
		const name = lastPart(link.getAttribute("href") ?? "")
		const sheet = sheets.get(name)
		if (link.relList.contains("stylesheet") && sheet !== undefined) {
			used.add(name)
			const style = page.createElement("style")
			style.textContent = sheet
			link.replaceWith(style)
		} else {
			link.remove()
		}
	}
	// a sheet given that the page doesn't name is still for it
	for (const [name, sheet] of sheets) {
		if (!used.has(name)) {
			const style = page.createElement("style")
			style.textContent = sheet
			page.head.append(style)
		}
	}
	page.querySelectorAll("script, base, meta, noscript, picture > source").forEach((each) => {
		each.remove()
	})
	for (const style of page.querySelectorAll("style")) {
		style.textContent = styled(style.textContent)
	}
	for (const each of page.querySelectorAll("[style]")) {
		each.setAttribute("style", styled(each.getAttribute("style") ?? ""))
	}
	for (const each of page.querySelectorAll("[src], [srcset], [data], [poster]")) {
		const address = each.matches("img")
			? addressOf((each.getAttribute("src") ?? "").trim())
			: undefined
		for (const name of ["src", "srcset", "data", "poster"]) {
			each.removeAttribute(name)
		}
		if (address !== undefined) {
			each.setAttribute("src", address)
		}
	}
	const policy = page.createElement("meta")
	policy.setAttribute("http-equiv", "Content-Security-Policy")
	policy.setAttribute("content", POLICY)
	page.head.prepend(policy)
	return `<!doctype html>${page.documentElement.outerHTML}`
}

/** A frame that lays a page out where nobody sees it, there while it is being read. */
const laidOut = (source: string) =>
	Effect.acquireRelease(
		Effect.sync(() => {
			const frame = document.createElement("iframe")
			// its own page may be read from here, and it runs nothing
			frame.setAttribute("sandbox", "allow-same-origin")
			frame.setAttribute("aria-hidden", "true")
			frame.tabIndex = -1
			frame.style.cssText = `position:fixed;left:-20000px;top:0;border:0;width:${WINDOW.width}px;height:${WINDOW.height}px;color-scheme:light;pointer-events:none`
			return frame
		}),
		(frame) => Effect.sync(() => frame.remove()),
	).pipe(
		Effect.tap((frame) =>
			Effect.callback<void>((resume) => {
				frame.addEventListener("load", () => resume(Effect.void), { once: true })
				frame.srcdoc = source
				document.body.append(frame)
			}),
		),
	)

const asData = (file: File) =>
	Effect.callback<string, "unread">((resume) => {
		const reader = new FileReader()
		reader.addEventListener("load", () =>
			resume(
				typeof reader.result === "string" ? Effect.succeed(reader.result) : Effect.fail("unread"),
			),
		)
		reader.addEventListener("error", () => resume(Effect.fail("unread")))
		reader.readAsDataURL(file)
	})
const wordsOf = (file: File) =>
	Effect.tryPromise({ try: () => file.text(), catch: () => "unread" as const })

const resolved = (
	html: string,
	{
		name,
		whole,
		at,
		sheets = new Map(),
		pictures = new Map(),
	}: {
		readonly name: string
		readonly whole: boolean
		readonly at: PageSpot
		readonly sheets?: ReadonlyMap<string, string>
		readonly pictures?: ReadonlyMap<string, string>
	},
) =>
	Effect.gen(function* () {
		const { resolveHtml } = yield* Effect.tryPromise({
			try: () => import("@kira/board/ResolveHtml"),
			catch: () => "unloaded" as const,
		})
		const source = yield* Effect.try({
			// an address in it may not decode
			try: () => cleaned(html, sheets, pictures),
			catch: () => "unread" as const,
		})
		const frame = yield* laidOut(source)
		const page = frame.contentDocument
		if (page === null) {
			return yield* Effect.fail("unread" as const)
		}
		const read = yield* Effect.try({
			try: () => resolveHtml(page, resolveGiven(page.title.trim() || name, whole, at)),
			catch: () => "unread" as const,
		})
		return PageRead.Resolved({ html: read.html, left: [...read.left], whole })
	}).pipe(
		Effect.scoped,
		Effect.timeout(LAID_OUT_WITHIN),
		Effect.orElseSucceed(() => PageRead.Unread({ reason: COULD_NOT })),
	)

/** Pasted HTML with its style sheets worked in. */
export const ResolvePasted = AppCommand.make(
	"design/ResolvePasted",
	{ args: { html: Schema.String } },
	({ html }) => resolved(html, { name: "Page", whole: /<body[\s>]/iu.test(html), at: null }),
)

/** A page's file, with the style sheets and pictures given beside it, as one frame. */
export const ResolveFiles = AppCommand.make(
	"design/ResolveFiles",
	{ args: { files: Schema.Array(Schema.instanceOf(globalThis.File)), at: PageSpot } },
	({ files, at }) =>
		Effect.gen(function* () {
			const page = files.find((file) => HTML_FILE.test(file.name))
			if (page === undefined) {
				return PageRead.Unread({ reason: "Choose the page's .html file too." })
			}
			const sheets = yield* Effect.forEach(
				files.filter((file) => SHEET_FILE.test(file.name)),
				(file) => Effect.map(wordsOf(file), (words) => [file.name, words] as const),
			)
			const pictures = yield* Effect.forEach(
				files.filter((file) => file.type.startsWith("image/")),
				(file) => Effect.map(asData(file), (data) => [file.name, data] as const),
			)
			return yield* resolved(yield* wordsOf(page), {
				name: page.name.replace(HTML_FILE, ""),
				whole: true,
				at,
				sheets: new Map(sheets),
				pictures: new Map(pictures),
			})
		}).pipe(Effect.orElseSucceed(() => PageRead.Unread({ reason: COULD_NOT }))),
)

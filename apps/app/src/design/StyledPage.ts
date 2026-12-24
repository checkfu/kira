import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { resolveGiven } from "@kira/board/ResolveGiven"
import { WEB_PAGE_PATH, WEB_PICTURE_PATH, WebPage, wholeAddress } from "@kira/board/WebPage"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { AppCommand } from "../AppCommand.ts"
import { call } from "../CodeRun.ts"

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

const DRAWN_BY_SCRIPT =
	"That page draws itself with scripts, which kira doesn't run. Save it from your browser and import the file instead."
const COULD_NOT = "That page couldn't be read here. Try pasting part of it."

/** The widths a page of the web can be laid out at. */
export const WEB_WIDTHS = [
	{ value: "1440", label: "Desktop" },
	{ value: "768", label: "Tablet" },
	{ value: "390", label: "Phone" },
] as const
/**
 * The most elements of a page that are brought in: past them it is cut, from its end. A design is
 * kept whole in one row of 1 MB (VERSION_BYTES), which holds about 2,000 layers of a page.
 */
const ELEMENTS_MOST = 1500
const CUT = "what is further down than its first 1,500 layers"

const lastPart = (address: string) =>
	decodeURI(address.replace(/[?#].*$/u, ""))
		.split("/")
		.at(-1) ?? ""

/** An address on another site, or a picture written into the page: kept as it is. */
const ELSEWHERE = /^(?:https?:|data:image\/)/iu
// one never closed ends where the next begins: a page of another site is gone through once
const URL_CALL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()\s]+))\s*\)/giu
/** An address that is no picture's: what the resolver takes for one that is missing. */
const NOWHERE = "about:blank"

/** A picture's address where a page puts one off until it is scrolled to, or offers it in sizes. */
const putOff = (image: Element): string | null => {
	const sized = image.getAttribute("srcset") ?? image.getAttribute("data-srcset")
	const [first = ""] = (sized ?? "").trim().split(/,?\s+/u)
	return image.getAttribute("data-src") ?? (first === "" ? null : first)
}

/** A page of the web with each picture asked for where it stands, and nothing waiting to be seen. */
const settled = (page: Document) => {
	for (const image of page.querySelectorAll("img")) {
		const src = image.getAttribute("src")?.trim() ?? ""
		const later = src === "" || src.startsWith("data:") ? putOff(image) : null
		if (later !== null) {
			image.setAttribute("src", later)
		}
		image.removeAttribute("loading")
	}
}

/** Takes the end of a page off, in the order it is read, until it has no more elements than that. */
const cutTo = (page: Document, most: number): boolean => {
	const all = page.body.querySelectorAll("*:not(svg *)")
	for (let at = all.length - 1; at >= most; at -= 1) {
		all[at]?.remove()
	}
	return all.length > most
}

/** The page with only what a layout needs: no script, nothing to fetch, its own files put in. */
const cleaned = (
	page: Document,
	sheets: ReadonlyMap<string, string>,
	pictures: ReadonlyMap<string, string>,
	/** where its own addresses are told from, for a page of the web */
	base: string | undefined,
): string => {
	const onTheWeb = (address: string | undefined) =>
		address === undefined ? undefined : (pictures.get(address) ?? address)
	const addressOf = (written: string): string | undefined =>
		base !== undefined && !/^(?:data|about):/iu.test(written)
			? onTheWeb(wholeAddress(written, base))
			: ELSEWHERE.test(written)
				? written
				: written.startsWith("//")
					? `https:${written}`
					: pictures.get(lastPart(written))
	const styled = (css: string) =>
		css.replaceAll(URL_CALL, (_whole, double?: string, single?: string, bare?: string) => {
			const written = double ?? single ?? bare ?? ""
			return written.startsWith("#") ? "none" : `url("${addressOf(written) ?? NOWHERE}")`
		})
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
const laidOut = (source: string, width: number) =>
	Effect.acquireRelease(
		Effect.sync(() => {
			const frame = document.createElement("iframe")
			// its own page may be read from here, and it runs nothing
			frame.setAttribute("sandbox", "allow-same-origin")
			frame.setAttribute("aria-hidden", "true")
			frame.tabIndex = -1
			frame.style.cssText = `position:fixed;left:-20000px;top:0;border:0;width:${width}px;height:${WINDOW.height}px;color-scheme:light;pointer-events:none`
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

const asData = (file: Blob) =>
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

/** What of a page of the web is brought in: its document as far as it goes, and if there was more. */
const webDocument = (html: string) => {
	const page = new DOMParser().parseFromString(html, "text/html")
	const cut = cutTo(page, ELEMENTS_MOST)
	settled(page)
	return { page, cut }
}

const resolved = (
	html: string,
	{
		name,
		whole,
		at,
		sheets = new Map(),
		pictures = new Map(),
		base,
		width = WINDOW.width,
	}: {
		readonly name: string
		readonly whole: boolean
		readonly at: PageSpot
		readonly sheets?: ReadonlyMap<string, string>
		readonly pictures?: ReadonlyMap<string, string>
		readonly base?: string
		readonly width?: number
	},
) =>
	Effect.gen(function* () {
		const { resolveHtml } = yield* Effect.tryPromise({
			try: () => import("@kira/board/ResolveHtml"),
			catch: () => "unloaded" as const,
		})
		const { source, cut, empty } = yield* Effect.try({
			// an address in it may not decode
			try: () => {
				const { page: held, cut: shorter } =
					base === undefined
						? { page: new DOMParser().parseFromString(html, "text/html"), cut: false }
						: webDocument(html)
				return {
					cut: shorter,
					// what a page's own scripts would draw is not in it
					empty: held.body.textContent.trim() === "" && held.querySelector("img, svg") === null,
					source: cleaned(held, sheets, pictures, base),
				}
			},
			catch: () => "unread" as const,
		})
		if (base !== undefined && empty) {
			return PageRead.Unread({ reason: DRAWN_BY_SCRIPT })
		}
		const frame = yield* laidOut(source, width)
		const page = frame.contentDocument
		if (page === null) {
			return yield* Effect.fail("unread" as const)
		}
		const read = yield* Effect.try({
			try: () => resolveHtml(page, resolveGiven(page.title.trim() || name, whole, at)),
			catch: () => "unread" as const,
		})
		return PageRead.Resolved({
			html: read.html,
			left: [...read.left, ...(cut ? [CUT] : [])],
			whole,
		})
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

/** The most pictures read before a page is laid out, the most bytes of them, and how long it waits. */
const PICTURES_FIRST = 60
const PICTURES_BYTES = 20 * 1024 * 1024
const PICTURES_WITHIN = "25 seconds"

/**
 * A page's pictures as data, by their addresses: where one says no size, the page is laid out about
 * the picture's own. One that can't be read, or not in time, keeps its address and has no size.
 */
const picturesFirst = Effect.fnUntraced(function* (
	http: HttpClient.HttpClient,
	html: string,
	base: string,
) {
	const { page } = webDocument(html)
	const addresses = new Set(
		[...page.querySelectorAll("img")].flatMap((image) => {
			const address = wholeAddress(image.getAttribute("src")?.trim() ?? "", base)
			return address?.startsWith("https://") === true ? [address] : []
		}),
	)
	const found = new Map<string, string>()
	let room = PICTURES_BYTES
	yield* Effect.forEach(
		[...addresses].slice(0, PICTURES_FIRST),
		(url) =>
			http
				.execute(
					HttpClientRequest.post(WEB_PICTURE_PATH).pipe(HttpClientRequest.bodyJsonUnsafe({ url })),
				)
				.pipe(
					Effect.flatMap(HttpClientResponse.filterStatusOk),
					Effect.flatMap((answer) =>
						Effect.map(
							answer.arrayBuffer,
							(bytes) => new Blob([bytes], { type: answer.headers["content-type"] ?? "" }),
						),
					),
					Effect.flatMap((picture) => {
						room -= picture.size
						return room < 0
							? Effect.void
							: Effect.map(asData(picture), (data) => void found.set(url, data))
					}),
					Effect.ignore,
				),
		{ concurrency: 6, discard: true },
	).pipe(Effect.timeoutOption(PICTURES_WITHIN))
	return found
})

/** A page of the web, read by the server with its style sheets, as one frame of this width. */
export class ImportWebPage extends AppCommand.Service<ImportWebPage>()("kira/ImportWebPage", {
	args: { url: Schema.String, width: Schema.Int },
	success: PageRead,
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ url, width }) =>
					Effect.gen(function* () {
						const { html, base, unread } = yield* call(
							http,
							HttpClientRequest.post(WEB_PAGE_PATH).pipe(HttpClientRequest.bodyJsonUnsafe({ url })),
							WebPage,
						)
						const read = yield* resolved(html, {
							name: new URL(base).hostname,
							whole: true,
							at: null,
							base,
							width,
							pictures: yield* picturesFirst(http, html, base),
						})
						return read._tag === "Resolved" && unread > 0
							? PageRead.Resolved({
									...read,
									left: [
										...read.left,
										unread === 1
											? "a style sheet that couldn't be read"
											: `${unread} style sheets that couldn't be read`,
									],
								})
							: read
					}),
		),
	)
}

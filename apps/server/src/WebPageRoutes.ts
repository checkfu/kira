import type { Board } from "@kira/board/Board"
import { BROUGHT_BYTES, kindOfBytes } from "@kira/board/FromWeb"
import {
	baseOf,
	drawnOnly,
	importsIn,
	PAGE_BYTES,
	SHEET_BYTES,
	SHEETS_BYTES,
	SHEETS_DEEP,
	SHEETS_MOST,
	sheetsNamed,
	WEB_PAGE_PATH,
	WEB_PICTURE_PATH,
	WebAsked,
	sheetsWhole,
	withSheets,
} from "@kira/board/WebPage"
import type { WebPage } from "@kira/board/WebPage"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Answered } from "./Answered.ts"
import { memberCalling } from "./Callers.ts"
import { bytesAt } from "./FromWeb.ts"
import { answeringFault } from "./Recover.ts"
import { orNotOurs } from "./RouteCalls.ts"

/**
 * Reads a page of another site for a member who brings it into a design, and its pictures. The page,
 * each style sheet it names and each of those a sheet names are read as any address given to the
 * server is: https, the public web only, each redirect checked, nothing of the person's sent along
 * (FromWeb.ts). None of it is run, here or in the page it goes to.
 */

const HTML = /^(?:text\/html|application\/xhtml\+xml)\b/iu
const CHARSET = /charset\s*=\s*["']?([\w-]+)/iu
const MINUTE = 60_000
/** How many of each a workspace reads in a minute. */
const PAGES = 20
const PICTURES = 300
const PAGE_WITHIN = "45 seconds"

const refused = (status: number, message: string) => new Answered({ status, message })

/** Bytes as words, in the letters the site says they are in. */
const wordsOf = (bytes: Uint8Array, headers: Headers.Headers, html = false): string => {
	const said =
		CHARSET.exec(Option.getOrElse(Headers.get(headers, "content-type"), () => ""))?.[1] ??
		(html
			? /<meta\b[^>]*charset\s*=\s*["']?([\w-]+)/iu.exec(
					new TextDecoder().decode(bytes.subarray(0, 2048)),
				)?.[1]
			: undefined)
	try {
		return new TextDecoder(said ?? "utf8").decode(bytes)
	} catch {
		// letters nobody knows
		return new TextDecoder().decode(bytes)
	}
}

/** So many in a minute, and past it a refusal in words. */
const allowed = (most: number) => {
	let taken: ReadonlyArray<number> = []
	return Effect.gen(function* () {
		const now = yield* Clock.currentTimeMillis
		taken = taken.filter((at) => at > now - MINUTE)
		if (taken.length >= most) {
			return yield* refused(429, "That is a lot of pages in a minute. Try again in a minute.")
		}
		taken = [...taken, now]
	})
}

/** Each sheet of a page, by its address, with those it names inside it; and how many were not read. */
const sheetsFrom = Effect.fnUntraced(function* (named: ReadonlyArray<string>) {
	const read = new Map<string, { readonly css: string; readonly base: string }>()
	const asked = new Set<string>()
	let left = SHEETS_BYTES
	let unread = 0
	let next = named
	for (let deep = 0; deep < SHEETS_DEEP && next.length > 0; deep += 1) {
		const now = next.filter((address) => !asked.has(address))
		const some = now.slice(0, SHEETS_MOST - asked.size)
		unread += now.length - some.length
		some.forEach((address) => asked.add(address))
		const found = yield* Effect.forEach(
			some,
			(address) =>
				Effect.match(
					Effect.suspend(() => bytesAt(address, Math.max(0, Math.min(left, SHEET_BYTES)))),
					{
						onSuccess: ({ bytes, url, headers }) => {
							left -= bytes.length
							const css = wordsOf(bytes, headers)
							read.set(address, { css, base: url.href })
							return importsIn(css, url.href)
						},
						onFailure: () => {
							unread += 1
							return []
						},
					},
				),
			{ concurrency: 6 },
		)
		next = [...new Set(found.flat())]
	}
	return { unread, sheets: sheetsWhole(named, read, 2 * SHEETS_BYTES) }
})

const pageAt = (address: string) =>
	Effect.gen(function* () {
		const { bytes, url, headers } = yield* Effect.mapError(
			bytesAt(address, PAGE_BYTES, "20 seconds"),
			({ why }) => refused(400, `That page couldn't be read: ${why}.`),
		)
		const type = Option.getOrElse(Headers.get(headers, "content-type"), () => "").trim()
		if (type !== "" && !HTML.test(type)) {
			return yield* refused(400, "That address isn't a web page.")
		}
		const html = drawnOnly(wordsOf(bytes, headers, true))
		const base = baseOf(html, url.href)
		const { sheets, unread } = yield* sheetsFrom(sheetsNamed(html, base))
		return { html: withSheets(html, base, sheets), base, unread } satisfies WebPage
	}).pipe(
		Effect.timeoutOrElse({
			duration: PAGE_WITHIN,
			orElse: () => refused(400, "That page took too long to read."),
		}),
	)

/** Whether a file is an SVG drawing: the first element of it is one. */
const isDrawing = (bytes: Uint8Array): boolean =>
	/^[^<]*(?:<[?!][^>]*>[^<]*)*<svg[\s>]/iu.test(new TextDecoder().decode(bytes.subarray(0, 2048)))

const pictureAt = (address: string) =>
	Effect.gen(function* () {
		const { bytes } = yield* Effect.mapError(bytesAt(address, BROUGHT_BYTES), ({ why }) =>
			refused(400, `That picture couldn't be read: ${why}.`),
		)
		const kind = kindOfBytes(bytes, "picture") ?? (isDrawing(bytes) ? "image/svg+xml" : undefined)
		return kind === undefined
			? yield* refused(400, "That isn't a PNG, JPEG, GIF, WebP, AVIF or SVG picture.")
			: { bytes, kind }
	})

/** Pages of the web and their pictures, within what a workspace may ask in a minute, whoever asks. */
export const makeWebPages = () => {
	const pages = allowed(PAGES)
	const pictures = allowed(PICTURES)
	return {
		page: (address: string) => Effect.andThen(pages, pageAt(address)),
		picture: (address: string) => Effect.andThen(pictures, pictureAt(address)),
	}
}
export type WebPages = ReturnType<typeof makeWebPages>

export const makeWebPageRoutes = (board: Pick<Board, "bots">, web: WebPages) => {
	/** What a member asks of an address. */
	const answering = <R>(
		read: (address: string) => Effect.Effect<HttpServerResponse.HttpServerResponse, Answered, R>,
	) =>
		Effect.gen(function* () {
			const request = yield* HttpServerRequest
			// only a member's page is answered: this is no way to the web for anyone else
			yield* memberCalling(board)
			const { url } = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(WebAsked)),
				() => refused(400, "That isn't an address."),
			)
			return yield* read(url)
		}).pipe(
			Effect.catchTag("Answered", ({ message, status }) =>
				Effect.succeed(HttpServerResponse.jsonUnsafe({ error: message }, { status })),
			),
			answeringFault("web page: a read failed", "kira couldn't read that."),
		)
	const routes = Layer.merge(
		HttpRouter.add(
			"POST",
			WEB_PAGE_PATH,
			answering((url) => Effect.map(web.page(url), (page) => HttpServerResponse.jsonUnsafe(page))),
		),
		HttpRouter.add(
			"POST",
			WEB_PICTURE_PATH,
			answering((url) =>
				Effect.map(web.picture(url), ({ bytes, kind }) =>
					HttpServerResponse.uint8Array(bytes, {
						contentType: kind,
						headers: {
							"cache-control": "no-store",
							"x-content-type-options": "nosniff",
							// another site's file: were it ever opened as a page, it could do nothing here
							"content-security-policy": "default-src 'none'; sandbox",
						},
					}),
				),
			),
		),
	)

	/** Answers these routes, or None when the path is neither. */
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}

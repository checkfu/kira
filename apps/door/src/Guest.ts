import { GUEST_HEADER, GUEST_ROUTE, GuestPage } from "@kira/wire/LinksApi"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

/**
 * A page for someone with a link and no sign-in. It is all the door serves of a workspace to a
 * stranger, so the page can do nothing but be looked at: it has an origin of its own that holds no
 * sign-in, loads only this link's files, and runs only the script its kind of page brings.
 */

/** What every answer to a guest says: kept nowhere, listed nowhere, and its address told to nobody. */
const GUEST_HEADERS = {
	"Cache-Control": "no-store",
	"Referrer-Policy": "no-referrer",
	"X-Content-Type-Options": "nosniff",
	"X-Robots-Tag": "noindex, nofollow, noarchive",
}

/** The page has an origin of its own, so a font, or its own page, is read only where its site says so. */
const ANY_ORIGIN = { "Access-Control-Allow-Origin": "*" }

const escaped = (words: string) =>
	words
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")

/** A text's hash: a content policy names the one script it lets run by it. */
const hashOf = async (text: string) =>
	btoa(
		String.fromCharCode(
			...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))),
		),
	)

const shell = async (
	{ title, body, style, script }: GuestPage,
	/** where this link opens: its files are under it, and nothing else is */
	link: string,
	status = 200,
) => {
	const files = `${link}/files/`
	const runs = script === null ? undefined : await hashOf(script)
	const mark = await hashOf(JSON.stringify([title, body, style, script]))
	const policy = [
		"default-src 'none'",
		`img-src data: ${files}`,
		`font-src ${files}`,
		"style-src 'unsafe-inline'",
		// its script may ask only whether the page it is on has changed
		...(runs === undefined ? [] : [`script-src 'sha256-${runs}'`, `connect-src ${link}`]),
		"base-uri 'none'",
		"form-action 'none'",
		"frame-ancestors 'none'",
		`sandbox${runs === undefined ? "" : " allow-scripts"}`,
	].join("; ")
	return new Response(
		`<!doctype html><html lang="en" data-mark="${mark}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${escaped(title)}</title><style>${style.replaceAll("</", String.raw`<\/`)}</style></head><body>${body}${script === null ? "" : `<script>${script}</script>`}</body></html>`,
		{
			status,
			headers: {
				...GUEST_HEADERS,
				"Content-Type": "text/html; charset=utf-8",
				"Content-Security-Policy": policy,
				"X-Frame-Options": "DENY",
				ETag: mark,
				...ANY_ORIGIN,
				"Access-Control-Expose-Headers": "ETag",
			},
		},
	)
}

/** The same words for a link turned off, one past its end and one never made: which it was is not said. */
const NOTHING: GuestPage = {
	title: "kira",
	body: "<main><h1>This link doesn’t open anything</h1><p>It may have been turned off, or it may be past its end. Ask whoever sent it for a new one.</p></main>",
	style:
		"body{margin:0;font:16px/1.5 ui-sans-serif,system-ui,sans-serif;color-scheme:light dark;background:light-dark(#fafafa,#09090b);color:light-dark(#18181b,#fafafa)}main{max-width:32rem;margin:20vh auto 0;padding:0 24px}h1{font-size:20px}",
	script: null,
}

const pageRead = Schema.decodeUnknownOption(Schema.fromJsonString(GuestPage))

/** Answers a guest: the page a link opens, or a file that page shows. */
export const guest = async (
	request: Request,
	asked: { readonly secret: string; readonly file: string | null },
	server: { readonly fetch: (request: Request) => Promise<Response> },
): Promise<Response> => {
	// an open page asks for its own headers, to see whether it has changed
	const asking = request.method === "HEAD" && asked.file === null
	if (request.method !== "GET" && !asking) {
		return new Response("This link is only for looking.", { status: 405, headers: GUEST_HEADERS })
	}
	const { origin } = new URL(request.url)
	const link = `${origin}/s/${asked.secret}`
	// nothing of the guest's own request goes on: only which link, and which file
	const answer = await server.fetch(
		new Request(
			`https://kira.internal${GUEST_ROUTE}${asked.file === null ? "" : `/files/${asked.file}`}`,
			{ headers: { [GUEST_HEADER]: asked.secret } },
		),
	)
	if (asked.file !== null) {
		return answer.ok
			? new Response(answer.body, {
					headers: {
						...GUEST_HEADERS,
						"Content-Type": answer.headers.get("content-type") ?? "application/octet-stream",
						"Content-Security-Policy": "default-src 'none'; sandbox",
						...ANY_ORIGIN,
					},
				})
			: new Response("Not Found", { status: 404, headers: GUEST_HEADERS })
	}
	const page = answer.ok ? pageRead(await answer.text()) : Option.none()
	const shown = Option.isSome(page)
		? await shell(page.value, link)
		: await shell(NOTHING, link, 404)
	return asking ? new Response(null, shown) : shown
}

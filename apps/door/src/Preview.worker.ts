import { dropClaims } from "@kira/board/ScreensDoor"
import { ENTER_PATH, labelIn, PREVIEW_HEADER } from "@kira/board/PreviewNames"
import { PREVIEW_COOKIE } from "@kira/wire/DataLine"
import { lookedTooOften } from "./Limits.ts"
import type { Limiters } from "./Limits.ts"

/**
 * The running apps of sessions, shown on other devices: a Worker of its own on a domain of its own,
 * outside the sign-in in front of the screens. It passes everything to the server, which lets in only
 * who came from kira's page (apps/server/src/Previews.ts), and serves nothing itself.
 *
 * An app is code nobody here has read. Its address is another site than kira's, so it is never near a
 * sign-in; what is mended below is only what would keep it from working inside kira's page.
 */

export interface Env extends Limiters {
	readonly KIRA: { readonly fetch: (request: Request) => Promise<Response> }
	/** The app worker's origin, the one page that may frame what is shown here. */
	readonly APP_URL: string
	readonly PREVIEW_DOMAIN: string
}

/**
 * A cookie of the app's, as a browser keeps it inside another site's page: for this one address alone,
 * and apart for each page it is shown in. The one that lets its reader in is not the app's to set.
 */
const cookieOf = (cookie: string): string | undefined => {
	const [pair = "", ...rest] = cookie.split(";").map((each) => each.trim())
	// by its name as a browser reads it, which drops the spaces around it
	if (pair.split("=")[0]?.trim() === PREVIEW_COOKIE) {
		return undefined
	}
	const kept = rest.filter((each) => !/^(?:domain|samesite|secure|partitioned)(?:=|$)/iu.test(each))
	return [pair, ...kept, "Secure", "SameSite=None", "Partitioned"].join("; ")
}

/** The app's answer, framed by kira's page and by no other, whatever the app says of frames. */
const shown = (answer: Response, by: string, path: string): Response => {
	const made = new Response(answer.body, answer)
	const policy = answer.headers.get("content-security-policy")
	made.headers.delete("x-frame-options")
	made.headers.delete("content-security-policy")
	if (policy !== null) {
		// policies said in more than one header come as one, a comma between them
		for (const each of policy.split(",")) {
			const rest = each.split(";").filter((rule) => !/^\s*frame-ancestors\b/iu.test(rule))
			if (rest.join("").trim() !== "") {
				made.headers.append("content-security-policy", rest.join(";").trim())
			}
		}
	}
	made.headers.append("content-security-policy", `frame-ancestors ${by}`)
	made.headers.set("x-robots-tag", "noindex")
	if (path !== ENTER_PATH) {
		made.headers.delete("set-cookie")
		for (const cookie of answer.headers.getSetCookie()) {
			const own = cookieOf(cookie)
			if (own !== undefined) {
				made.headers.append("set-cookie", own)
			}
		}
	}
	return made
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url)
		const label = labelIn(url.hostname, env.PREVIEW_DOMAIN)
		if (label === undefined) {
			return new Response("Not Found", { status: 404 })
		}
		if (await lookedTooOften(request, env)) {
			return new Response("Too many requests. Try again in a minute.", { status: 429 })
		}
		const asked = new Request(request)
		dropClaims(asked.headers)
		asked.headers.set(PREVIEW_HEADER, label)
		const answer = await env.KIRA.fetch(asked)
		// a socket's answer is not a page, and its headers cannot be rewritten
		return answer.status === 101 ? answer : shown(answer, new URL(env.APP_URL).origin, url.pathname)
	},
}

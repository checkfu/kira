import type { ResolveGiven } from "./ResolveHtml.ts"
import { resolveHtml } from "./ResolveHtml.ts"
import { cleaned, CUT, isBare, webDocument } from "./WebPageLaid.ts"

/**
 * What a page of the server's own browser runs to lay out a page of another site: the same as a
 * person's browser does when they bring one in (apps/app/src/design/StyledPage.ts). The site's page
 * is in a frame that runs nothing, in a page that may fetch nothing. `bun tools/webPageScript.ts`
 * makes it one script the server holds as text (apps/server/src/WebPageRun.ts).
 */

/** What it is given, as JSON in the element `#asked`. */
export interface LayAsked {
	readonly html: string
	readonly base: string
	readonly width: number
	/** pictures as data, by their addresses */
	readonly pictures: ReadonlyArray<readonly [string, string]>
	readonly given: ResolveGiven
}

const HEIGHT = 900

const isAsked = (told: unknown): told is LayAsked =>
	typeof told === "object" && told !== null && "html" in told

const laid = async () => {
	const asked: unknown = JSON.parse(document.querySelector("#asked")?.textContent ?? "")
	if (!isAsked(asked)) {
		return { _tag: "Unread" }
	}
	const { page, cut } = webDocument(asked.html)
	if (isBare(page)) {
		return { _tag: "Bare" }
	}
	const frame = document.createElement("iframe")
	frame.setAttribute("sandbox", "allow-same-origin")
	frame.style.cssText = `border:0;width:${asked.width}px;height:${HEIGHT}px;color-scheme:light`
	const loaded = new Promise((resolve) => {
		frame.addEventListener("load", resolve, { once: true })
	})
	frame.srcdoc = cleaned(page, new Map(), new Map(asked.pictures), asked.base)
	document.body.append(frame)
	await loaded
	const inside = frame.contentDocument
	if (inside === null) {
		return { _tag: "Unread" }
	}
	const name = inside.title.trim() || new URL(asked.base).hostname
	const { html, left } = resolveHtml(inside, { ...asked.given, name })
	return {
		_tag: "Laid",
		// a picture is said by its address again: the server has its bytes
		html: asked.pictures.reduce(
			(all, [address, data]) => all.replaceAll(data, () => address.replaceAll("&", "&amp;")),
			html,
		),
		left: cut ? [...left, CUT] : left,
	}
}

const said = await laid().catch(() => ({ _tag: "Unread" }))
document.body.replaceChildren()
document.head.replaceChildren()
const bytes = new TextEncoder().encode(JSON.stringify(said))
let letters = ""
for (let at = 0; at < bytes.length; at += 8192) {
	letters += String.fromCodePoint(...bytes.subarray(at, at + 8192))
}
document.documentElement.setAttribute("data-look", btoa(letters))

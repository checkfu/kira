/**
 * The screens door's two defences against another site acting through a
 * person's browser. Both are plain rules over a request, so the worker that
 * serves the screens applies them and a test checks them.
 */

/** No page of Kira's is shown inside another site's page: a yes is never clicked through a frame. */
export const FRAME_HEADERS = {
	"Content-Security-Policy": "frame-ancestors 'none'",
	"X-Frame-Options": "DENY",
} as const

/**
 * Whether a request was sent by another site's page. A browser says where a
 * request came from, and a page cannot change what it says: `Sec-Fetch-Site`
 * on every request, `Origin` on every command and socket. A request that
 * says nothing (an old browser reading, a script with no page) passes the
 * read; a command must say it came from Kira's own page.
 */
export const fromAnotherSite = (request: {
	readonly method: string
	readonly url: string
	readonly origin: string | null
	readonly site: string | null
	/** asks to open a socket */
	readonly upgrade: boolean
}): boolean => {
	if (request.site !== null && request.site !== "same-origin" && request.site !== "none") {
		return true
	}
	if (request.origin !== null) {
		return request.origin !== new URL(request.url).origin
	}
	// no word of where it came from: only a plain read passes
	const reads = request.method === "GET" || request.method === "HEAD"
	return !(reads && !request.upgrade) && request.site === null
}

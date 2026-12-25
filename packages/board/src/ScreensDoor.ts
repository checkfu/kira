/**
 * The screens door's two defences against another site acting through a
 * person's browser. Both are plain rules over a request, so the worker that
 * serves the screens applies them and a test checks them.
 */

/**
 * The one script written in the page itself (apps/app/index.html), by its hash: it is what tells a
 * person that the app's files did not come, so it cannot be a file that may not come either.
 */
export const BOOT_SCRIPT = "sha256-bQNT0SJwUFbQU7SQwYHQk7mKPvW5oazsMBo3aFGDFFY="

/** What a frame in a page of kira's may load. */
const FRAMED = "'self' https: http://localhost:* http://127.0.0.1:*"

/**
 * What a page of kira's may run, load and talk to, should something in it ever be taken for markup:
 * scripts only from kira's own files, and nothing sent but to kira. The one address beside it is the
 * code host's public API, which a new project asks whether a repository is there (RepoCheck.ts).
 * Styles may be inline, since a layer's or a picked color is one; a picture may
 * come from any https address, since one written into a doc or a message is shown once its reader
 * presses for it (the app's Elsewhere.ts): what keeps it from loading by itself is that, not this.
 */
const CONTENT_POLICY = [
	"default-src 'self'",
	`script-src 'self' '${BOOT_SCRIPT}'`,
	"style-src 'self' 'unsafe-inline'",
	"img-src 'self' data: blob: https:",
	"media-src 'self' blob: https:",
	"font-src 'self' data:",
	"connect-src 'self' data: blob: https://api.github.com",
	"object-src 'none'",
	"base-uri 'none'",
	// GitHub is sent the app a member makes there, by a form of theirs
	"form-action 'self' https://github.com",
	`frame-src ${FRAMED}`,
].join("; ")

/**
 * What every page and answer of the app says of itself.
 *
 * No page of kira's is shown inside another site's page: a yes is never clicked through a frame.
 * And a frame in kira's page loads only kira's own address or an https one (the agents' live view, a
 * doc's embedded page, its PDF), or the reader's own computer (the app a coding session runs there):
 * never http from anywhere else, data: or blob:. A design's present mode is a document of
 * its own text (srcdoc), which no frame rule applies to.
 */
export const PAGE_HEADERS = {
	"Content-Security-Policy": `frame-ancestors 'none'; frame-src ${FRAMED}`,
	// told of and not yet refused, for one release: then it is the policy itself
	"Content-Security-Policy-Report-Only": CONTENT_POLICY,
	"X-Frame-Options": "DENY",
	"X-Content-Type-Options": "nosniff",
	// a site that a page links to or shows a picture of is not told which page
	"Referrer-Policy": "same-origin",
} as const

/**
 * The same headers as Cloudflare's `_headers` file says them, for every path: a page or a file is
 * served without the worker, which would otherwise have to run for each only to add these.
 */
export const PAGE_HEADERS_FILE = [
	"/*",
	...Object.entries(PAGE_HEADERS).map(([name, value]) => `  ${name}: ${value}`),
].join("\n")

/**
 * Whether a request was sent by another site's page. A browser says where a
 * request came from, and a page cannot change what it says: `Sec-Fetch-Site`
 * on every request, `Origin` on every command and socket. A request that
 * says nothing (an old browser reading, a script with no page) passes the
 * read; a command must say it came from kira's own page.
 */
/** Where the code host's webhook comes in: signed, never from a page. See the server's GitHubHook.ts. */
export const GITHUB_HOOK_PATH = "/api/code/github"

/**
 * Where a person comes back to kira from an app's own sign-in page, with a code: a link from another site's
 * page, so a browser says it is cross-site. The server takes it only from the person whose sign-in it is,
 * and only with the state that sign-in began with, so a read of this path alone is let through here.
 */
export const SIGN_IN_RETURN_PATH = "/api/connections/oauth/callback"

/**
 * Where GitHub sends a member back with a code for the app they made there: from another site's page, as
 * above, and taken only from the member who left for it, with the word they left with.
 */
export const GITHUB_RETURN_PATH = "/api/github/return"
/** Where GitHub sends a person who signed in there as themselves. */
export const GITHUB_SIGNED_IN_PATH = "/api/github/signed-in"
/** Where someone signs out, to sign in as somebody else: a page of the browser's own, not a call. */
export const SIGN_OUT_PATH = "/api/sign-out"
const RETURNS = new Set([SIGN_IN_RETURN_PATH, GITHUB_RETURN_PATH, GITHUB_SIGNED_IN_PATH])

export const fromAnotherSite = (request: {
	readonly method: string
	readonly url: string
	readonly origin: string | null
	readonly site: string | null
	/** asks to open a socket */
	readonly upgrade: boolean
}): boolean => {
	if (
		(request.method === "GET" || request.method === "HEAD") &&
		!request.upgrade &&
		RETURNS.has(new URL(request.url).pathname)
	) {
		return false
	}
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

/** Every header kira's own workers use to tell each other who is calling starts with this. */
export const CLAIM_PREFIX = "x-kira-"

/**
 * Takes off every header that claims to say who is calling. The two workers
 * anyone can reach do this to each request before anything else, then set
 * what their own gate found. It goes by the prefix, not by a list, so a
 * header added later is never forgotten here.
 */
export const dropClaims = (headers: {
	readonly keys: () => Iterable<string>
	readonly delete: (name: string) => void
}): void => {
	// the names are read first: a list is not changed while it is walked
	const claims = Array.from(headers.keys()).filter((name) =>
		name.toLowerCase().startsWith(CLAIM_PREFIX),
	)
	for (const name of claims) {
		headers.delete(name)
	}
}

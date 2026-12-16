/**
 * The screens door's two defences against another site acting through a
 * person's browser. Both are plain rules over a request, so the worker that
 * serves the screens applies them and a test checks them.
 */

/**
 * No page of Kira's is shown inside another site's page: a yes is never clicked through a frame.
 * And a frame in Kira's page loads only Kira's own address or an https one (the agents' live view, a
 * doc's embedded page, its PDF): never http, data: or blob:. A design's present mode is a document of
 * its own text (srcdoc), which no frame rule applies to.
 */
export const FRAME_HEADERS = {
	"Content-Security-Policy": "frame-ancestors 'none'; frame-src 'self' https:",
	"X-Frame-Options": "DENY",
} as const

/**
 * The same headers as Cloudflare's `_headers` file says them, for every path: a page or a file is
 * served without the worker, which would otherwise have to run for each only to add these.
 */
export const FRAME_HEADERS_FILE = [
	"/*",
	...Object.entries(FRAME_HEADERS).map(([name, value]) => `  ${name}: ${value}`),
].join("\n")

/**
 * Whether a request was sent by another site's page. A browser says where a
 * request came from, and a page cannot change what it says: `Sec-Fetch-Site`
 * on every request, `Origin` on every command and socket. A request that
 * says nothing (an old browser reading, a script with no page) passes the
 * read; a command must say it came from Kira's own page.
 */
/** Where the code host's webhook comes in: signed, never from a page. See the server's GitHubHook.ts. */
export const GITHUB_HOOK_PATH = "/api/code/github"

/**
 * Where a person comes back to Kira from an app's own sign-in page, with a code: a link from another site's
 * page, so a browser says it is cross-site. The server takes it only from the person whose sign-in it is,
 * and only with the state that sign-in began with, so a read of this path alone is let through here.
 */
export const SIGN_IN_RETURN_PATH = "/api/connections/oauth/callback"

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
		new URL(request.url).pathname === SIGN_IN_RETURN_PATH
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

const ADDRESS = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/u
const DOMAIN = /^@[^\s@,]+\.[^\s@,]+$/u

/**
 * Who the sign-in in front of the screens lets through: the owner, and
 * whoever the deployment's KIRA_ALLOW names, as addresses and `@domain`s
 * separated by commas. It only opens the way to the screens. Whether someone
 * is in the workspace is the board's to say: a person nobody invited is let
 * through here and told so there. An entry that is neither an address nor a
 * domain stops the deploy, so a typing mistake never lets in the wrong people.
 */
export const signInRules = (
	owner: string,
	allow: string,
): ReadonlyArray<{ readonly email: string } | { readonly emailDomain: string }> => {
	const entries = allow
		.split(",")
		.map((entry) => entry.trim().toLowerCase())
		.filter((entry) => entry !== "")
	const wrong = entries.find((entry) => !ADDRESS.test(entry) && !DOMAIN.test(entry))
	if (wrong !== undefined) {
		throw new Error(`KIRA_ALLOW: "${wrong}" is neither an address nor a domain like @example.com.`)
	}
	const emails = new Set([
		owner.trim().toLowerCase(),
		...entries.filter((entry) => ADDRESS.test(entry)),
	])
	const domains = new Set(entries.flatMap((entry) => (DOMAIN.test(entry) ? [entry.slice(1)] : [])))
	return [
		...[...emails].map((email) => ({ email })),
		...[...domains].map((emailDomain) => ({ emailDomain })),
	]
}

/** Every header Kira's own workers use to tell each other who is calling starts with this. */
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

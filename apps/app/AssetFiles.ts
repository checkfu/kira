// The app's built files. The build names each with a hash of what is in it, so a file under
// /assets never changes: a browser may keep it a year. The asset layer answers a path it has no
// file for with the index page, so that a deep link opens the app; for a file under /assets that
// would be a page kept in a script's place, so there it is a plain 404 that is kept nowhere.

/** Where the build writes its hashed files. */
export const ASSETS_PATH = "/assets/"

/** What a file that is there is told: kept a year, never asked about again. */
export const IMMUTABLE = "public, max-age=31536000, immutable"

const NO_FILE = "No such file.\n"

/** Whether the asset layer's answer is the app's own page, which it gives to a path it has no file for. */
const isIndexPage = (answered: Response) =>
	(answered.headers.get("content-type") ?? "").toLowerCase().includes("text/html")

/**
 * What to answer for a request, given what the asset layer answered. Under /assets: a file is kept
 * a year, and anything else (the index page, a 404, a failure) is a 404 no cache keeps. Elsewhere
 * it is the asset layer's own answer, so a page is as fresh as the release that serves it.
 */
export const assetAnswer = (path: string, answered: Response): Response => {
	if (!path.startsWith(ASSETS_PATH)) {
		return answered
	}
	// a 304 says a file's tag still holds: it is a file that is there
	if ((!answered.ok && answered.status !== 304) || isIndexPage(answered)) {
		return new Response(NO_FILE, {
			status: 404,
			headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
		})
	}
	const file = new Response(answered.body, answered)
	file.headers.set("cache-control", IMMUTABLE)
	return file
}

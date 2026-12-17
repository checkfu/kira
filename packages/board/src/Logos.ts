// An app's logo is asked of kira's own address, by the app's domain: where, and which domains are
// asked for. Pure; the stateless worker in front of the board fetches and keeps the picture
// (apps/app/LogoProxy.ts), and the board's server only says whether the caller is a member.

/** Where a logo is asked: the domain follows. */
export const LOGO_PATH = "/api/logo/"

/** Where the worker asks the board's server whether the caller may ask for logos at all. */
export const LOGO_GATE_PATH = "/api/logo-gate"

/** Names no site on the public web has: this machine's, and those of a network of one's own. */
const NOT_PUBLIC = /(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp)$/u

// letters, digits and dashes, two labels or more, an alphabetic ending: never a bare address (every
// label a number would fail the ending), a path, or a bad escape
const DOMAIN =
	/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,63}$/u

/** The domain a logo may be asked for, or none: only a name on the public web is. */
export const logoDomain = (text: string): string | undefined =>
	DOMAIN.test(text) && !NOT_PUBLIC.test(text) ? text : undefined

/** The domain a request's path asks a logo of, read as the path says it, or none. */
export const domainInPath = (path: string): string | undefined => {
	if (!path.startsWith(LOGO_PATH)) {
		return undefined
	}
	try {
		return logoDomain(decodeURIComponent(path.slice(LOGO_PATH.length)))
	} catch {
		// a bad escape names no domain
		return undefined
	}
}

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

// a host's name as a browser would write it: labels of letters, digits and dashes, dotted; not a
// bare address, a path or an escape
const HOST =
	/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/u

/** The domain a logo may be fetched for, or none: only a name on the public web is. */
export const logoDomain = (text: string): string | undefined =>
	DOMAIN.test(text) && !NOT_PUBLIC.test(text) ? text : undefined

/**
 * What a request's path asks a logo of: a name on the public web, whose site is read; a host's
 * name that is not on the public web, answered with a tile and never fetched, so a page that
 * names such an app shows its initials and never a broken picture; or no host's name at all.
 */
export type LogoAsked =
	| { readonly _tag: "Public"; readonly domain: string }
	| { readonly _tag: "Named"; readonly name: string }
	| { readonly _tag: "None" }

/** The domain a request's path asks a logo of, read as the path says it. */
export const askedInPath = (path: string): LogoAsked => {
	if (!path.startsWith(LOGO_PATH)) {
		return { _tag: "None" }
	}
	let text: string
	try {
		text = decodeURIComponent(path.slice(LOGO_PATH.length))
	} catch {
		// a bad escape names no host
		return { _tag: "None" }
	}
	const domain = logoDomain(text)
	if (domain !== undefined) {
		return { _tag: "Public", domain }
	}
	return HOST.test(text) && !/^[0-9.]+$/u.test(text)
		? { _tag: "Named", name: text }
		: { _tag: "None" }
}

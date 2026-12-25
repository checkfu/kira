import { nextAt } from "./NextAt.ts"

/** The most a text kept from outside holds, in bytes. */
export const SAMPLE_BYTES = 4096

/** Header lines whose value is a secret. */
const SECRET_HEADER =
	/^(\s*(?:authorization|cookie|set-cookie|x-api-key|proxy-authorization)\s*:).*$/gimu
/** A named value that is a secret: `token=…`, `api_key=…`, `password=…`. */
const SECRET_PAIR =
	/\b((?:access_|api_|refresh_|client_)?(?:token|key|secret|password|passwd|pwd|apikey))=[^\s&"'<>]+/giu

/** A text cut to at most `bytes` bytes of UTF-8, never in the middle of a character. */
const cutTo = (text: string, bytes: number) => {
	const encoder = new TextEncoder()
	if (encoder.encode(text).length <= bytes) {
		return text
	}
	let cut = Math.min(text.length, bytes)
	while (cut > 0 && encoder.encode(text.slice(0, cut)).length > bytes) {
		cut -= 1
	}
	return text.slice(0, cut)
}

/**
 * A text with anything secret or personal taken out, before it is ever kept: query strings,
 * secret headers' values, bearer and basic credentials, `token=` and its kin, emails, signed
 * tokens, known key shapes, and any run of 32 or more key-like characters. A sample's message and
 * its text both go through it, and are cut to 4 KB.
 */
export const scrubbed = (text: string): string =>
	cutTo(
		text
			.slice(0, SAMPLE_BYTES * 4)
			.replaceAll(/(https?:\/\/[^\s?#"'<>]+)[?#][^\s"'<>]*/giu, "$1?…")
			.replaceAll(SECRET_HEADER, "$1 …")
			.replaceAll(/\b(bearer|basic|token)\s+[\w.~+/=-]+/giu, "$1 …")
			.replaceAll(SECRET_PAIR, "$1=…")
			.replaceAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gu, "…")
			.replaceAll(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/gu, "…")
			.replaceAll(/\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|xox[abp])[-_][\w-]{8,}/giu, "…")
			.replaceAll(/[\w+/-]{32,}={0,2}/gu, "…"),
		SAMPLE_BYTES,
	)

/** A sign-in inside an address: https://name:password@host. */
const SIGN_IN = /(https?:\/\/)[^\s/@:"<>]+:[^\s/@"<>]+@/giu
/** A person's address; not the "git@" a repository's address begins with. */
const ADDRESS = /(?<![\w.+-])(?!git@)[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gu
/** What a key looks like in words a person wrote: narrower than `scrubbed`, which may take too much. */
const KEYS: ReadonlyArray<RegExp> = [
	/\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|glpat|xapp|xox[abp])[-_][\w-]{8,}/giu,
	/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/giu,
	// twenty letters and digits together, both among them: no word, date or path is
	/(?<![A-Za-z0-9])(?=[A-Za-z]*\d)(?=\d*[A-Za-z])[A-Za-z0-9]{20,}={0,2}/gu,
]

/** A signed token, or only its first part: that is taken with it, so it is looked through once. */
const SIGNED = /\beyJ[\w-]+(\.[\w-]+\.[\w-]+)?/gu

/** What closes the words around a value: it is theirs, and not the end of a key. */
const CLOSERS = new Set("\"'`)]}>*,;.")

/** A key's value put as "…", with what closes the words it stands in left after it. */
const valueHidden = (value: string): string => {
	let end = value.length
	while (end > 0 && CLOSERS.has(value.charAt(end - 1))) {
		end -= 1
	}
	return end === 0 ? "…" : `…${value.slice(end)}`
}

/** Words with the value of each `token: …` and its kin put as "…", where a digit is in the value. */
const withoutNamed = (text: string): string => {
	const named = /\b(?:token|key|secret|password|passwd|pwd|apikey)\s*:\s*(?=\S{6})/giu
	const digitAt = nextAt(text, /\d/gu)
	const spaceAt = nextAt(text, /\s/gu)
	const kept: Array<string> = []
	let at = 0
	while (named.exec(text) !== null) {
		const value = named.lastIndex
		const end = Math.min(spaceAt(value), text.length)
		if (digitAt(value) < end) {
			kept.push(text.slice(at, value), valueHidden(text.slice(value, end)))
			at = end
			named.lastIndex = end
		}
	}
	return `${kept.join("")}${text.slice(at)}`
}

/** Words with what was secret put as "…", and whether any were a key, or a person's address. */
interface Unkeyed {
	readonly text: string
	readonly keys: boolean
	readonly addresses: boolean
}

/**
 * A person's own words with each address of a person's and each thing that looks like a key put as
 * "…", and whether there were any: what leaves the workspace in a file. Never longer than it was.
 */
export const withoutKeys = (text: string): Unkeyed => {
	const signedOut = withoutNamed(
		text
			.replaceAll(SIGN_IN, "$1…@")
			.replaceAll(/\b(bearer|basic)\s+(?=\S*\d)[\w.~+/=-]{8,}/giu, "$1 …")
			.replaceAll(
				SECRET_PAIR,
				(pair, name: string) => `${name}=${valueHidden(pair.slice(name.length + 1))}`,
			),
	).replaceAll(SIGNED, (found, rest?: string) => (rest === undefined ? found : "…"))
	const unkeyed = KEYS.reduce((left, key) => left.replaceAll(key, "…"), signedOut)
	const unaddressed = unkeyed.replaceAll(ADDRESS, "…")
	return { text: unaddressed, keys: unkeyed !== text, addresses: unaddressed !== unkeyed }
}

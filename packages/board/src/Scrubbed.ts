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

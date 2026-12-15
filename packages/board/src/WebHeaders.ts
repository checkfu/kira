import { Schema } from "effect"

// The headers a web request step sends: what they may be, which of them carry a credential, and
// how they are shown. A saved automation is read by everyone here and kept in backups, so a
// credential typed into one is refused before it is saved, and one filled in at run time is shown
// only as ‹secret›.

/** The most headers one request carries. */
export const HEADERS_MOST = 20

/** A header's name, as HTTP and Checkfu take it. */
export const HeaderName = Schema.String.check(
	Schema.isPattern(/^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/u),
)
/** A header's value: one line. */
export const HeaderValue = Schema.String.check(
	Schema.isMaxLength(4000),
	Schema.isPattern(/^[^\r\n\0]*$/u),
)
const isHeaderName = Schema.is(HeaderName)
// keyed by any text and checked after: a record keyed by the name itself drops one that isn't a name
// without a word, and the request would go out without it
export const WebHeaders = Schema.Record(Schema.String, HeaderValue).check(
	Schema.isMaxProperties(HEADERS_MOST),
	Schema.makeFilter(
		(headers) =>
			Object.keys(headers).every(isHeaderName) ||
			"a header's name is letters, digits and dashes, with no spaces or colon",
	),
)
export type WebHeaders = typeof WebHeaders.Type

/** What is shown in place of a secret, wherever one would be read. */
export const SECRET_SHOWN = "‹secret›"

/** A header that carries a credential, by its name. */
export const SECRET_HEADER =
	/^(authorization|proxy-authorization|cookie|set-cookie)$|token|secret|password|api[-_]?key|auth[-_]?key|access[-_]?key/iu

/** A filled-in value read from a secret, a credential or a connection, by its path. */
export const SECRET_PATH = /secret|credential|connection|vault|token|password|api_?key/iu

/** Each `{{…}}` in a text. */
const FILLED = /\{\{([^}]*)\}\}/gu
/** What may stand beside a filled-in credential: the name of the way it signs in. */
const SCHEME = /^(?:(?:bearer|basic|token|apikey|api-key|bot|key)\s+)?$/iu

/**
 * Whether a header's value is a credential written out: its name says it carries one, and the value
 * holds more than what is filled in at run time and the word before it ("Bearer {{…}}").
 */
export const writtenOut = (name: string, value: string): boolean => {
	if (!SECRET_HEADER.test(name) || value.trim() === "") {
		return false
	}
	const rest = value.replaceAll(FILLED, "")
	return rest === value || !SCHEME.test(rest.trimStart())
}

/** Why a header with a credential written out in it is refused. */
export const writtenOutWords = (name: string): string =>
	`The ${name} header carries a secret, and everyone here can read a saved automation. Save it under Secrets and write {{secrets.ITS_NAME}} in its place.`

/** The first header, of all a definition's requests, with a credential written out in it. */
export const credentialWritten = (
	steps: Readonly<
		Record<string, { readonly kind: string; readonly headers?: WebHeaders | undefined }>
	>,
): { readonly step: string; readonly header: string } | undefined => {
	for (const [step, { headers }] of Object.entries(steps)) {
		const found = Object.entries(headers ?? {}).find(([name, value]) => writtenOut(name, value))
		if (found !== undefined) {
			return { step, header: found[0] }
		}
	}
	return undefined
}

/** Whether a header's value is never shown: its name, or what fills it in, says it is a credential. */
export const hiddenHeader = (name: string, value: string): boolean =>
	SECRET_HEADER.test(name) ||
	[...value.matchAll(FILLED)].some(([, path]) => SECRET_PATH.test(path ?? ""))

/** A request as a person reads it: its line, its headers with any credential hidden, its body. */
export const requestWords = (step: {
	readonly method: string
	readonly url: string
	readonly headers?: WebHeaders | undefined
	readonly body?: string | undefined
}): string =>
	[
		[
			`${step.method} ${step.url}`,
			...Object.entries(step.headers ?? {}).map(
				([name, value]) => `${name}: ${hiddenHeader(name, value) ? SECRET_SHOWN : value}`,
			),
		].join("\n"),
		...(step.body === undefined ? [] : [step.body]),
	].join("\n\n")

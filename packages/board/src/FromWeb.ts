/**
 * Pictures and fonts an agent names by a web address. A design loads nothing from other sites,
 * so the server reads each one once and keeps it as a file of the design's; what the board is
 * given names that file. Pure: which addresses a command names, which of them may be read, what
 * the bytes are, and the same command with the files in their place.
 */
import { beginsAsPdf, PDF } from "./Files.ts"
import { isStoredFile } from "./StoredFile.ts"

/** The most of them one call brings in, and the most bytes of one. */
export const BROUGHT = 20
export const BROUGHT_BYTES = 10 * 1024 * 1024
/** The most bytes of the one file an agent attaches to an issue, a project, a doc or a message. */
export const ATTACHED_BYTES = 5 * 1024 * 1024
/** How long an address is when an answer quotes it. */
const QUOTED = 120

/** Names no site on the web has: a machine's own, and those of a network of one's own. */
const NOT_PUBLIC =
	/(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp|arpa|test|invalid)$/iu

/**
 * An address the server may read: https, at its usual port, of a named host on the web, with no
 * sign-in in it. Never a bare number: a network's own machines are named so. An app a person
 * connects may answer at a port of its own.
 */
export const webAddress = (
	text: string,
	{ anyPort = false }: { readonly anyPort?: boolean } = {},
): URL | undefined => {
	if (!URL.canParse(text)) {
		return undefined
	}
	const url = new URL(text)
	const host = url.hostname.replace(/\.$/u, "")
	return url.protocol === "https:" &&
		(anyPort || url.port === "") &&
		url.username === "" &&
		url.password === "" &&
		host.includes(".") &&
		// the parser writes every form of an IPv4 address as four numbers, and an IPv6 in brackets
		!/^[0-9.]+$/u.test(host) &&
		!host.startsWith("[") &&
		!NOT_PUBLIC.test(host)
		? url
		: undefined
}

/** What bytes may be brought in as. */
export type Wanted = "picture" | "font"

const starts = (bytes: Uint8Array, at: number, text: string): boolean =>
	Array.from(text).every((letter, index) => bytes[at + index] === letter.codePointAt(0))

/** The kind a file's own first bytes say it is, whatever it was sent as; none when it is neither. */
export const kindOfBytes = (bytes: Uint8Array, wanted: Wanted): string | undefined =>
	wanted === "picture"
		? starts(bytes, 1, "PNG\r\n") && bytes[0] === 0x89
			? "image/png"
			: bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
				? "image/jpeg"
				: starts(bytes, 0, "GIF8")
					? "image/gif"
					: starts(bytes, 0, "RIFF") && starts(bytes, 8, "WEBP")
						? "image/webp"
						: starts(bytes, 4, "ftypavif") || starts(bytes, 4, "ftypavis")
							? "image/avif"
							: undefined
		: starts(bytes, 0, "wOF2")
			? "font/woff2"
			: starts(bytes, 0, "wOFF")
				? "font/woff"
				: starts(bytes, 0, "OTTO")
					? "font/otf"
					: starts(bytes, 0, "true") || starts(bytes, 0, "\u0000\u0001\u0000\u0000")
						? "font/ttf"
						: undefined

/**
 * The kind an attached file's own first bytes say it is: a PNG, JPEG, GIF or WebP picture, a PDF
 * (which begins as one; it is shown only at its own PDF address, which serves nothing else), or
 * text (valid UTF-8 with no NUL, as a log or a note is). Nothing else: not an SVG or a page, which
 * can hold script. Never what the file was called or sent as.
 */
export const kindOfAttached = (bytes: Uint8Array): string | undefined => {
	const picture = kindOfBytes(bytes, "picture")
	if (picture !== undefined) {
		return picture === "image/avif" ? undefined : picture
	}
	if (beginsAsPdf(bytes)) {
		return PDF
	}
	if (bytes.length === 0 || bytes.includes(0)) {
		return undefined
	}
	try {
		new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)
		return "text/plain"
	} catch {
		return undefined
	}
}

/** What an attached file is called when the agent names none: its address's last part, or its kind's. */
export const attachedName = (name: string | undefined, fallback: string): string => {
	const given = name?.trim() ?? ""
	return given === "" ? fallback : given.slice(0, 200)
}

/** A file's name from its address: the last part of its path, or its kind's when that says nothing. */
export const nameOf = (url: URL, kind: string): string => {
	const last = url.pathname.split("/").at(-1) ?? ""
	return last === "" ? kind.replace("/", ".") : last.slice(0, 200)
}

const TAG = /<[a-z][^<>]*>/giu
const SRC = /(\ssrc\s*=\s*)(?:"([^"]*)"|'([^']*)')/giu
const ONE_SRC = new RegExp(SRC.source, "iu")
// Gone through once, whatever an agent sends: an address in quotes ends at the next quote and no
// later one, and one without has a letter at least, or the spaces about it could be split anywhere.
const IN_STYLE =
	/url\(\s*(?:"([^"]*)"|'([^']*)'|&quot;((?:(?!&quot;).)*)&quot;|([^"'()\s]+))\s*\)/giu

/**
 * The same HTML with each picture's address given by `of`: an img's src, and any `url()` in a
 * tag. One it has none for is left as it was, for the canvas to leave out; words are never read.
 */
const addressed = (html: string, of: (address: string) => string | undefined): string =>
	html.replaceAll(TAG, (tag) => {
		const styled = tag.replaceAll(
			IN_STYLE,
			(whole: string, a?: string, b?: string, c?: string, d?: string) => {
				const found = of(plain(a ?? b ?? c ?? d ?? ""))
				return found === undefined ? whole : `url(&quot;${found}&quot;)`
			},
		)
		return /^<img\b/iu.test(tag)
			? styled.replaceAll(SRC, (whole: string, before: string, a?: string, b?: string) => {
					const found = of(plain(a ?? b ?? ""))
					return found === undefined ? whole : `${before}"${found}"`
				})
			: styled
	})

/** An address as it is, out of an attribute. */
const plain = (text: string): string => text.replaceAll("&amp;", "&").trim()

/** The addresses HTML names pictures by that are no file's yet, each once, in order. */
export const picturesIn = (html: string): ReadonlyArray<string> => {
	const found = new Set<string>()
	addressed(html, (address) => {
		// a # names a part of the same drawing, not a picture
		if (address !== "" && !address.startsWith("#") && !isStoredFile(address)) {
			found.add(address)
		}
		return undefined
	})
	return [...found]
}

/** HTML with the files read for its addresses in their place. */
export const withFiles = (html: string, files: ReadonlyMap<string, string>): string =>
	files.size === 0 ? html : addressed(html, (address) => files.get(address))

const SAID = /\s(?:style|data-name)\s*=\s*(?:"[^"]*"|'[^']*')/giu
/** HTML with each image that is a drawing, by its address, as the drawing's own markup in its place. */
export const withDrawings = (html: string, drawings: ReadonlyMap<string, string>): string =>
	html.replaceAll(TAG, (tag) => {
		const [, , double, single] = /^<img\b/iu.test(tag) ? (tag.match(ONE_SRC) ?? []) : []
		const drawing = drawings.get(plain(double ?? single ?? ""))
		return drawing === undefined
			? tag
			: `<div data-kind="vector"${(tag.match(SAID) ?? []).join("")}>${drawing}</div>`
	})

/** An address as an answer quotes it. */
export const quoted = (address: string): string =>
	address.length > QUOTED ? `${address.slice(0, QUOTED)}…` : address

/** Why each address an agent gave was not brought in, by the address. */
export type Unread = ReadonlyMap<string, string>

/** The pictures left out of what was drawn, and why; empty when every one was brought in. */
export const leftOut = (html: string, unread: Unread | undefined): string => {
	const left = picturesIn(html).map(
		(address) => `${quoted(address)} (${unread?.get(address) ?? "it was not read"})`,
	)
	return left.length === 0 ? "" : ` Pictures left out: ${left.join("; ")}.`
}

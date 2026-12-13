import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { AppRoute } from "./routes.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// Words that name an issue by its key, such as KIR-12, become links to it. Only the workspace's own
// prefix counts, so "COVID-19" or "ISO-8601" stay text. A web address, and a link written as
// [words](address), become links too: to a page here when the address starts with one slash, and in
// a new tab when it is on the web. Any other address stays text.

const styles = stylex.create({
	key: {
		color: color.fg,
		fontWeight: 500,
		textDecoration: { default: "underline dotted", ":hover": "underline" },
	},
	// as a description's links read
	link: {
		color: color.fg,
		textDecoration: "underline",
		textUnderlineOffset: 2,
		overflowWrap: "anywhere",
	},
})

const escaped = (prefix: string) => prefix.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)

/** The text split into plain runs and the issue keys in it, in order. */
export const keyRuns = (
	text: string,
	prefix: string,
): ReadonlyArray<{ readonly text: string; readonly key: boolean }> => {
	const pattern = new RegExp(`(?<![\\p{L}\\p{N}-])${escaped(prefix)}-\\d+(?![\\p{L}\\p{N}])`, "gu")
	const runs: Array<{ readonly text: string; readonly key: boolean }> = []
	let at = 0
	for (const match of text.matchAll(pattern)) {
		if (match.index > at) {
			runs.push({ text: text.slice(at, match.index), key: false })
		}
		runs.push({ text: match[0], key: true })
		at = match.index + match[0].length
	}
	if (at < text.length) {
		runs.push({ text: text.slice(at), key: false })
	}
	return runs
}

/** The text, with each issue key in it a link to that issue. */
export const withKeyLinks = <M>(h: Html.H<M>, text: string, prefix: string) =>
	keyRuns(text, prefix).map((run) =>
		run.key
			? h.a
					.attrs({
						href: AppRoute.print(AppRoute.IssueByKey({ params: { key: run.text } })),
						...sx(styles.key),
					})
					.children(run.text)
			: run.text,
	)

/** A run of text: words, or a link with what it shows and where it goes. */
export type LinkRun =
	| { readonly _tag: "Words"; readonly text: string }
	| {
			readonly _tag: "Link"
			readonly text: string
			readonly href: string
			readonly outside: boolean
	  }

// [words](address), or an address on its own; the address is a page here or on the web
const LINKS = /\[([^\]\n]+)\]\(((?:https?:\/\/|\/(?!\/))[^\s)]*)\)|https?:\/\/[^\s<>]+/giu
// what a sentence puts after an address is not part of it
const TRAILING = /[.,;:!?'")\]]+$/u

/** The text split into words and the links in it, in order. */
export const linkRuns = (text: string): ReadonlyArray<LinkRun> => {
	const runs: Array<LinkRun> = []
	let at = 0
	const words = (until: number) => {
		if (until > at) {
			runs.push({ _tag: "Words", text: text.slice(at, until) })
		}
	}
	for (const match of text.matchAll(LINKS)) {
		const [whole, label, target] = match
		if (label !== undefined && target !== undefined) {
			words(match.index)
			runs.push({ _tag: "Link", text: label, href: target, outside: target.startsWith("http") })
			at = match.index + whole.length
			continue
		}
		const address = whole.replace(TRAILING, "")
		words(match.index)
		runs.push({ _tag: "Link", text: address, href: address, outside: true })
		at = match.index + address.length
	}
	words(text.length)
	return runs
}

/** The text, with each link and issue key in it a link. */
export const withLinks = <M>(h: Html.H<M>, text: string, prefix: string) =>
	linkRuns(text).flatMap((run) =>
		run._tag === "Words"
			? withKeyLinks(h, run.text, prefix)
			: [
					h.a
						.attrs({
							href: run.href,
							...(run.outside ? { target: "_blank", rel: "noopener noreferrer" } : {}),
							...sx(styles.link),
						})
						.children(run.text),
				],
	)

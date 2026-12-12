import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { AppRoute } from "./routes.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// Words that name an issue by its key, such as KIR-12, become links to it. Only the workspace's own
// prefix counts, so "COVID-19" or "ISO-8601" stay text.

const styles = stylex.create({
	key: {
		color: color.fg,
		fontWeight: 500,
		textDecoration: { default: "underline dotted", ":hover": "underline" },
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

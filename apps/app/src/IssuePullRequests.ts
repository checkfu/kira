import type { PullRequest } from "@kira/board/PullRequests"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { quiet } from "./QuietRow.ts"
import { text } from "./text.stylex.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// The pull requests that say they fix an issue, as the code host told of them:
// each a link out to it. Their titles are the code host's words, from outside,
// and say so. With none it is not there.

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 2 },
	heading: { margin: 0, marginBlockEnd: 4, fontSize: text.base, fontWeight: 500, color: color.fg },
	list: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	row: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		height: 28,
		marginInline: -8,
		paddingInline: 8,
		borderRadius: 6,
		color: color.fg,
		fontSize: text.base,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	number: { flexShrink: 0, color: color.muted, fontVariantNumeric: "tabular-nums" },
	title: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	state: { marginInlineStart: "auto", flexShrink: 0, color: color.muted },
})

/** How a pull request stands, in a word. */
export const pullRequestWords = (state: PullRequest["state"]): string =>
	state === "merged" ? "merged" : state === "closed" ? "closed" : "open"

/** How its checks stand, in words: "checks failing"; nothing before the code host told of one. */
export const checksWords = (pull: PullRequest): string | undefined =>
	pull.checks === null ? undefined : `checks ${pull.checks.state}`

/** A pull request and its checks, as a row or a chip says them: "open, checks passing". */
export const pullStanding = (pull: PullRequest): string =>
	[pullRequestWords(pull.state), checksWords(pull)].filter((part) => part !== undefined).join(", ")

/** One pull request as a link out to the code host: its number, its title (outside words), how it stands. */
export const PullRequestRow = <M>(h: Html.H<M>, pull: PullRequest) =>
	h.a
		.attrs({
			href: pull.url,
			target: "_blank",
			rel: "noopener noreferrer",
			title: `${pull.repo}#${pull.number}, on GitHub. Its title is GitHub's words.`,
			"data-outside": "",
			...sx(styles.row),
		})
		.children(
			FrameIcon(h, "branch"),
			h.span.attrs(sx(styles.number)).children(`#${pull.number}`),
			h.span.attrs(sx(styles.title)).children(pull.title || "Pull request"),
			h.span.attrs(sx(styles.state)).children(pullStanding(pull)),
		)

export const IssuePullRequests = <M>(h: Html.H<M>, pulls: ReadonlyArray<PullRequest>) =>
	pulls.length === 0
		? h.span.attrs({ hidden: "" })
		: h.section
				.attrs({ "aria-label": "Pull requests", ...sx(styles.root, quiet.full) })
				.children(
					h.h3.attrs(sx(styles.heading)).children("Pull requests"),
					h.ul
						.attrs(sx(styles.list))
						.children(pulls.map((pull) => h.li.key(pull.id).children(PullRequestRow(h, pull)))),
				)

/** The checks on a pull request's head, each a link to where the code host shows it. Their names are its words. */
export const PullRequestChecks = <M>(h: Html.H<M>, pull: PullRequest) =>
	pull.checks === null
		? undefined
		: h.section.attrs({ "aria-label": `Checks on #${pull.number}`, ...sx(styles.root) }).children(
				h.h3.attrs(sx(styles.heading)).children(`Checks on #${pull.number}, ${pull.checks.state}`),
				h.ul.attrs(sx(styles.list)).children(
					pull.checks.runs.map((run) =>
						h.li.key(run.name).children(
							h[run.url === null ? "span" : "a"]
								.attrs({
									...(run.url === null
										? {}
										: { href: run.url, target: "_blank", rel: "noopener noreferrer" }),
									"data-outside": "",
									...sx(styles.row),
								})
								.children(
									FrameIcon(
										h,
										run.state === "passed" ? "check" : run.state === "failed" ? "alert" : "clock",
									),
									h.span.attrs(sx(styles.title)).children(run.name),
									h.span.attrs(sx(styles.state)).children(run.state),
								),
						),
					),
				),
			)

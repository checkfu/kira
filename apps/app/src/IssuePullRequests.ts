import type { PullRequest } from "@kira/board/PullRequests"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { quiet, quietList } from "./QuietRow.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// The pull requests that say they fix an issue, as the code host told of them:
// each a link out to it. Their titles are the code host's words, from outside,
// and say so. With none it is not there.

const styles = stylex.create({
	number: { flexShrink: 0, color: color.muted, fontVariantNumeric: "tabular-nums" },
})

/** How a pull request stands, in a word. */
const pullRequestWords = (state: PullRequest["state"]): string =>
	state === "merged" ? "merged" : state === "closed" ? "closed" : "open"

/** How its checks stand, in words: "checks failing"; nothing before the code host told of one. */
const checksWords = (pull: PullRequest): string | undefined =>
	pull.checks === null ? undefined : `checks ${pull.checks.state}`

/** A pull request and its checks, as a row or a chip says them: "open, checks passing". */
export const pullStanding = (pull: PullRequest): string =>
	[pullRequestWords(pull.state), checksWords(pull)].filter((part) => part !== undefined).join(", ")

/** One pull request as a link out to the code host: its number, its title (outside words), how it stands. */
const PullRequestRow = <M>(h: Html.H<M>, pull: PullRequest) =>
	h.a
		.attrs({
			href: pull.url,
			target: "_blank",
			rel: "noopener noreferrer",
			title: `${pull.repo}#${pull.number}, on GitHub. Its title is GitHub's words.`,
			"data-outside": "",
			...sx(quietList.row),
		})
		.children(
			FrameIcon(h, "branch"),
			h.span.attrs(sx(styles.number)).children(`#${pull.number}`),
			h.span.attrs(sx(quietList.title)).children(pull.title || "Pull request"),
			h.span.attrs(sx(quietList.state)).children(pullStanding(pull)),
		)

export const IssuePullRequests = <M>(h: Html.H<M>, pulls: ReadonlyArray<PullRequest>) =>
	pulls.length === 0
		? h.span.attrs({ hidden: "" })
		: h.section
				.attrs({ "aria-label": "Pull requests", ...sx(quietList.root, quiet.full) })
				.children(
					h.h3.attrs(sx(quietList.heading)).children("Pull requests"),
					h.ul
						.attrs(sx(quietList.list))
						.children(pulls.map((pull) => h.li.key(pull.id).children(PullRequestRow(h, pull)))),
				)

/** A pull request by its number, with its repository's name where `beside` it are others elsewhere. */
export const pullName = (pull: PullRequest, beside: ReadonlyArray<PullRequest>): string =>
	beside.some(({ repo }) => repo !== pull.repo)
		? `${pull.repo.split("/").at(-1) ?? pull.repo} #${pull.number}`
		: `#${pull.number}`

/** The checks on a pull request's head, each a link to where the code host shows it. Their names are its words. */
export const PullRequestChecks = <M>(
	h: Html.H<M>,
	pull: PullRequest,
	/** those it is shown with */
	beside: ReadonlyArray<PullRequest> = [],
) =>
	pull.checks === null
		? undefined
		: h.section
				.key(`checks:${pull.id}`)
				.attrs({ "aria-label": `Checks on ${pullName(pull, beside)}`, ...sx(quietList.root) })
				.children(
					h.h3
						.attrs(sx(quietList.heading))
						.children(`Checks on ${pullName(pull, beside)}, ${pull.checks.state}`),
					h.ul.attrs(sx(quietList.list)).children(
						pull.checks.runs.map((run) =>
							h.li.key(run.name).children(
								h[run.url === null ? "span" : "a"]
									.attrs({
										...(run.url === null
											? {}
											: { href: run.url, target: "_blank", rel: "noopener noreferrer" }),
										"data-outside": "",
										...sx(quietList.row),
									})
									.children(
										FrameIcon(
											h,
											run.state === "passed" ? "check" : run.state === "failed" ? "alert" : "clock",
										),
										h.span.attrs(sx(quietList.title)).children(run.name),
										h.span.attrs(sx(quietList.state)).children(run.state),
									),
							),
						),
					),
				)

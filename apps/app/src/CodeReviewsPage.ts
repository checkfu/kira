import * as stylex from "@stylexjs/stylex"
import { keptDrawn } from "./Drawn.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import type { Review } from "@kira/board/PullRequests"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { issueKey } from "./Issue.ts"
import { PullRequestRow } from "./IssuePullRequests.ts"
import { CodeReviews, GetMe, readFailed } from "./Kira.ts"
import { prefixShown } from "./kira/Selectors.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { quietList } from "./QuietRow.ts"
import { codeHref, issueHref } from "./routes.ts"
import { FrameIcon, Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { ButtonLink } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// Reviews: the open pull requests on the workspace's repositories, what waits on a person. Each
// is a link out to the code host, where it is reviewed and merged; under it, the issues it says
// it fixes, each a link to the issue. Grouped by repository, newest first. Nothing changes here.

const styles = stylex.create({
	// the page header's create action, as the issue list's "New issue" (IssuesPage.ts)
	newSession: {
		color: { default: color.muted, ":hover": color.fg },
		fontSize: font.base,
		fontWeight: 500,
		gap: 6,
	},
	// room at each side, as Code's other pages have: without it a row ran from one edge of a phone
	// to past the other
	column: {
		paddingBlock: space.xl,
		paddingInline: space.xl,
		display: "flex",
		flexDirection: "column",
		gap: space.xl,
	},
	fixes: {
		display: "flex",
		flexWrap: "wrap",
		gap: 8,
		margin: 0,
		paddingInlineStart: 30,
		paddingBlockEnd: 4,
		fontSize: font.meta,
		color: color.muted,
	},
	issue: {
		color: color.muted,
		textDecoration: { default: "none", ":hover": "underline" },
	},
})

/** The reviews grouped by repository, each group in the order given. */
export const byRepository = (reviews: ReadonlyArray<Review>) => {
	const groups = new Map<string, Array<Review>>()
	for (const review of reviews) {
		groups.set(review.pullRequest.repo, [...(groups.get(review.pullRequest.repo) ?? []), review])
	}
	return [...groups]
}

export const CodeReviewsPage = Html.component({
	name: "CodeReviewsPage",
	reads: { locale: localeSource },
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		reviews: { query: CodeReviews, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	head: () => [Head.title("Reviews")],
	view: keptDrawn((h) => {
		const prefix = prefixShown(h.queries.me)
		const reviews = Option.getOrElse(
			Option.map(AsyncResult.value(h.queries.reviews), (answer) => answer.open),
			() => [],
		)
		const failed = readFailed(h.queries.reviews)
		return Page(
			h,
			{
				trail: [{ label: "Reviews" }],
				// a session starts at Code's home, whose field takes the caret
				actions: ButtonLink(h, codeHref(), {
					size: "sm",
					emphasis: "ghost",
					style: styles.newSession,
				}).children(FrameIcon(h, "plus"), "New session"),
			},
			PageColumn(
				h,
				{ style: styles.column },
				failed
					? NotLoaded(h, { key: "not-loaded", props: { what: "the reviews" } })
					: AsyncResult.isSuccess(h.queries.reviews) && reviews.length === 0
						? EmptyState(h, {
								title: "Nothing waits on a review",
								art: "review",
								density: "comfortable",
								// a whole page's empty sits where every page's does
								placement: "page",
								hint: "A pull request on a project's repository shows here while it is open, with its checks, once GitHub tells Kira of it. That takes a webhook on the repository: the README says how to add one.",
							})
						: byRepository(reviews).map(([repo, group]) =>
								h.section
									.key(repo)
									.attrs({ "aria-label": repo, ...sx(quietList.root) })
									.children(
										h.h2.attrs(sx(quietList.heading)).children(repo),
										h.ul.attrs(sx(quietList.list)).children(
											group.map(({ pullRequest, fixes }) =>
												h.li.key(pullRequest.id).children(
													PullRequestRow(h, pullRequest),
													fixes.length > 0 &&
														h.p
															.attrs({
																"aria-label": `Fixes ${fixes.map((issue) => issueKey(prefix, issue)).join(", ")}`,
																...sx(styles.fixes),
															})
															.children(
																"Fixes",
																fixes.map((issue) =>
																	h.a
																		.key(issue.id)
																		.attrs({
																			href: issueHref(prefix, issue),
																			title: issue.title,
																			...sx(styles.issue),
																		})
																		.children(issueKey(prefix, issue)),
																),
															),
												),
											),
										),
									),
							),
			),
		)
	}),
})

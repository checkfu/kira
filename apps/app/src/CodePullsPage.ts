import * as stylex from "@stylexjs/stylex"
import type { PullListed } from "@kira/board/PullRequests"
import { Option, Schema } from "effect"
import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { ago } from "./Dates.ts"
import { keptDrawn } from "./Drawn.ts"
import { GitHubConnectionOf } from "./GitHubConnection.ts"
import { issueKey } from "./Issue.ts"
import { GetMe, prefixShown, PullsOpen, readFailed } from "./Kira.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { nowOf, nowSource } from "./Now.ts"
import { REVIEWED } from "./PullWords.ts"
import { quietList } from "./QuietRow.ts"
import {
	AppRoute,
	codePullHref,
	codeSessionHref,
	issueHref,
	pullHref,
	PullsShown,
} from "./routes.ts"
import { FrameIcon, Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { PillRow } from "./ui/uicontext/components/PillRow.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, density, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// Every open pull request on the projects' repositories, the last changed first: how its checks
// stand, the session it is from, the issues it fixes, and a way to start a session on it.

const styles = stylex.create({
	column: {
		paddingBlock: space.lg,
		paddingInline: space.xl,
		display: "flex",
		flexDirection: "column",
		gap: space.lg,
	},
	row: {
		display: "flex",
		alignItems: "center",
		flexWrap: "wrap",
		columnGap: space.lg,
		rowGap: space.xs,
		paddingBlock: space.sm,
	},
	words: { flexGrow: 1, flexBasis: 280, minWidth: 0 },
	title: {
		display: "flex",
		alignItems: "center",
		// a finger gets 44px to tap
		minBlockSize: { default: 24, "@media (pointer: coarse)": density.control },
		overflowWrap: "anywhere",
		color: color.fg,
		fontSize: font.base,
		fontWeight: 500,
		lineHeight: 1.45,
		textDecoration: { default: "none", ":hover": "underline" },
	},
	about: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: space.md,
		margin: 0,
		fontSize: font.meta,
		lineHeight: 1.6,
		color: color.muted,
		overflowWrap: "anywhere",
	},
	link: {
		display: "inline-flex",
		alignItems: "center",
		// a finger gets 44px to tap
		minBlockSize: { default: 24, "@media (pointer: coarse)": density.control },
		color: { default: color.muted, ":hover": color.fg },
		textUnderlineOffset: "2px",
	},
	checks: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		fontSize: font.sm,
		color: color.muted,
	},
	failing: { color: color.danger },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	noteLink: { color: color.fg, textUnderlineOffset: "2px" },
})

const CHECKS = {
	passing: { icon: "check", words: "Checks passing" },
	failing: { icon: "alert", words: "Checks failing" },
	running: { icon: "clock", words: "Checks running" },
} as const

const EMPTY = {
	open: "No pull request is open",
	mine: "None of the open pull requests is yours",
	failing: "No open pull request has failing checks",
	review: "No open pull request waits for a review",
} as const satisfies Record<PullsShown, string>

/** One from a session of theirs, or that they opened on GitHub under the name they signed in with. */
const isMine = (pull: PullListed, email: string | undefined, login: string | null): boolean =>
	(email !== undefined && pull.from?.owner === email) ||
	(login !== null && pull.author?.toLowerCase() === login.toLowerCase())

const Filters = Html.ref("CodePulls.filters", "div")
const backToFilters = HtmlCommand.focus(Filters, () => Component.noop)

const CodePullsMessage = UiSchema.TaggedEnum({
	Chose: { show: PullsShown },
	Older: { cursor: Schema.String },
	Newer: {},
})

export const CodePullsPage = Html.component({
	name: "CodePullsPage",
	reads: { looking: lookingSource, locale: localeSource, now: nowSource },
	/** which of them, read from the address */
	props: Schema.Struct({ show: PullsShown }),
	model: Schema.Struct({ pages: Schema.Array(Schema.String) }),
	message: CodePullsMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		pulls: {
			query: PullsOpen,
			args: ({ model }) => {
				const after = model.pages.at(-1)
				return { payload: after === undefined ? undefined : { after } }
			},
		},
		// who they are on GitHub, which only "Mine" goes by
		github: {
			query: GitHubConnectionOf,
			args: ({ props }) => (props.show === "mine" ? {} : undefined),
		},
	},
}).make({
	init: () => ({ pages: [] }),
	update: {
		Older: ($, { cursor }) => $.evolve({ pages: [...$.model.pages, cursor] }).run(backToFilters),
		Newer: ($) => $.evolve({ pages: $.model.pages.slice(0, -1) }).run(backToFilters),
		Chose: ($, { show }) =>
			$.evolve({ pages: [] }).run(
				Router.replace(
					AppRoute,
					AppRoute.CodePulls({ search: show === "open" ? {} : { show } }),
				).pipe(Command.asNoop),
			),
	},
	head: () => [Head.title("Pull requests")],
	view: keptDrawn((h, model) => {
		const { show } = h.props
		const prefix = prefixShown(h.queries.me)
		const now = nowOf(h)
		const email = Option.getOrUndefined(stillOpen(h.queries.me))?.email
		const connection = Option.getOrUndefined(stillOpen(h.queries.github))
		const read = Option.getOrUndefined(stillOpen(h.queries.pulls))
		const all = read?.open ?? []
		const paged = model.pages.length > 0 || read?.more === true
		const pulls = all.filter(
			(pull) =>
				show === "open" ||
				(show === "failing"
					? pull.pullRequest.checks?.state === "failing"
					: show === "review"
						? pull.review === null
						: isMine(pull, email, connection?.you ?? null)),
		)
		const row = ({
			pullRequest: pull,
			author,
			changedAt,
			from,
			fixes,
			startsIn,
			review,
		}: PullListed) =>
			h.li
				.key(pull.id)
				.attrs(sx(styles.row))
				.children(
					h.div.attrs(sx(styles.words)).children(
						h.a
							.attrs({
								href: pullHref(pull.repo, pull.number),
								"data-outside": "",
								...sx(styles.title),
							})
							.children(pull.title || "Pull request"),
						h.p.attrs(sx(styles.about)).children(
							h.span.children(`${pull.repo}#${pull.number}`),
							author !== null && h.span.attrs({ "data-outside": "" }).children(`by ${author}`),
							h.span.children(ago(changedAt, now)),
							review !== null && h.span.children(REVIEWED[review]),
							from !== null &&
								h.a
									.attrs({
										href: codeSessionHref(from.id),
										"aria-label": `Session: ${from.title}`,
										...sx(styles.link),
									})
									.children(from.title),
							fixes.map((issue) =>
								h.a
									.key(issue.id)
									.attrs({
										href: issueHref(prefix, issue),
										title: issue.title,
										...sx(styles.link),
									})
									.children(`Fixes ${issueKey(prefix, issue)}`),
							),
						),
					),
					pull.checks !== null &&
						h.span
							.attrs(sx(styles.checks, pull.checks.state === "failing" && styles.failing))
							.children(
								FrameIcon(h, CHECKS[pull.checks.state].icon, 14),
								CHECKS[pull.checks.state].words,
							),
					!lookingOf(h) &&
						startsIn !== null &&
						ButtonLink(h, codePullHref(startsIn, pull.number), { size: "sm" })
							.attrs({ "aria-label": `Work on this, #${pull.number}` })
							.children("Work on this"),
				)
		return Page(
			h,
			{ trail: [{ label: "Pull requests" }] },
			PageColumn(
				h,
				{ style: styles.column },
				h.div
					.ref(Filters)
					.attrs({ tabindex: "-1" })
					.children(
						PillRow(h, {
							key: "show",
							label: "Which pull requests",
							value: show,
							options: [
								{ value: "open", label: "All open" },
								{ value: "mine", label: "Mine" },
								{ value: "failing", label: "Failing checks" },
								{ value: "review", label: "Waiting for review" },
							],
							onChange: (value) =>
								CodePullsMessage.Chose({
									show: Schema.is(PullsShown)(value) ? value : "open",
								}),
						}),
					),
				readFailed(h.queries.pulls)
					? NotLoaded(h, { key: "not-loaded", props: { what: "the pull requests" } })
					: read !== undefined && pulls.length === 0
						? EmptyState(h, {
								title: paged ? "No matching pull requests on this page" : EMPTY[show],
								density: "comfortable",
								placement: "page",
								...(read.seen === 0
									? {
											hint: "The pull requests on your projects' repositories show here once GitHub is connected.",
											actions: ButtonLink(
												h,
												AppRoute.SettingsSection.href({ params: { section: "github" } }),
												{ size: "sm" },
											).children("GitHub settings"),
										}
									: show === "mine"
										? { hint: "Those from your coding sessions show here while they are open." }
										: {}),
							})
						: h.ul
								.attrs({ "aria-label": "Pull requests", ...sx(quietList.list) })
								.children(pulls.map((pull) => row(pull))),
				show === "mine" &&
					connection?.you === null &&
					connection.app !== null &&
					h.p.attrs(sx(styles.note)).children(
						"These are from your sessions. To see the ones you opened yourself too, ",
						h.a
							.attrs({
								href: AppRoute.SettingsSection.href({ params: { section: "github" } }),
								...sx(styles.noteLink),
							})
							.children("sign in to GitHub"),
						".",
					),
				paged &&
					h.div
						.attrs({ role: "group", "aria-label": "Pull request pages", ...sx(styles.row) })
						.children(
							model.pages.length > 0 &&
								Button(h, { size: "sm", emphasis: "outline" })
									.on("click", CodePullsMessage.Newer())
									.children("Newer pull requests"),
							read?.cursor !== undefined &&
								Button(h, { size: "sm", emphasis: "outline" })
									.on("click", CodePullsMessage.Older({ cursor: read.cursor }))
									.children("Older pull requests"),
						),
				read?.more === true &&
					read.cursor === undefined &&
					h.p
						.attrs(sx(styles.note))
						.children(`Only the ${all.length} that changed last are looked at. More are open.`),
			),
		)
	}),
})

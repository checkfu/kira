import type { PullListed } from "@kira/board/PullRequests"
import { checksSentence, setSentence } from "@kira/board/PullMerge"
import type { PullNow } from "@kira/board/PullMerge"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { ago } from "./Dates.ts"
import { keptDrawn } from "./Drawn.ts"
import { GitHubConnectionOf } from "./GitHubConnection.ts"
import { issueKey } from "./Issue.ts"
import { GetMe, prefixShown, PullOf, readFailed, refusedAs } from "./Kira.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { nowOf, nowSource } from "./Now.ts"
import { OutsideMark } from "./Outside.ts"
import { OfPull, PullAtHost } from "./PullAtHost.ts"
import { PullFiles } from "./PullFiles.ts"
import { PullMergeButton } from "./PullMergeButton.ts"
import { PullReview } from "./PullReview.ts"
import { PullReplies, PullTalk } from "./PullTalk.ts"
import { REVIEWED } from "./PullWords.ts"
import { quietList } from "./QuietRow.ts"
import {
	AppRoute,
	codeChangesHref,
	codePullHref,
	codePullsHref,
	codeSessionHref,
	issueHref,
} from "./routes.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { ButtonLink } from "./ui/uicontext/components/Button.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, density, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { unreadWords } from "./CodeRun.ts"
import { stillOpen } from "./StillOpen.ts"

// One pull request: what it is for, how its checks stand, the files it changes, and what was written
// on it, with the reader's own review and merge. kira keeps its title, its checks and the
// conversation; its description and its files are read from the code host each time.

const styles = stylex.create({
	column: {
		paddingBlock: space.lg,
		paddingInline: space.xl,
		display: "flex",
		flexDirection: "column",
		gap: space.xl,
	},
	head: { display: "flex", flexDirection: "column", gap: space.sm },
	title: { margin: 0, fontSize: font.lg, fontWeight: 600, overflowWrap: "anywhere" },
	about: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: space.md,
		margin: 0,
		fontSize: font.meta,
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
	actions: { display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: space.sm },
	body: { margin: 0, fontSize: font.base, whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	noteLink: { color: color.fg, textUnderlineOffset: "2px" },
	summary: {
		cursor: "pointer",
		minBlockSize: density.control,
		fontSize: font.sm,
		color: color.muted,
	},
	failed: { color: color.danger },
})

const STANDS = {
	open: "Open",
	draft: "Draft",
	closed: "Closed",
	merged: "Merged",
} as const satisfies Record<PullNow["stands"], string>

/** What moves when the code host tells of it: what is read from there is read again then. */
const changedIn = ({ pullRequest, changedAt }: PullListed): string =>
	[pullRequest.state, changedAt, pullRequest.checks?.state ?? ""].join()

export const PullPage = Html.component({
	name: "PullPage",
	reads: { looking: lookingSource, locale: localeSource, now: nowSource },
	props: OfPull,
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		pull: {
			query: PullOf,
			args: ({ props }) => ({ id: `${props.owner}/${props.name}#${props.number}` }),
		},
		host: {
			query: PullAtHost,
			args: ({ props, queries }) =>
				Option.getOrUndefined(
					Option.map(stillOpen(queries.pull), ({ pull }) => ({
						of: { owner: props.owner, name: props.name, number: props.number },
						changed: changedIn(pull),
					})),
				),
		},
		// who the reader is there: a review and a merge are theirs
		github: { query: GitHubConnectionOf, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	head: ($) => [
		Head.title(
			Option.match(stillOpen($.queries.pull), {
				onNone: () => "Pull request",
				onSome: ({ pull }) => pull.pullRequest.title || "Pull request",
			}),
		),
	],
	view: keptDrawn((h) => {
		if (refusedAs(h.queries.pull, "NotFound")) {
			return NoSuchPage(h, { key: "missing-pull", props: { what: "pull request" } })
		}
		const { owner, name, number } = h.props
		const of = { owner, name, number }
		const trail = [
			{ label: "Pull requests", href: codePullsHref() },
			{ label: `${owner}/${name}#${number}` },
		]
		const read = Option.getOrUndefined(stillOpen(h.queries.pull))
		if (read === undefined) {
			return Page(
				h,
				{ trail },
				PageColumn(
					h,
					{ style: styles.column },
					readFailed(h.queries.pull)
						? NotLoaded(h, { key: "not-loaded", props: { what: "the pull request", page: true } })
						: h.p.attrs({ role: "status", ...sx(styles.note) }).children("Loading…"),
				),
			)
		}
		const { pull, comments, method } = read
		const { pullRequest, author, changedAt, from, fixes, startsIn, review } = pull
		const prefix = prefixShown(h.queries.me)
		const host = Option.getOrUndefined(stillOpen(h.queries.host))
		const connection = Option.getOrUndefined(stillOpen(h.queries.github))
		const looking = lookingOf(h)
		const you = connection?.you ?? null
		const acts = !looking && you !== null
		const stands = host?.now.stands ?? pullRequest.state
		const checks = pullRequest.checks?.runs ?? []
		// as GitHub last told of them, until it is read, or where it can't be
		const standing = host?.now.checks ?? pullRequest.checks?.state

		const link = (href: string, words: string, label?: string) =>
			h.a
				.attrs({
					href,
					...(label === undefined ? {} : { "aria-label": label }),
					...sx(styles.link),
				})
				.children(words)

		const page = Page(
			h,
			{ trail, contained: true },
			PageColumn(
				h,
				{ style: styles.column },
				h.header.attrs(sx(styles.head)).children(
					h.h2
						.attrs({ "data-outside": "", ...sx(styles.title) })
						.children(pullRequest.title || "Pull request"),
					h.p.attrs(sx(styles.about)).children(
						h.span.children(STANDS[stands]),
						review !== null && h.span.children(REVIEWED[review]),
						author !== null && h.span.attrs({ "data-outside": "" }).children(`by ${author}`),
						h.span.children(ago(changedAt, nowOf(h))),
						from !== null && link(codeSessionHref(from.id), from.title, `Session: ${from.title}`),
						from !== null && link(codeChangesHref(from.id), "Its session's changes"),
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
						h.a
							.attrs({
								href: pullRequest.url,
								target: "_blank",
								rel: "noopener noreferrer",
								...sx(styles.link),
							})
							.children("Open it on GitHub"),
					),
					standing !== undefined &&
						h.p
							.attrs(sx(styles.note, standing === "failing" && styles.failed))
							.children(checksSentence(standing)),
					host?.now.later === "set" && h.p.attrs(sx(styles.note)).children(setSentence(host.now)),
					checks.length > 0 &&
						h.details.children(
							h.summary.attrs(sx(styles.summary)).children("Each check"),
							h.ul.attrs({ "data-outside": "", ...sx(quietList.list) }).children(
								checks.map((run) =>
									h.li
										.key(run.name)
										.attrs(sx(styles.about))
										.children(
											run.url === null
												? h.span.children(run.name)
												: h.a
														.attrs({
															href: run.url,
															target: "_blank",
															rel: "noopener noreferrer",
															...sx(styles.link),
														})
														.children(run.name),
											h.span.children(run.state),
										),
								),
							),
						),
					!looking &&
						stands !== "merged" &&
						stands !== "closed" &&
						h.div.attrs(sx(styles.actions)).children(
							acts &&
								stands === "open" &&
								host !== undefined &&
								PullMergeButton(h, {
									key: "merge",
									props: { of, url: pullRequest.url, method, set: host.now.later === "set" },
								}),
							startsIn !== null &&
								ButtonLink(h, codePullHref(startsIn, number), { size: "sm" }).children(
									"Work on this",
								),
						),
				),
				host !== undefined &&
					h.section
						.attrs({ "aria-label": "Description", ...sx(quietList.root) })
						.children(
							h.h2.attrs(sx(quietList.heading)).children("Description"),
							host.body.trim() === ""
								? h.p.attrs(sx(styles.note)).children("It has none.")
								: [
										h.p.attrs({ "data-outside": "", ...sx(styles.body) }).children(host.body),
										h.div.children(OutsideMark(h)),
									],
						),
				host !== undefined
					? PullFiles(h, {
							key: "files",
							props: {
								of,
								head: host.now.head,
								work: host.work,
								comments,
								replies: acts,
							},
						})
					: readFailed(h.queries.host)
						? InlineNotice(h, {
								tone: "danger",
								text: Option.getOrElse(
									Option.map(AsyncResult.error(h.queries.host), unreadWords),
									() => "Its files could not be read from GitHub.",
								),
							})
						: h.p.attrs({ role: "status", ...sx(styles.note) }).children("Reading it from GitHub…"),
				PullTalk(h, { key: "talk", props: { comments, on: null, replies: acts } }),
				acts &&
					host !== undefined &&
					PullReview(h, {
						key: "review",
						props: {
							of,
							head: host.now.head,
							own: author !== null && author.toLowerCase() === you.toLowerCase(),
						},
					}),
				!looking &&
					connection !== undefined &&
					you === null &&
					h.p.attrs(sx(styles.note)).children(
						"To review it or merge it here, ",
						h.a
							.attrs({
								href: AppRoute.SettingsSection.href({ params: { section: "github" } }),
								...sx(styles.noteLink),
							})
							.children(connection.app === null ? "connect GitHub" : "sign in to GitHub"),
						". It is posted there as you.",
					),
			),
		)
		return PullReplies(h, { key: "replies", props: of, view: () => page })
	}),
})

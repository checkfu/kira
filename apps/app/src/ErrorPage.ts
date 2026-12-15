import * as stylex from "@stylexjs/stylex"
import { keptDrawn } from "./Drawn.ts"
import { PageLoading } from "./PageLoading.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import type { ErrorState } from "@kira/board/Errors"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ageOf } from "./Code.ts"
import {
	AssignError,
	ErrorOf,
	GetMe,
	meOf,
	People,
	peopleOf,
	prefixShown,
	readFailed,
	refusedAs,
	settledAs,
	SetErrorState,
} from "./Kira.ts"
import { isClosed } from "./Issue.ts"
import { LinkErrorIssue } from "./LinkErrorIssue.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { nowOf, nowSource } from "./Now.ts"
import { OutsideMark } from "./Outside.ts"
import { errorsHref, issueHref } from "./routes.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// One kind of error from the team's own Workers: what it is (its name and function, its source,
// the releases it was seen in), how often by release, and a few samples. A sample is what the
// error said: outside text, scrubbed before it was kept, and marked as such. Here it is resolved,
// ignored or opened again, and taken or let go.

const styles = stylex.create({
	body: { display: "flex", flexDirection: "column", gap: 24, paddingBlock: 32 },
	title: { margin: 0, fontSize: font.xxl, fontWeight: 600, color: color.fg },
	facts: { margin: 0, color: color.muted, fontSize: font.base },
	actions: { display: "flex", gap: space.sm, flexWrap: "wrap" },
	heading: { margin: 0, fontSize: font.sm, fontWeight: 600, color: color.fg },
	section: { display: "flex", flexDirection: "column", gap: space.md },
	table: { borderCollapse: "collapse", fontSize: font.base, inlineSize: "100%" },
	cell: {
		textAlign: "start",
		paddingBlock: space.xs,
		paddingInlineEnd: space.lg,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
	},
	head: { color: color.muted, fontWeight: 500 },
	number: { textAlign: "end", fontVariantNumeric: "tabular-nums" },
	sample: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		padding: space.md,
		borderRadius: corner.card,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	sampleHead: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		color: color.muted,
		fontSize: font.xs,
	},
	pre: {
		margin: 0,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
		fontSize: font.xs,
		color: color.fg,
	},
	error: { margin: 0, color: color.danger },
})

const ErrorPageMessage = UiSchema.TaggedEnum({
	ChoseState: { to: Schema.Literals(["open", "resolved", "ignored"]) },
	ChoseAssignee: { to: Schema.NullOr(Schema.String) },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/** What each state offers next, as buttons. */
const NEXT: Readonly<
	Record<ErrorState, ReadonlyArray<{ readonly to: ErrorState; readonly label: string }>>
> = {
	open: [
		{ to: "resolved", label: "Resolve" },
		{ to: "ignored", label: "Ignore" },
	],
	resolved: [{ to: "open", label: "Open again" }],
	ignored: [{ to: "open", label: "Stop ignoring" }],
}

const STATE_WORDS: Readonly<Record<ErrorState, string>> = {
	open: "Open",
	resolved: "Resolved",
	ignored: "Ignored",
}

/** One error group's own page. */
export const ErrorPage = Html.component({
	name: "ErrorPage",
	reads: { now: nowSource },
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: ErrorPageMessage,
	queries: {
		error: { query: ErrorOf, args: ({ props }) => ({ id: props.id }) },
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ error: null }),
	update: ($, message) =>
		ErrorPageMessage.match(message, {
			ChoseState: ({ to }) => {
				const group = Option.getOrUndefined(AsyncResult.value($.queries.error))?.group
				return group === undefined
					? $.model
					: $.evolve({ error: null }).run(
							SetErrorState.make({ id: group.id, was: group.state, to }).pipe(
								settledAs((reason) => ErrorPageMessage.Settled({ reason })),
							),
						)
			},
			ChoseAssignee: ({ to }) => {
				const group = Option.getOrUndefined(AsyncResult.value($.queries.error))?.group
				return group === undefined
					? $.model
					: $.evolve({ error: null }).run(
							AssignError.make({ id: group.id, was: group.assignee, to }).pipe(
								settledAs((reason) => ErrorPageMessage.Settled({ reason })),
							),
						)
			},
			Settled: ({ reason }) => $.evolve({ error: reason }),
		}),
	head: ({ queries }) => [
		Head.title(Option.getOrUndefined(AsyncResult.value(queries.error))?.group.title ?? "Error"),
	],
	view: keptDrawn((h, model) => {
		const read = Option.getOrUndefined(AsyncResult.value(h.queries.error))
		if (read === undefined && refusedAs(h.queries.error, "NotFound")) {
			return NoSuchPage(h, { key: "no-such-error", props: { what: "error" } })
		}
		if (read === undefined) {
			return Page(
				h,
				{ trail: [{ label: "Errors", href: errorsHref() }, { label: "Error" }] },
				PageColumn(
					h,
					{ width: "reading" },
					readFailed(h.queries.error)
						? NotLoaded(h, { key: "not-loaded", props: { what: "this error", page: true } })
						: PageLoading(h, "this error"),
				),
			)
		}
		const { group, samples, counts, issue } = read
		const now = nowOf(h)
		const people = peopleOf(h.queries.people)
		const me = meOf(h.queries.me)
		const nameOf = (email: string) => people.find((person) => person.email === email)?.name ?? email
		const seenDay = counts.reduce((sum, each) => sum + each.lastDay, 0)
		return Page(
			h,
			{ trail: [{ label: "Errors", href: errorsHref() }, { label: group.title }], heading: false },
			PageColumn(
				h,
				{ width: "reading", style: styles.body },
				h.h1.attrs(sx(styles.title)).children(group.title),
				h.p
					.attrs(sx(styles.facts))
					.children(
						[
							STATE_WORDS[group.state],
							`from ${group.source}`,
							`seen ${seenDay} ${seenDay === 1 ? "time" : "times"} in the last day, last ${ageOf(group.lastSeen, now)}`,
							group.firstRelease === group.lastRelease
								? `in ${group.lastRelease}`
								: `first in ${group.firstRelease}, last in ${group.lastRelease}`,
							group.opened > 1 ? `opened ${group.opened} times` : null,
							group.assignee === null ? "no one has it" : `${nameOf(group.assignee)} has it`,
						]
							.filter((each) => each !== null)
							.join(" · "),
					),
				group.overflow &&
					InlineNotice(h, {
						tone: "neutral",
						text: "This holds the errors past its source's limit on new kinds: they weren't told apart.",
					}),
				h.div.attrs(sx(styles.actions)).children(
					...NEXT[group.state].map(({ to, label }) =>
						Button(h, { size: "sm", emphasis: to === "resolved" ? "solid" : "outline" })
							.key(to)
							.on("click", ErrorPageMessage.ChoseState({ to }))
							.children(label),
					),
					me !== undefined &&
						group.assignee !== me.email &&
						Button(h, { size: "sm", emphasis: "outline" })
							.key("take")
							.on("click", ErrorPageMessage.ChoseAssignee({ to: me.email }))
							.children("Take it"),
					group.assignee !== null &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.key("let-go")
							.on("click", ErrorPageMessage.ChoseAssignee({ to: null }))
							.children("Let it go"),
					// a group keeps one open issue: another is offered only once that one is closed
					(issue === null || isClosed(issue.status)) &&
						LinkErrorIssue(h, {
							key: "link-issue",
							props: { id: group.id, prefix: prefixShown(h.queries.me) },
						}),
				),
				model.error !== null &&
					h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
				issue !== null &&
					h.p.attrs(sx(styles.facts)).children(
						"Filed as ",
						h.a
							.attrs({
								href: issueHref(prefixShown(h.queries.me), {
									number: issue.number,
									title: issue.title,
								}),
							})
							.children(`${prefixShown(h.queries.me)}-${issue.number} ${issue.title}`),
					),
				h.section
					.attrs({ "aria-label": "By release", ...sx(styles.section) })
					.children(
						h.h2.attrs(sx(styles.heading)).children("By release"),
						h.table
							.attrs(sx(styles.table))
							.children(
								h.thead.children(
									h.tr.children(
										h.th
											.attrs({ scope: "col", ...sx(styles.cell, styles.head) })
											.children("Release"),
										h.th
											.attrs({ scope: "col", ...sx(styles.cell, styles.head, styles.number) })
											.children("Last day"),
										h.th
											.attrs({ scope: "col", ...sx(styles.cell, styles.head, styles.number) })
											.children("In 30 days"),
									),
								),
								h.tbody.children(
									...counts.map((each) =>
										h.tr
											.key(each.release)
											.children(
												h.td
													.attrs({ title: each.release, ...sx(styles.cell) })
													.children(
														each.deploy !== null
															? `Deploy ${each.deploy}`
															: each.release === ""
																? "Unknown"
																: each.release,
													),
												h.td.attrs(sx(styles.cell, styles.number)).children(String(each.lastDay)),
												h.td.attrs(sx(styles.cell, styles.number)).children(String(each.count)),
											),
									),
								),
							),
					),
				h.section.attrs({ "aria-label": "Samples", ...sx(styles.section) }).children(
					h.h2.attrs(sx(styles.heading)).children("Samples"),
					samples.length === 0
						? h.p.attrs(sx(styles.facts)).children("No samples kept: they go after 30 days.")
						: samples.map((sample, index) =>
								h.div
									.key(`${sample.release}:${sample.at}:${index}`)
									.attrs(sx(styles.sample))
									.children(
										h.div
											.attrs(sx(styles.sampleHead))
											.children(
												OutsideMark(h),
												`${sample.release === "" ? "Unknown release" : sample.release} · ${ageOf(sample.at, now)}`,
											),
										h.pre.attrs(sx(styles.pre)).children(sample.message),
										sample.text !== "" && h.pre.attrs(sx(styles.pre)).children(sample.text),
									),
							),
				),
			),
		)
	}),
})

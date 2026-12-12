import { nowOf, nowSource } from "./Now.ts"
import { AttachmentsOn } from "./AttachmentsOn.ts"
import { DescriptionOn } from "./DescriptionOn.ts"
import { DocsOn } from "./DocsOn.ts"
import { GoBackDialog } from "./GoBackDialog.ts"
import { REFUSALS } from "@kira/board/Refused"
import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { FrameIcon, Page } from "./ui/uicontext/components/AppFrame.ts"
import { QuietAction, quiet } from "./QuietRow.ts"
import { record, recordActions, recordButton, RecordLayout } from "./RecordPage.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import { listFields, originalField, parentField, ISSUE_KEYS, issueFields } from "./fields.ts"
import { CopyText } from "./Clipboard.ts"
import { StarButton } from "./Stars.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { text } from "./text.stylex.ts"
import type { ActivityLine, Actor, DetailedIssue, IssueChange, Person } from "./Issue.ts"
import { issueKey } from "./Issue.ts"
import {
	closedPicker,
	IssuePickers,
	openPicker,
	PickerKey,
	PickerState,
	pickedChange,
	pickingIssue,
} from "./IssuePickers.ts"
import {
	editIssue,
	actorsOf,
	Agents,
	AgentNames,
	peopleOf,
	People,
	archiveIssue,
	undoChange,
	undoToast,
	restoreIssue,
	describeIssue,
	GetMe,
	Projects,
	projectsOf,
	IssueGet,
	Issues,
	FileIssue,
	loadedIssues,
	readFailed,
	prefixShown,
	refusedAs,
	Thread,
	PurgeIssue,
	SetLink,
	agentsOf,
	settledAs,
	ON_ITS_PAGE,
} from "./Kira.ts"
import type { AgentChoice } from "./Kira.ts"
import type { LinkShown, NewLink } from "@kira/board/Links"
import { LinksPanel, linkFrom, linkOf } from "./LinksPanel.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import type { Message } from "@kira/board/Messages"
import type { Project } from "./Project.ts"
import type { SubIssue, IssueRef } from "@kira/board/Issues"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { GlyphView } from "./ui/uicontext/components/Glyph.ts"
import { activityLines } from "./ActivityFeed.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { AppRoute, issueHref } from "./routes.ts"
import { ThreadPanel } from "./ThreadPanel.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { FollowButton } from "./Follow.ts"

export const IssuePageMessage = UiSchema.TaggedEnum({
	TypedTitle: { id: Schema.String, title: Schema.String },
	ChangedTitle: { id: Schema.String, title: Schema.String },
	ChangedDescription: { id: Schema.String, description: Schema.String },
	OpenedPicker: { key: PickerKey },
	TypedSubIssue: { title: Schema.String },
	AddedSubIssue: { parent: Schema.String },
	SubIssueSettled: { reason: Schema.NullOr(Schema.String) },
	ClickedAddSubIssue: {},
	ClosedSubIssue: {},
	ClosedPicker: {},
	TypedQuery: { query: Schema.String },
	PickedChoice: { id: Schema.String, value: Schema.String },
	EditSettled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	ClickedCopy: {
		text: Schema.String,
		title: Schema.String,
		/** a path on this site: its whole address is copied */
		here: Schema.optional(Schema.Boolean),
	},
	ClickedArchive: { id: Schema.String, archived: Schema.Boolean },
	ClickedPurge: {},
	CanceledPurge: {},
	ConfirmedPurge: {},
	Purged: { reason: Schema.NullOr(Schema.String) },
	Left: {},
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
	ClickedUndo: { seq: Schema.Int },
	ClickedGoBack: { seq: Schema.Int },
	ClosedGoBack: {},
	UndoSettled: { reason: Schema.NullOr(Schema.String) },
	ClickedUnlink: { id: Schema.String },
	LinkSettled: { reason: Schema.NullOr(Schema.String) },
})
type IssuePageMessage = typeof IssuePageMessage.Type

/** A page too narrow for its properties beside it. */

const styles = stylex.create({
	description: { fontSize: text.body, lineHeight: 1.6, minHeight: 120 },
	purge: {
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: color.danger,
		font: "inherit",
		textDecoration: { default: "none", ":hover": "underline" },
		cursor: "pointer",
	},
	link: { color: color.fg, textDecoration: { default: "none", ":hover": "underline" } },
	inset: { paddingInline: 8 },
	subIssues: { display: "flex", flexDirection: "column", gap: 6, fontSize: text.base },
	subIssuesHead: { display: "flex", gap: 8, alignItems: "center", fontSize: text.base },
	subIssuesName: { margin: 0, fontSize: text.base, fontWeight: 500 },
	progress: { color: color.muted, fontWeight: 400 },
	subIssue: { display: "flex", alignItems: "center", gap: 8 },
	grow: { flexGrow: 1 },
	related: {
		display: "flex",
		flexDirection: "column",
		gap: 4,
		marginBlockStart: 16,
		fontSize: text.base,
	},
})

/**
 * An issue's sub-issues and how many are done. With none it is one small
 * control; the field that adds one opens when asked.
 */
const SubIssues = (
	h: Html.H<IssuePageMessage>,
	prefix: string,
	issue: DetailedIssue,
	subIssues: ReadonlyArray<SubIssue>,
	typing: string,
	adding: boolean,
) => {
	const done = subIssues.filter((sub) => sub.status === "done").length
	if (subIssues.length === 0 && !adding) {
		return h.section
			.attrs({ "aria-label": "Sub-issues", ...sx(quiet.small) })
			.children(
				!issue.archived &&
					Button(h, { size: "sm", emphasis: "ghost", style: quiet.control })
						.on("click", IssuePageMessage.ClickedAddSubIssue())
						.children(FrameIcon(h, "plus"), "Add sub-issues"),
			)
	}
	return h.section
		.attrs({ "aria-label": "Sub-issues", ...sx(styles.subIssues, quiet.full) })
		.children(
			// the heading names the part alone: the count and the control sit beside it
			h.div
				.attrs(sx(styles.subIssuesHead))
				.children(
					h.h2.attrs(sx(styles.subIssuesName)).children("Sub-issues"),
					subIssues.length > 0 &&
						h.span.attrs(sx(styles.progress)).children(`${done} of ${subIssues.length} done`),
					!issue.archived &&
						!adding &&
						QuietAction(h, { label: "Add sub-issue", icon: "plus" }).on(
							"click",
							IssuePageMessage.ClickedAddSubIssue(),
						),
				),
			...subIssues.map((sub) => {
				const glyph = statusGlyph(sub.status)
				return h.div
					.attrs(sx(styles.subIssue))
					.children(glyph === undefined ? null : GlyphView(h, glyph, 14), refLink(h, prefix, sub))
			}),
			!issue.archived &&
				adding &&
				h.form
					.attrs(sx(styles.subIssue))
					.on("submit", () => IssuePageMessage.AddedSubIssue({ parent: issue.id }), {
						preventDefault: true,
					})
					.children(
						Input(h, { style: styles.grow })
							.attrs({
								name: "subIssue",
								"aria-label": "New sub-issue",
								placeholder: "Sub-issue title, then Enter",
								autofocus: "",
							})
							.value(typing)
							.on("input", ({ value }) => IssuePageMessage.TypedSubIssue({ title: value }))
							.on("keydown", ({ key }) =>
								key === "Escape" ? IssuePageMessage.ClosedSubIssue() : undefined,
							),
					),
		)
}

const choiceOf = (prefix: string, issue: IssueRef) => ({
	id: issue.id,
	label: `${issueKey(prefix, issue)} ${issue.title}`,
})

/** How many messages the thread holds, leaving out retracted ones. */
const liveMessages = (thread: AsyncResult.AsyncResult<ReadonlyArray<Message>, unknown>) =>
	AsyncResult.isSuccess(thread) ? thread.value.filter((m) => !m.archived).length : 0

const refLink = (h: Html.H<IssuePageMessage>, prefix: string, issue: IssueRef, inset = false) =>
	h.a
		.attrs({ href: issueHref(prefix, issue), ...sx(styles.link, inset && styles.inset) })
		.children(`${issueKey(prefix, issue)} ${issue.title}`)

const fileSubIssue = (parent: string, title: string) =>
	FileIssue.make({
		issue: { title, parent },
	}).pipe(settledAs((reason) => IssuePageMessage.SubIssueSettled({ reason })))

const setLink = (link: NewLink, on: boolean) =>
	SetLink.make({ link, on }).pipe(settledAs((reason) => IssuePageMessage.LinkSettled({ reason })))

const statusGlyph = (status: string) =>
	issueFields.find((f) => f.key === "status")?.options?.find((o) => o.value === status)?.glyph

export const IssuePage = Html.component({
	name: "IssuePage",
	// the pieces' words: Kira's, from the shell
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({ number: Schema.NullOr(Schema.Int) }),
	model: Schema.Struct({
		picker: PickerState,
		typing: Schema.Record(
			Schema.String,
			Schema.Struct({
				title: Schema.optional(Schema.String),
				description: Schema.optional(Schema.String),
			}),
		),
		error: Schema.NullOr(Schema.String),
		/** asking whether to erase the archived issue for good */
		purging: Schema.Boolean,
		/** the change GoBack is being asked about, while its dialog is open */
		goingBack: Schema.NullOr(Schema.Int),
		/** the title being typed for a new sub-issue */
		subIssue: Schema.String,
		/** the field for a new sub-issue is open */
		addingSub: Schema.Boolean,
	}),
	message: IssuePageMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		// The page is named by the issue's number, archived or not.
		detail: {
			query: IssueGet,
			args: ({ props }) => (props.number === null ? undefined : { number: props.number }),
		},
		projects: { query: Projects, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		agents: { query: Agents, args: () => ({}) },
		// every member's agents, by name: someone else's agent is named like your own
		named: { query: AgentNames, args: () => ({}) },
		// the thread's count, in the side panel (the thread itself reads the same)
		thread: {
			query: Thread,
			args: ({ queries }) =>
				AsyncResult.isSuccess(queries.detail)
					? { homeType: "issue" as const, home: queries.detail.value.issue.id }
					: undefined,
		},
		// what "Parent" and "Duplicate of" offer: issues whose title or key holds what was typed
		candidates: {
			query: Issues,
			args: ({ model }) =>
				model.picker !== null && pickingIssue(model.picker.key)
					? { filter: { text: model.picker.query }, order: "newest" as const }
					: undefined,
		},
	},
})
	.make({
		init: () => ({
			picker: closedPicker,
			typing: {},
			error: null,
			subIssue: "",
			addingSub: false,
			purging: false,
			goingBack: null,
		}),
		// the issue's field keys, as in the list; not while a picker is open
		subscriptions: ($) => [
			$.model.picker === null &&
				pageKeys(
					ISSUE_KEYS.map(({ key, field }) => ({
						key,
						message: IssuePageMessage.OpenedPicker({ key: field }),
					})),
				),
		],
		update: ($, message) => {
			const save = (_id: string, change: IssueChange) => {
				const shown = Option.getOrUndefined(issueOf($.queries.detail))
				if (shown === undefined) {
					return $.evolve({ error: REFUSALS.NotFound })
				}
				const { description, ...rest } = change
				return $.evolve({ picker: closedPicker, error: null }).run(
					description === undefined
						? editIssue(ON_ITS_PAGE, shown, rest)
						: describeIssue(ON_ITS_PAGE, shown, description),
				)
			}
			const typed = (
				id: string,
				part: { readonly title?: string; readonly description?: string },
			) => $.evolve({ typing: (t) => ({ ...t, [id]: { ...t[id], ...part } }) })
			const doneTyping =
				(id: string, key: "title" | "description") => (t: typeof $.model.typing) => {
					const { [key]: _, ...rest } = t[id] ?? {}
					return { ...t, [id]: rest }
				}
			return IssuePageMessage.match(message, {
				TypedTitle: ({ id, title }) => typed(id, { title }),
				ChangedTitle: ({ id, title }) => {
					const line = title.replaceAll(/\s+/gu, " ").trim()
					return line === ""
						? $.evolve({ typing: doneTyping(id, "title") })
						: save(id, { title: line }).evolve({ typing: doneTyping(id, "title") })
				},
				ChangedDescription: ({ id, description }) =>
					save(id, { description }).evolve({ typing: doneTyping(id, "description") }),
				OpenedPicker: ({ key }) => $.evolve({ picker: openPicker(key) }),
				ClosedPicker: () => $.evolve({ picker: closedPicker }),
				TypedQuery: ({ query }) =>
					$.evolve({ picker: (p) => (p === null ? null : { ...p, query }) }),
				PickedChoice: ({ id, value }) => {
					const key = $.model.picker?.key
					// the menu of ways to link: the way picked opens its search
					if (key === "link") {
						return value === "blocks" || value === "blocked_by" || value === "relates"
							? $.evolve({ picker: openPicker(value) })
							: $.evolve({ picker: closedPicker })
					}
					if (key === "blocks" || key === "blocked_by" || key === "relates") {
						const link = linkFrom(id, key, value)
						return link === undefined
							? $.evolve({ picker: closedPicker })
							: $.evolve({ picker: closedPicker, error: null }).run(setLink(link, true))
					}
					const change = pickedChange($.model.picker?.key ?? null, value)
					return change === undefined ? $.evolve({ picker: closedPicker }) : save(id, change)
				},
				ClickedCopy: ({ text, title, here }) =>
					$.run(CopyText.make({ text, title, ...(here === true ? { here } : {}) })),
				ClickedArchive: ({ archived }) => {
					const shown = Option.getOrUndefined(issueOf($.queries.detail))
					return shown === undefined
						? $.evolve({ error: REFUSALS.NotFound })
						: $.evolve({ error: null }).run(
								archived ? restoreIssue(ON_ITS_PAGE, shown) : archiveIssue(ON_ITS_PAGE, shown),
							)
				},
				ClickedPurge: () => $.evolve({ purging: true, error: null }),
				CanceledPurge: () => $.evolve({ purging: false }),
				ConfirmedPurge: () => {
					const shown = Option.getOrUndefined(issueOf($.queries.detail))
					return shown === undefined
						? $.evolve({ purging: false, error: REFUSALS.NotFound })
						: $.evolve({ purging: false }).run(
								PurgeIssue.make({ id: shown.id, number: shown.number }).pipe(
									settledAs((reason) => IssuePageMessage.Purged({ reason })),
								),
							)
				},
				// the issue is gone: say so, and go back to the list
				Purged: ({ reason }) =>
					reason === null
						? $.send(
								ToastProvider,
								showToast({ id: "purged", title: "Deleted for good", variant: "success" }),
							).run(
								Router.push(AppRoute, AppRoute.Issues()).pipe(Command.as(IssuePageMessage.Left())),
							)
						: $.evolve({ error: reason }),
				Left: () => $.model,
				CopySettled: ({ title, copied }) =>
					$.send(
						ToastProvider,
						showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
					),
				EditSettled: ({ reason }) => (reason === null ? $.model : $.evolve({ error: reason })),
				ClickedGoBack: ({ seq }) => $.evolve({ goingBack: seq }),
				ClosedGoBack: () => $.evolve({ goingBack: null }),
				ClickedUndo: ({ seq }) =>
					$.evolve({ error: null }).run(
						undoChange(seq).pipe(
							Command.map(({ reason }) => IssuePageMessage.UndoSettled({ reason })),
						),
					),
				UndoSettled: ({ reason }) => $.send(ToastProvider, showToast(undoToast(reason))),
				ClickedUnlink: ({ id }) => {
					const shown = Option.getOrUndefined(issueOf($.queries.detail))
					const link = linksOf($.queries.detail).links.find((each) => each.id === id)
					return shown === undefined || link === undefined
						? $.model
						: $.evolve({ error: null }).run(setLink(linkOf(shown.id, link), false))
				},
				LinkSettled: ({ reason }) => $.evolve({ error: reason }),
				TypedSubIssue: ({ title }) => $.evolve({ subIssue: title }),
				AddedSubIssue: ({ parent }) =>
					$.model.subIssue.trim() === ""
						? $.model
						: $.evolve({ subIssue: "", error: null }).run(
								fileSubIssue(parent, $.model.subIssue.trim()),
							),
				SubIssueSettled: ({ reason }) => $.evolve({ error: reason }),
				ClickedAddSubIssue: () => $.evolve({ addingSub: true }),
				ClosedSubIssue: () => $.evolve({ addingSub: false, subIssue: "" }),
			})
		},
		head: ({ props, queries }) => [
			Head.title(
				Option.getOrUndefined(issueOf(queries.detail))?.title ??
					(props.number === null
						? "Issue"
						: issueKey(prefixShown(queries.me), { number: props.number })),
			),
		],
		view: (h, model) => {
			const issue = issueOf(h.queries.detail)
			const prefix = prefixShown(h.queries.me)
			return Page(
				h,
				{
					contained: true,
					...(Option.isSome(issue)
						? { actions: recordActions(h, "Issue", issueActions(h, prefix, issue.value)) }
						: {}),
					trail: [
						{ label: "Issues", href: AppRoute.print(AppRoute.Issues()) },
						{
							label: Option.match(issue, {
								onNone: () =>
									h.props.number === null ? "Issue" : issueKey(prefix, { number: h.props.number }),
								onSome: (loaded) => `${issueKey(prefix, loaded)} ${loaded.title}`,
							}),
						},
					],
				},
				Option.match(issue, {
					onNone: () =>
						readFailed(h.queries.detail) &&
						!(h.props.number === null || refusedAs(h.queries.detail, "NotFound"))
							? NotLoaded(h, { key: "not-loaded", props: { what: "this issue", page: true } })
							: h.p
									.attrs(sx(record.muted))
									.children(
										h.props.number === null || refusedAs(h.queries.detail, "NotFound")
											? "There's no such issue."
											: "Loading…",
									),
					onSome: (loaded) =>
						issueView(
							h,
							prefix,
							loaded,
							model,
							peopleOf(h.queries.people),
							actorsOf(h.queries.people, h.queries.agents, h.queries.named),
							activityOf(h.queries.detail),
							projectsOf(h.queries.projects),
							linksOf(h.queries.detail),
							loadedIssues(h.queries.candidates).filter((other) => other.id !== loaded.id),
							liveMessages(h.queries.thread),
							agentsOf(h.queries.agents),
							nowOf(h),
						),
				}),
			)
		},
	})
	.pipe(Component.provide(CopyText.layer))

type Detail = AsyncResult.AsyncResult<
	{
		readonly issue: DetailedIssue
		readonly history: ReadonlyArray<ActivityLine>
		readonly original: IssueRef | null
		readonly duplicates: ReadonlyArray<IssueRef>
		readonly parent: IssueRef | null
		readonly subIssues: ReadonlyArray<SubIssue>
		readonly links: ReadonlyArray<LinkShown>
	},
	{ readonly _tag: string }
>

interface Links {
	readonly original: IssueRef | null
	readonly duplicates: ReadonlyArray<IssueRef>
	readonly parent: IssueRef | null
	readonly subIssues: ReadonlyArray<SubIssue>
	/** what it blocks, is blocked by, and relates to, on and off */
	readonly links: ReadonlyArray<LinkShown>
}
const NO_LINKS: Links = { original: null, duplicates: [], parent: null, subIssues: [], links: [] }
const linksOf = (detail: Detail) =>
	Option.match(AsyncResult.value(detail), { onNone: () => NO_LINKS, onSome: (d) => d })

const issueOf = (detail: Detail): Option.Option<DetailedIssue> =>
	Option.map(AsyncResult.value(detail), ({ issue }) => issue)

const activityOf = (detail: Detail): ReadonlyArray<ActivityLine> =>
	Option.match(AsyncResult.value(detail), { onNone: () => [], onSome: (d) => d.history })

/** What the bar of an issue's page offers: star, follow, copy its link or key, archive. */
const issueActions = (h: Html.H<IssuePageMessage>, prefix: string, issue: DetailedIssue) => [
	StarButton(h, { key: `star:${issue.id}`, props: { type: "issue", id: issue.id } }),
	FollowButton(h, { key: `follow:${issue.id}`, props: { type: "issue", id: issue.id } }),
	recordButton(
		h,
		"link",
		"Copy issue link",
		IssuePageMessage.ClickedCopy({
			text: issueHref(prefix, issue),
			here: true,
			title: `Copied the link to ${issueKey(prefix, issue)}`,
		}),
	),
	recordButton(
		h,
		"copy",
		"Copy issue ID",
		IssuePageMessage.ClickedCopy({
			text: issueKey(prefix, issue),
			title: `Copied ${issueKey(prefix, issue)}`,
		}),
	),
	recordButton(
		h,
		"archive",
		issue.archived ? "Restore issue" : "Archive issue",
		IssuePageMessage.ClickedArchive({ id: issue.id, archived: issue.archived }),
	),
]

const issueView = (
	h: Html.H<IssuePageMessage>,
	prefix: string,
	issue: DetailedIssue,
	model: {
		readonly picker: PickerState
		readonly error: string | null
		readonly subIssue: string
		readonly addingSub: boolean
		readonly purging: boolean
		readonly goingBack: number | null
		readonly typing: Readonly<
			Record<
				string,
				{ readonly title?: string | undefined; readonly description?: string | undefined }
			>
		>
	},
	people: ReadonlyArray<Person>,
	actors: ReadonlyArray<Actor>,
	activity: ReadonlyArray<ActivityLine>,
	projects: ReadonlyArray<Project>,
	links: Links,
	candidates: ReadonlyArray<IssueRef>,
	messages: number,
	agents: ReadonlyArray<AgentChoice>,
	/** the shell's shared time, for "5m ago" */
	now: number | null,
) =>
	RecordLayout(h, {
		id: issue.id,
		kind: "issue",
		main: [
			issue.archived &&
				h.p.attrs({ role: "status", ...sx(record.archived) }).children(
					"This issue is archived. Restore it to change it, or ",
					h.button
						.attrs({ type: "button", ...sx(styles.purge) })
						.on("click", IssuePageMessage.ClickedPurge())
						.children("delete it for good"),
					".",
				),
			ConfirmDialog(h, {
				key: "purge",
				open: model.purging,
				title: `Delete ${issueKey(prefix, issue)} for good?`,
				description:
					"Its title, description and thread are erased, and its history keeps only who changed what and when. This can't be undone.",
				confirmLabel: "Delete for good",
				onCancel: IssuePageMessage.CanceledPurge(),
				onConfirm: IssuePageMessage.ConfirmedPurge(),
			}),
			links.parent !== null &&
				h.p.attrs(sx(record.archived)).children("Sub-issue of ", refLink(h, prefix, links.parent)),
			links.original !== null &&
				h.p
					.attrs(sx(record.archived))
					.children("Duplicate of ", refLink(h, prefix, links.original)),
			h.textarea
				.attrs({ "aria-label": "Title", rows: "1", ...sx(record.field, record.title) })
				.value(model.typing[issue.id]?.title ?? issue.title)
				.on("input", ({ value }) => IssuePageMessage.TypedTitle({ id: issue.id, title: value }))
				.on("change", ({ value }) => IssuePageMessage.ChangedTitle({ id: issue.id, title: value })),
			// the description, then what is on the issue: each part a line of its own once it
			// holds something, and one small control in the last row until then
			h.div.attrs(sx(quiet.row)).children(
				DescriptionOn(h, {
					key: `description:${issue.id}`,
					props: { homeType: "issue", home: issue.id, text: issue.description, quiet: true },
					onEmit: ({ description }) =>
						IssuePageMessage.ChangedDescription({ id: issue.id, description }),
				}),
				AttachmentsOn(h, {
					key: `attachments:${issue.id}`,
					props: { homeType: "issue", home: issue.id, quiet: true },
				}),
				DocsOn(h, {
					key: `docs:${issue.id}`,
					props: { homeType: "issue", home: issue.id, readOnly: issue.archived, quiet: true },
				}),
				LinksPanel(h, {
					quiet: true,
					prefix,
					issue,
					links: links.links,
					candidates,
					projects,
					state: model.picker,
					messages: {
						opened: (key) => IssuePageMessage.OpenedPicker({ key }),
						closed: IssuePageMessage.ClosedPicker(),
						typed: (query) => IssuePageMessage.TypedQuery({ query }),
						picked: (value) => IssuePageMessage.PickedChoice({ id: issue.id, value }),
					},
					unlink: (link) => IssuePageMessage.ClickedUnlink({ id: link.id }),
				}),
				SubIssues(h, prefix, issue, links.subIssues, model.subIssue, model.addingSub),
			),
			model.error !== null &&
				h.p.attrs({ role: "alert", ...sx(record.error) }).children(model.error),
			// one stream: what changed and what was said, in the order it happened, then the composer
			ThreadPanel(h, {
				key: `thread:${issue.id}`,
				props: {
					homeType: "issue",
					home: issue.id,
					archived: issue.archived,
					heading: "Activity",
					lines: activityLines({
						activity,
						actors,
						record: {
							what: "issue",
							fields: [
								...listFields(people, projects, agents),
								parentField(links.parent === null ? [] : [choiceOf(prefix, links.parent)]),
								originalField(links.original === null ? [] : [choiceOf(prefix, links.original)]),
							],
						},
						links: links.links,
						prefix,
						undo: true,
						goBack: true,
					}),
				},
				onEmit: only({
					PressedLine: ({ line, action }) =>
						action === "undo"
							? IssuePageMessage.ClickedUndo({ seq: Number(line) })
							: IssuePageMessage.ClickedGoBack({ seq: Number(line) }),
				}),
			}),
			model.goingBack !== null &&
				GoBackDialog(h, {
					key: `go-back:${issue.id}:${model.goingBack}`,
					props: { type: "issue", id: issue.id, seq: model.goingBack },
					onEmit: () => IssuePageMessage.ClosedGoBack(),
				}),
		],
		side: [
			IssuePickers(h, {
				status: issue.status,
				priority: issue.priority,
				assignee: issue.assignee,
				project: issue.project,
				delegation: { delegate: issue.delegate, agents },
				related: {
					parent: links.parent === null ? null : choiceOf(prefix, links.parent),
					original: links.original === null ? null : choiceOf(prefix, links.original),
					candidates: candidates.map((other) => choiceOf(prefix, other)),
				},
				people,
				projects: projects.filter((project) => !project.archived || project.id === issue.project),
				state: model.picker,
				messages: {
					opened: (key) => IssuePageMessage.OpenedPicker({ key }),
					closed: IssuePageMessage.ClosedPicker(),
					typed: (query) => IssuePageMessage.TypedQuery({ query }),
					picked: (value) => IssuePageMessage.PickedChoice({ id: issue.id, value }),
				},
				look: "rows",
			}),
			messages > 0 &&
				h.a
					.attrs({ href: "#thread", ...sx(styles.link, styles.inset) })
					.children(`${messages} ${messages === 1 ? "message" : "messages"}`),
			links.duplicates.length > 0 &&
				h.div
					.attrs(sx(styles.related))
					.children(
						h.h2.attrs(sx(record.sideLabel)).children("Duplicates"),
						...links.duplicates.map((other) => refLink(h, prefix, other, true)),
					),
		],
	})

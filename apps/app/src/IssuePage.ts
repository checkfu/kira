import { Component, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type * as DomainEffectUI from "@alchemy.run/domain/EffectUI"
import { WORKSPACE } from "@kira/core/Workspace"
import { FrameIcon, PageBar } from "./ui/uicontext/components/AppFrame.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { CopyText } from "./Clipboard.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { text } from "./text.stylex.ts"
import type { ActivityLine, Actor, DetailedIssue, IssueChange, Person } from "./Issue.ts"
import type { ActivityEntry } from "@kira/issues/IssueDetail.view"
import { IssueId } from "@kira/issues/Issue.id"
import type { IssueDetails } from "@kira/issues/IssueCard"
import { issueKey } from "./Issue.ts"
import {
	closedPicker,
	IssuePickers,
	openPicker,
	PickerKey,
	PickerState,
	pickedChange,
} from "./IssuePickers.ts"
import {
	loadedIssues,
	editIssue,
	Kira,
	actorsOf,
	namesOf,
	peopleOf,
	archiveIssue,
	restoreIssue,
	shownActivity,
	detailedIssue,
	describeIssue,
	textsOf,
	textsToOpen,
	projectCardsOf,
	projectsOf,
} from "./Kira.ts"
import type { Project } from "./Project.ts"
import type { Texts } from "./Kira.ts"
import { ActivityFeed } from "./ActivityFeed.ts"
import { AppRoute, issueHref } from "./routes.ts"

export const IssuePageMessage = UiSchema.TaggedEnum({
	TypedTitle: { id: Schema.String, title: Schema.String },
	TypedDescription: { id: Schema.String, description: Schema.String },
	ChangedTitle: { id: Schema.String, title: Schema.String },
	ChangedDescription: { id: Schema.String, description: Schema.String },
	OpenedPicker: { key: PickerKey },
	ClosedPicker: {},
	TypedQuery: { query: Schema.String },
	PickedChoice: { id: Schema.String, value: Schema.String },
	EditSettled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	ClickedCopy: { text: Schema.String, title: Schema.String },
	ClickedArchive: { id: Schema.String, archived: Schema.Boolean },
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
})
type IssuePageMessage = typeof IssuePageMessage.Type

const styles = stylex.create({
	page: { display: "flex", flexDirection: "column", minHeight: 0, height: "100%" },
	layout: {
		position: "relative",
		display: "grid",
		gridTemplateColumns: "minmax(0, 1fr) 300px",
		flexGrow: 1,
		minHeight: 0,
		overflow: "auto",
	},
	toolbar: {
		position: "absolute",
		insetBlockStart: 12,
		insetInlineEnd: 16,
		display: "flex",
		gap: 6,
	},
	iconButton: {
		display: "grid",
		placeItems: "center",
		width: 28,
		height: 28,
		padding: 0,
		borderRadius: 999,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: { default: color.muted, ":hover": color.fg },
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	main: { paddingBlock: "76px 64px", paddingInline: 56 },
	column: { maxWidth: 720, display: "flex", flexDirection: "column", gap: 20 },
	side: { paddingBlockStart: 80, paddingInline: "8px 24px" },
	sideLabel: {
		margin: 0,
		marginBlockEnd: 8,
		paddingInline: 8,
		fontSize: text.base,
		fontWeight: 500,
		color: color.muted,
	},
	field: {
		width: "100%",
		borderWidth: 0,
		outline: "none",
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		padding: 0,
		resize: "none",
		fieldSizing: "content",
	},
	title: { fontSize: text.title, fontWeight: 600, lineHeight: 1.25, letterSpacing: "-0.01em" },
	description: { fontSize: text.body, lineHeight: 1.6, minHeight: 120 },
	muted: { color: color.muted, padding: 48 },
	error: { margin: 0, fontSize: text.base, color: color.danger },
	archived: { margin: 0, fontSize: text.base, color: color.muted },
})

const iconButton = (
	h: Html.H<IssuePageMessage>,
	icon: "link" | "copy" | "archive",
	label: string,
	message: IssuePageMessage,
) =>
	h.button
		.attrs({ type: "button", "aria-label": label, title: label, ...sx(styles.iconButton) })
		.on("click", message)
		.children(FrameIcon(h, icon, 15))

const newRequest = () => `edit_${crypto.randomUUID()}`

export const IssuePage = Html.component({
	name: "IssuePage",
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
	}),
	message: IssuePageMessage,
	queries: {
		// The page is named by the issue's number: find which issue has it, archived or not.
		found: {
			query: Kira.IssueSearch,
			args: ({ props }) =>
				props.number === null ? undefined : { input: { number: props.number, archived: true } },
		},
		detail: {
			query: Kira.IssueDetail,
			args: ({ queries }) => {
				const card = loadedIssues(queries.found)[0]
				return card === undefined ? undefined : { key: card.id }
			},
		},
		projects: { query: Kira.IssueProjects, args: () => ({ key: WORKSPACE }) },
		directory: { query: Kira.Directory, args: () => ({ key: WORKSPACE }) },
		agents: { query: Kira.Agents, args: () => ({ key: WORKSPACE }) },
		texts: {
			query: Kira.OpenTexts,
			args: ({ queries }) =>
				textsToOpen([
					...projectCardsOf(queries.projects).map((card) => card.title),
					...namesOf(queries.directory, queries.agents),
					...Option.match(detailOf(queries.detail), {
						onNone: () => [],
						onSome: ({ issue, activity }) => [
							...(issue === null ? [] : [issue.title, issue.description]),
							...activity.flatMap(({ from, to }) =>
								[from, to].filter((value) => value !== null && typeof value !== "string"),
							),
						],
					}),
				]),
		},
	},
})
	.make({
		init: () => ({ picker: closedPicker, typing: {}, error: null }),
		update: ($, message) => {
			const save = (_id: string, change: IssueChange) => {
				const shown = Option.getOrUndefined(issueOf($.queries.detail, textsOf($.queries.texts)))
				if (shown === undefined) {
					return $.evolve({ error: "This issue doesn't exist." })
				}
				const { description, ...rest } = change
				return $.evolve({ picker: closedPicker, error: null }).run(
					description === undefined
						? editIssue(newRequest(), shown, rest)
						: describeIssue(newRequest(), shown, description),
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
				TypedDescription: ({ id, description }) => typed(id, { description }),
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
					const change = pickedChange($.model.picker?.key ?? null, value)
					return change === undefined ? $.evolve({ picker: closedPicker }) : save(id, change)
				},
				ClickedCopy: ({ text, title }) => $.run(CopyText.make({ text, title })),
				ClickedArchive: ({ id, archived }) =>
					$.evolve({ error: null }).run(
						archived
							? restoreIssue(newRequest(), IssueId.make(id))
							: archiveIssue(newRequest(), IssueId.make(id)),
					),
				CopySettled: ({ title, copied }) =>
					$.send(
						ToastProvider,
						showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
					),
				EditSettled: ({ reason }) => (reason === null ? $.model : $.evolve({ error: reason })),
			})
		},
		head: ({ props, queries }) => [
			Head.title(
				Option.getOrUndefined(issueOf(queries.detail, textsOf(queries.texts)))?.title ??
					(props.number === null ? "Issue" : `KIR-${props.number}`),
			),
		],
		view: (h, model) => {
			const texts = textsOf(h.queries.texts)
			const issue = issueOf(h.queries.detail, texts)
			const card = loadedIssues(h.queries.found)[0]
			return h.div.attrs(sx(styles.page)).children(
				PageBar(h, {
					trail: [
						{ label: "Issues", href: AppRoute.print(AppRoute.Issues()) },
						{
							label: Option.match(issue, {
								onNone: () => (h.props.number === null ? "Issue" : `KIR-${h.props.number}`),
								onSome: (loaded) => `${issueKey(loaded)} ${loaded.title}`,
							}),
						},
					],
				}),
				Option.match(issue, {
					onNone: () =>
						h.p
							.attrs(sx(styles.muted))
							.children(
								(h.props.number === null || AsyncResult.isSuccess(h.queries.found)) &&
									card === undefined
									? "There's no such issue."
									: "Loading…",
							),
					onSome: (loaded) =>
						issueView(
							h,
							loaded,
							model,
							peopleOf(h.queries.directory, texts),
							actorsOf(h.queries.directory, h.queries.agents, texts),
							shownActivity(texts, activityOf(h.queries.detail)),
							projectsOf(h.queries.projects, texts),
						),
				}),
			)
		},
	})
	.pipe(Component.provide(CopyText.layer))

type Detail = AsyncResult.AsyncResult<
	DomainEffectUI.Snapshot<{
		readonly issue: IssueDetails | null
		readonly activity: ReadonlyArray<ActivityEntry>
	}>,
	unknown
>

const detailOf = (detail: Detail) => Option.flatMap(AsyncResult.value(detail), ({ state }) => state)

const issueOf = (detail: Detail, texts: Texts): Option.Option<DetailedIssue> =>
	Option.flatMap(detailOf(detail), (d) =>
		Option.map(Option.fromNullishOr(d.issue), (details) => detailedIssue(texts, details)),
	)

const activityOf = (detail: Detail): ReadonlyArray<ActivityEntry> =>
	Option.match(detailOf(detail), { onNone: () => [], onSome: (d) => d.activity })

const issueView = (
	h: Html.H<IssuePageMessage>,
	issue: DetailedIssue,
	model: {
		readonly picker: PickerState
		readonly error: string | null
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
) =>
	h.div
		.key(issue.id)
		.attrs(sx(styles.layout))
		.children(
			h.div.attrs({ role: "toolbar", "aria-label": "Issue", ...sx(styles.toolbar) }).children(
				iconButton(
					h,
					"link",
					"Copy issue link",
					IssuePageMessage.ClickedCopy({
						text: `${location.origin}${issueHref(issue)}`,
						title: `Copied the link to ${issueKey(issue)}`,
					}),
				),
				iconButton(
					h,
					"copy",
					"Copy issue ID",
					IssuePageMessage.ClickedCopy({
						text: issueKey(issue),
						title: `Copied ${issueKey(issue)}`,
					}),
				),
				iconButton(
					h,
					"archive",
					issue.archived ? "Restore issue" : "Archive issue",
					IssuePageMessage.ClickedArchive({ id: issue.id, archived: issue.archived }),
				),
			),
			h.div.attrs(sx(styles.main)).children(
				h.div.attrs(sx(styles.column)).children(
					issue.archived &&
						h.p
							.attrs({ role: "status", ...sx(styles.archived) })
							.children("This issue is archived. Restore it to change it."),
					h.textarea
						.attrs({ "aria-label": "Title", rows: "1", ...sx(styles.field, styles.title) })
						.value(model.typing[issue.id]?.title ?? issue.title)
						.on("input", ({ value }) => IssuePageMessage.TypedTitle({ id: issue.id, title: value }))
						.on("change", ({ value }) =>
							IssuePageMessage.ChangedTitle({ id: issue.id, title: value }),
						),
					h.textarea
						.attrs({
							"aria-label": "Description",
							placeholder: "Add description…",
							...sx(styles.field, styles.description),
						})
						.value(model.typing[issue.id]?.description ?? issue.description)
						.on("input", ({ value }) =>
							IssuePageMessage.TypedDescription({ id: issue.id, description: value }),
						)
						.on("change", ({ value }) =>
							IssuePageMessage.ChangedDescription({ id: issue.id, description: value }),
						),
					model.error !== null &&
						h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
					ActivityFeed(h, activity, actors, projects),
				),
			),
			h.aside.attrs({ "aria-label": "Properties", ...sx(styles.side) }).children(
				h.h2.attrs(sx(styles.sideLabel)).children("Properties"),
				IssuePickers(h, {
					status: issue.status,
					priority: issue.priority,
					assignee: issue.assignee,
					project: issue.project,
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
			),
		)

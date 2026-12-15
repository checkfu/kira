import * as stylex from "@stylexjs/stylex"
import type { DocListed } from "@kira/board/Docs"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { projectField } from "../fields.ts"
import type { Property } from "../ui/uicontext/components/domain/Record.ts"
import { Docs, EditDoc, Projects, projectsOf, settledAs } from "../Kira.ts"
import { DocMentionedIn } from "../MentionedIn.ts"
import { NONE, PropertyPickers } from "../PropertyPickers.ts"
import type { PickerRow } from "../PropertyPickers.ts"
import { text } from "../text.stylex.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { ago } from "../Dates.ts"
import { nowOf, nowSource } from "../Now.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { withinOf } from "./Within.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"

// The side of a doc's page, closed until it is asked for: where the doc sits (its project, changed
// here for a doc at the top; the doc it is under, or the top, changed here for any doc) and what
// links to it. The edits of its text are its History (History.ts).

const styles = stylex.create({
	// the side's parts lay out in the page's own column
	root: { display: "contents" },
	// one line of the side: what it is, then what it holds
	detail: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		minHeight: 32,
		margin: 0,
		paddingInline: 8,
		fontSize: text.base,
	},
	detailLabel: { flexShrink: 0, width: 64, color: color.muted },
	detailValue: {
		minWidth: 0,
		margin: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	details: { margin: 0 },
	link: { color: color.fg, textDecoration: { default: "none", ":hover": "underline" } },
	none: { color: color.muted },
})

/** The pickers of the side: its project's, and what it sits under. */
const PickerKey = Schema.Literals(["project", "parent"])

export const DetailsMessage = UiSchema.TaggedEnum({
	OpenedPicker: { key: PickerKey },
	ClosedPicker: {},
	TypedQuery: { query: Schema.String },
	PickedProject: { value: Schema.String },
	/** a doc to go under was picked, or the top (NONE): the doc moves there */
	PickedParent: { value: Schema.String },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/**
 * Where a doc can be moved: under any doc of words outside it, or to the top. Where it sits now
 * is an option too, listed or not (an issue it is on, or the docs not read yet), so the picker
 * names it. Each doc says, dim beside its title, when it last changed (`clock` is the shell's
 * shared time): what tells one "Untitled" from the next.
 */
export const parentField = (
	docs: ReadonlyArray<DocListed>,
	id: string,
	now: { readonly home: string; readonly label: string } | null,
	clock: number | null,
): Property => {
	const within = withinOf(docs, id)
	const listed = docs.flatMap((doc) =>
		doc.kind === "doc" && !doc.archived && !within.has(doc.id)
			? [{ value: `doc:${doc.id}`, label: doc.title, hint: ago(doc.updatedAt, clock) }]
			: [],
	)
	const here =
		now === null || listed.some((option) => option.value === now.home)
			? []
			: [{ value: now.home, label: now.label }]
	return {
		key: "parent",
		label: "Parent",
		kind: "select",
		empty: "No parent",
		options: [...here, ...listed],
	}
}

export const Details = Html.component({
	name: "DocDetails",
	// the shell's clock: the Parent picker says when each doc last changed
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({
		id: Schema.String,
		archived: Schema.Boolean,
		/** its project's name: its own at the top, its top's under a doc */
		project: Schema.NullOr(Schema.String),
		/** where that project opens */
		projectHref: Schema.NullOr(Schema.String),
		/** the project it names itself; a doc under something names none of its own */
		projectId: Schema.NullOr(Schema.String),
		/** at the top: under no issue and no doc, so its project can be changed here */
		top: Schema.Boolean,
		/** what it sits under, by name, and where that opens */
		under: Schema.NullOr(Schema.Struct({ label: Schema.String, href: Schema.String })),
		/** what it sits under, as the board names it ("doc:<id>", "issue:<id>"); null at the top */
		home: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({
		/** the picker open (its project, or what it sits under), and what was typed into it */
		picker: Schema.NullOr(Schema.Struct({ key: PickerKey, query: Schema.String })),
		/** why the last change asked for did not happen */
		failed: Schema.NullOr(Schema.String),
	}),
	message: DetailsMessage,
	queries: {
		projects: { query: Projects, args: () => ({}) },
		docs: { query: Docs, args: () => ({ filter: {} }) },
	},
}).make({
	init: () => ({ picker: null, failed: null }),
	update: ($, message) => {
		return DetailsMessage.match(message, {
			OpenedPicker: ({ key }) => $.evolve({ picker: { key, query: "" } }),
			ClosedPicker: () => $.evolve({ picker: null }),
			TypedQuery: ({ query }) =>
				$.model.picker === null ? $.model : $.evolve({ picker: { ...$.model.picker, query } }),
			PickedProject: ({ value }) => {
				const to = value === NONE ? null : value
				return to === $.props.projectId
					? $.evolve({ picker: null })
					: $.evolve({ picker: null, failed: null }).run(
							EditDoc.make({
								id: $.props.id,
								field: "project",
								was: $.props.projectId,
								to,
							}).pipe(settledAs((reason) => DetailsMessage.Settled({ reason }))),
						)
			},
			// a move is a change of its home: the board says why one can't be (too deep, inside itself)
			PickedParent: ({ value }) => {
				const to = value === NONE ? null : value
				return to === $.props.home
					? $.evolve({ picker: null })
					: $.evolve({ picker: null, failed: null }).run(
							EditDoc.make({ id: $.props.id, field: "home", was: $.props.home, to }).pipe(
								settledAs((reason) => DetailsMessage.Settled({ reason })),
							),
						)
			},
			Settled: ({ reason }) => $.evolve({ failed: reason }),
		})
	},
	view: (h, model) => {
		const props = h.props
		const projects = projectsOf(h.queries.projects)
		/** One line of the side: a link to what it names, or the words for none. */
		const detail = (
			label: string,
			to: { readonly label: string; readonly href: string } | null,
			none: string,
		) =>
			h.div
				.attrs(sx(styles.detail))
				.children(
					h.dt.attrs(sx(styles.detailLabel)).children(label),
					to === null
						? h.dd.attrs(sx(styles.detailValue, styles.none)).children(none)
						: h.dd
								.attrs(sx(styles.detailValue))
								.children(
									h.a
										.attrs({ href: to.href, title: to.label, ...sx(styles.link) })
										.children(to.label),
								),
				)
		// what it sits under, picked as an issue's parent is: any doc outside it, or the top
		const parent = {
			key: "parent" as const,
			field: parentField(
				AsyncResult.getOrElse(h.queries.docs, () => []),
				props.id,
				props.home === null || props.under === null
					? null
					: { home: props.home, label: props.under.label },
				nowOf(h),
			),
			value: props.home ?? "",
			empty: "No parent",
			unset: { _tag: "Icon" as const, name: "doc" as const },
		}
		const pickers = (rows: ReadonlyArray<PickerRow<"project" | "parent">>) =>
			PropertyPickers(h, {
				rows,
				state: props.archived ? null : model.picker,
				messages: {
					opened: (key) =>
						props.archived ? DetailsMessage.ClosedPicker() : DetailsMessage.OpenedPicker({ key }),
					closed: DetailsMessage.ClosedPicker(),
					typed: (query) => DetailsMessage.TypedQuery({ query }),
					picked: (value) =>
						model.picker?.key === "parent"
							? DetailsMessage.PickedParent({ value })
							: DetailsMessage.PickedProject({ value }),
				},
				look: "rows",
				access: props.archived ? "reads" : "changes",
			})
		const side = [
			// at the top a doc names its own project, changed here as an issue's is; under an issue or
			// a doc it shows the project of what it sits under. Either way it can move.
			props.top
				? pickers([
						{
							key: "project" as const,
							field: projectField(
								projects.filter((project) => !project.archived || project.id === props.projectId),
							),
							value: props.projectId ?? "",
							empty: "No project",
							unset: { _tag: "Icon" as const, name: "cube" as const },
						},
						parent,
					])
				: [
						h.dl.attrs(sx(styles.details)).children(
							detail(
								"Project",
								props.project === null || props.projectHref === null
									? null
									: { label: props.project, href: props.projectHref },
								"No project",
							),
							// what it sits under opens from here; the picker below moves it
							detail("Parent", props.under, "None"),
						),
						pickers([parent]),
					],
			// where the doc is linked from: not there while nothing links to it
			DocMentionedIn(h, { key: `mentioned:${props.id}`, props: { id: props.id } }),
		]
		return h.div
			.attrs(sx(styles.root))
			.children(
				...side,
				model.failed !== null && InlineNotice(h, { tone: "danger", text: model.failed }),
			)
	},
})

import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { projectField } from "../fields.ts"
import { EditDoc, Projects, projectsOf, ReadDocVersion, settledAs } from "../Kira.ts"
import { NONE, PropertyPickers } from "../PropertyPickers.ts"
import { record } from "../RecordPage.ts"
import { text } from "../text.stylex.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { compared, countsOf } from "./VersionDiff.ts"

// The side of a doc's page: where it sits (its project, changed here for a doc at the top; what
// it is under otherwise) and the earlier versions of its text. Bringing a version back is the
// text's business: this reads the version and says its text up.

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
	versions: { display: "flex", flexDirection: "column", marginBlockStart: 16 },
	version: { display: "flex", alignItems: "center", gap: 8, minHeight: 32, paddingInline: 8 },
	versionWho: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: text.base,
		color: color.muted,
	},
	// the version's line is a button: pressed, it is compared with the text now
	versionButton: {
		margin: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		fontFamily: "inherit",
		textAlign: "start",
		cursor: "pointer",
		color: { default: color.muted, ":hover": color.fg },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		borderRadius: 4,
	},
	runs: {
		display: "flex",
		flexDirection: "column",
		gap: 12,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	run: { display: "flex", flexDirection: "column", gap: 6 },
	runLabel: { margin: 0, fontSize: text.base, color: color.muted },
	words: { margin: 0, fontSize: text.base, whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
	gone: { color: color.muted, textDecorationLine: "line-through" },
})

/** A time in the narrow side: the day and the hour, the year left to the full words on hover. */
const shortWhenOf = (at: number) =>
	new Date(at).toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	})

const whenOf = (at: number) =>
	new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })

const DetailsMessage = UiSchema.TaggedEnum({
	OpenedPicker: {},
	ClosedPicker: {},
	TypedQuery: { query: Schema.String },
	PickedProject: { value: Schema.String },
	ClickedVersion: { digest: Schema.String },
	/** a version's line was pressed: its text is read, to compare with the text now */
	ClickedCompare: { digest: Schema.String },
	ReadCompare: { digest: Schema.String, text: Schema.NullOr(Schema.String) },
	ClosedCompare: {},
	ReadVersion: { text: Schema.NullOr(Schema.String) },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/** What the page hears: the text of an earlier version, to put into the editor. */
export const DetailsEvents = UiSchema.TaggedEnum({ PickedVersion: { text: Schema.String } })

export const Details = Html.component({
	name: "DocDetails",
	reads: { locale: localeSource },
	props: Schema.Struct({
		id: Schema.String,
		/** the digest of the text the doc has now: every kept version but this one is earlier */
		body: Schema.String,
		/** the text the doc has now, as the board has it: what a version is compared with */
		text: Schema.String,
		archived: Schema.Boolean,
		/** the kept versions of its text, newest first */
		versions: Schema.Array(
			Schema.Struct({ digest: Schema.String, by: Schema.String, at: Schema.Int }),
		),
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
		/** the text is on its way to the board, or waits on someone else's: no version comes back now */
		held: Schema.Boolean,
	}),
	model: Schema.Struct({
		/** the project picker, while it is open: what was typed into it */
		picker: Schema.NullOr(Schema.Struct({ key: Schema.Literal("project"), query: Schema.String })),
		error: Schema.NullOr(Schema.String),
		/** the version being compared with the text now; its text is null until it is read */
		compare: Schema.NullOr(
			Schema.Struct({ digest: Schema.String, text: Schema.NullOr(Schema.String) }),
		),
	}),
	message: DetailsMessage,
	events: DetailsEvents,
	queries: { projects: { query: Projects, args: () => ({}) } },
}).make({
	init: () => ({ picker: null, error: null, compare: null }),
	update: ($, message) =>
		DetailsMessage.match(message, {
			OpenedPicker: () => $.evolve({ picker: { key: "project" as const, query: "" } }),
			ClosedPicker: () => $.evolve({ picker: null }),
			TypedQuery: ({ query }) =>
				$.model.picker === null ? $.model : $.evolve({ picker: { ...$.model.picker, query } }),
			PickedProject: ({ value }) => {
				const to = value === NONE ? null : value
				return to === $.props.projectId
					? $.evolve({ picker: null })
					: $.evolve({ picker: null, error: null }).run(
							EditDoc.make({
								id: $.props.id,
								field: "project",
								was: $.props.projectId,
								to,
							}).pipe(settledAs((reason) => DetailsMessage.Settled({ reason }))),
						)
			},
			// an earlier version comes back as a save of its text: one line of history, undone like any
			ClickedVersion: ({ digest }) =>
				$.props.held
					? $.model
					: $.evolve({ error: null, compare: null }).run(
							ReadDocVersion.make({ id: $.props.id, digest }).pipe(
								Command.match({
									onSuccess: (found) => DetailsMessage.ReadVersion({ text: found }),
									onFailure: () => DetailsMessage.ReadVersion({ text: null }),
								}),
							),
						),
			ReadVersion: ({ text: found }) =>
				found === null
					? $.evolve({ error: "That version couldn't be read. Try again in a moment." })
					: $.emit(DetailsEvents.PickedVersion({ text: found })),
			ClickedCompare: ({ digest }) =>
				$.evolve({ error: null, compare: { digest, text: null } }).run(
					ReadDocVersion.make({ id: $.props.id, digest }).pipe(
						Command.match({
							onSuccess: (found) => DetailsMessage.ReadCompare({ digest, text: found }),
							onFailure: () => DetailsMessage.ReadCompare({ digest, text: null }),
						}),
					),
				),
			ReadCompare: ({ digest, text: found }) =>
				// an answer for a version no longer asked about is dropped
				$.model.compare?.digest !== digest
					? $.model
					: found === null
						? $.evolve({
								compare: null,
								error: "That version couldn't be read. Try again in a moment.",
							})
						: $.evolve({ compare: { digest, text: found } }),
			ClosedCompare: () => $.evolve({ compare: null }),
			Settled: ({ reason }) => $.evolve({ error: reason }),
		}),
	view: (h, model) => {
		const props = h.props
		const projects = projectsOf(h.queries.projects)
		// every kept version but the text the doc has now
		const earlier = props.versions.filter((version) => version.digest !== props.body)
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
		const side = [
			// at the top a doc names its own project, changed here as an issue's is; under an issue or
			// a doc it shows the project of what it sits under, and that
			props.top
				? PropertyPickers(h, {
						rows: [
							{
								key: "project" as const,
								field: projectField(
									projects.filter((project) => !project.archived || project.id === props.projectId),
								),
								value: props.projectId ?? "",
								empty: "No project",
								unset: { _tag: "Icon" as const, name: "target" as const },
							},
						],
						state: props.archived ? null : model.picker,
						messages: {
							opened: () =>
								props.archived ? DetailsMessage.ClosedPicker() : DetailsMessage.OpenedPicker(),
							closed: DetailsMessage.ClosedPicker(),
							typed: (query) => DetailsMessage.TypedQuery({ query }),
							picked: (value) => DetailsMessage.PickedProject({ value }),
						},
						look: "rows",
					})
				: h.dl
						.attrs(sx(styles.details))
						.children(
							detail(
								"Project",
								props.project === null || props.projectHref === null
									? null
									: { label: props.project, href: props.projectHref },
								"No project",
							),
							detail("Parent", props.under, "None"),
						),
			earlier.length > 0 &&
				h.section.attrs({ "aria-label": "Versions", ...sx(styles.versions) }).children(
					h.h2.attrs(sx(record.sideLabel)).children("Earlier versions"),
					earlier.map((version) =>
						h.div
							.key(version.digest)
							.attrs(sx(styles.version))
							.children(
								h.button
									.attrs({
										type: "button",
										title: `${version.by} · ${whenOf(version.at)}: compare with the text now`,
										...sx(styles.versionWho, styles.versionButton),
									})
									.on("click", DetailsMessage.ClickedCompare({ digest: version.digest }))
									.children(`${shortWhenOf(version.at)} · ${version.by}`),
								!props.archived &&
									Button(h, { size: "sm", emphasis: "ghost" })
										.on("click", DetailsMessage.ClickedVersion({ digest: version.digest }))
										.children("Bring back"),
							),
					),
				),
		]
		// one earlier version against the text now, block by block
		const chosen = props.versions.find((version) => version.digest === model.compare?.digest)
		const runs =
			model.compare === null || model.compare.text === null
				? []
				: compared(model.compare.text, props.text)
		const counts = countsOf(runs)
		const comparison = Dialog(h, {
			key: "compare",
			open: model.compare !== null,
			onOpenChange: (open) => (open ? undefined : DetailsMessage.ClosedCompare()),
			title: chosen === undefined ? "Earlier version" : `${whenOf(chosen.at)} · ${chosen.by}`,
			description:
				model.compare === null || model.compare.text === null
					? "Reading the version…"
					: counts.then + counts.now === 0
						? "The same as the text now."
						: `Compared with the text now: ${counts.then} only in this version, ${counts.now} added since.`,
			size: "lg",
			children: DialogBody(
				h,
				h.ol.attrs(sx(styles.runs)).children(
					runs.map((run, at) =>
						h.li
							.key(String(at))
							.attrs(sx(styles.run))
							.children(
								h.p
									.attrs(sx(styles.runLabel))
									.children(
										run.kind === "same"
											? `${run.blocks.length} ${run.blocks.length === 1 ? "block" : "blocks"} the same`
											: run.kind === "then"
												? "Only in this version"
												: "Added since",
									),
								run.kind !== "same" &&
									run.blocks.map((words, i) =>
										h.p
											.key(String(i))
											.attrs(sx(styles.words, run.kind === "now" && styles.gone))
											.children(words),
									),
							),
					),
				),
			),
			footer: [
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", DetailsMessage.ClosedCompare())
					.children("Close"),
				!props.archived &&
					model.compare !== null &&
					Button(h, { size: "sm" })
						.attrs(props.held ? { disabled: "" } : {})
						.on("click", DetailsMessage.ClickedVersion({ digest: model.compare.digest }))
						.children("Bring back"),
			],
		})
		return h.div
			.attrs(sx(styles.root))
			.children(
				...side,
				model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
				comparison,
			)
	},
})

import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { keyFor } from "./ui/uicontext/components/OwnKeys.ts"
import type { OwnKeys } from "./ui/uicontext/components/OwnKeys.ts"
import { Dialog } from "./ui/uicontext/components/Dialog.ts"
import type { Glyph } from "./ui/uicontext/components/domain/Glyph.ts"
import { GlyphView, NoOne } from "./ui/uicontext/components/Glyph.ts"
import { Kbd } from "./ui/uicontext/components/Kbd.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import type { IconName } from "./ui/uicontext/components/icons/paths.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { choice, color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import type { BotChoice, CycleListed, Label } from "./Kira.ts"
import { CopyText } from "./Clipboard.ts"
import { copying, ISSUE_COPIES } from "./IssueCopyKeys.ts"
import type { IssueCopy } from "./IssueCopyKeys.ts"
import { editIssues, fieldOf, setIssueLabels } from "./kira/Edits.ts"
import type { ManyEdit } from "./kira/Edits.ts"
import { EDITS_AT_ONCE } from "@kira/board/Api"
import { isMember } from "./Members.ts"
import type { Issue, IssueChange, Person } from "./Issue.ts"
import { PRIORITIES, priorityLabel, STATUSES, statusLabel } from "./Issue.ts"
import { delegateField, issueFields, labelChoices, personGlyph, issueKeyFor } from "./fields.ts"
import type { Project } from "./Project.ts"
import { projectRing } from "./Project.ts"
import { plural } from "./Plural.ts"

export const PaletteStep = Schema.Literals([
	"commands",
	"status",
	"priority",
	"assignee",
	"project",
	"cycle",
	"labels",
])
export type PaletteStep = typeof PaletteStep.Type

export const PaletteState = Schema.Struct({
	items: Schema.Array(Schema.String),
	step: PaletteStep,
	query: Schema.String,
	highlight: Schema.Int,
})
export type PaletteState = typeof PaletteState.Type

export const openPalette = (items: ReadonlyArray<string>): PaletteState => ({
	items,
	step: "commands",
	query: "",
	highlight: 0,
})

export interface PaletteEntry {
	readonly id: string
	readonly label: string
	readonly glyph: Glyph | "none" | undefined
	readonly key: string | undefined
	/** the shortcut the key is, when a person can change it (OwnKeys.ts) */
	readonly keyId?: string | undefined
	/** drawn where there's no glyph: what the command does, as the page's buttons show it */
	readonly icon?: IconName
	/** a label every issue it acts on has: picking it takes it off */
	readonly checked?: boolean
	readonly does:
		| { readonly step: Exclude<PaletteStep, "commands"> }
		| { readonly change: IssueChange }
		/** puts the label on every issue, or takes it off every one when all have it */
		| { readonly label: string; readonly removeOnly?: boolean }
		/** the one issue's link, key or git branch name, to the clipboard */
		| { readonly copy: IssueCopy }
		/** true archives, false restores */
		| { readonly archive: boolean }
}

/** What a label pick does to issues: on each, or off each when every one has it. */
export const labelsAfter = (
	issues: ReadonlyArray<{ readonly labels: ReadonlyArray<string> }>,
	label: string,
	removeOnly = false,
) => {
	const off = removeOnly || issues.every((issue) => issue.labels.includes(label))
	return (labels: ReadonlyArray<string>) =>
		off ? labels.filter((l) => l !== label) : labels.includes(label) ? labels : [...labels, label]
}

const glyphOf = (key: "status" | "priority", value: string) =>
	issueFields.find((f) => f.key === key)?.options?.find((o) => o.value === value)?.glyph

const digit = (index: number) => (index < 9 ? String(index + 1) : undefined)

export const paletteEntries = (
	state: PaletteState,
	/** what it acts on: whose they are decides "Assign to me" or "Unassign from me" */
	selected: ReadonlyArray<Pick<Issue, "assignee" | "labels" | "archived">>,
	people: ReadonlyArray<Person>,
	me: Person | undefined,
	projects: ReadonlyArray<Project>,
	labels: ReadonlyArray<Label> = [],
	bots: ReadonlyArray<BotChoice> = [],
	/** the workspace's cycles: with none open, no command of theirs is offered */
	cycles: ReadonlyArray<CycleListed> = [],
): ReadonlyArray<PaletteEntry> => {
	const open = cycles.filter((cycle) => !cycle.closed)
	const one = selected.length === 1
	const noun = one ? "issue" : `${selected.length} issues`
	switch (state.step) {
		case "commands": {
			const allMine = me !== undefined && selected.every((issue) => issue.assignee === me.email)
			return [
				{
					id: "assign",
					label: "Assign to…",
					glyph: "none",
					...issueKeyFor("assignee"),
					does: { step: "assignee" },
				},
				...(me === undefined
					? []
					: [
							{
								id: "me",
								label: allMine ? "Unassign from me" : "Assign to me",
								glyph: personGlyph(me),
								key: "i",
								does: { change: { assignee: allMine ? null : me.email } },
							} satisfies PaletteEntry,
						]),
				{
					id: "status",
					label: "Change status…",
					glyph: glyphOf("status", "in_progress"),
					...issueKeyFor("status"),
					does: { step: "status" },
				},
				{
					id: "priority",
					label: "Set priority…",
					glyph: glyphOf("priority", "high"),
					...issueKeyFor("priority"),
					does: { step: "priority" },
				},
				{
					id: "project",
					label: "Move to project…",
					glyph: projectRing("started"),
					...issueKeyFor("project"),
					does: { step: "project" },
				},
				...(open.length === 0
					? []
					: [
							{
								id: "cycle",
								label: "Put in cycle…",
								glyph: undefined,
								icon: "refresh",
								key: undefined,
								does: { step: "cycle" },
							} satisfies PaletteEntry,
						]),
				{
					id: "labels",
					label: "Add label…",
					glyph: undefined,
					icon: "tag",
					...issueKeyFor("labels"),
					does: { step: "labels" },
				},
				...(one
					? ISSUE_COPIES.map(
							({ id, copy, label }) =>
								({
									id,
									label,
									glyph: undefined,
									icon: copy === "link" ? "link" : "copy",
									key: undefined,
									does: { copy },
								}) satisfies PaletteEntry,
						)
					: []),
				selected.length > 0 && selected.every((issue) => issue.archived)
					? {
							id: "restore",
							label: `Restore ${noun}`,
							glyph: undefined,
							icon: "archive",
							key: undefined,
							does: { archive: false },
						}
					: {
							id: "archive",
							label: `Archive ${noun}`,
							glyph: undefined,
							icon: "archive",
							key: undefined,
							does: { archive: true },
						},
			]
		}
		// live labels, and an archived one an issue still has, so it can be taken off
		case "labels":
			return labelChoices(labels).flatMap(({ label, name }): ReadonlyArray<PaletteEntry> => {
				const held = selected.filter((issue) => issue.labels.includes(label.id)).length
				if (label.archived && held === 0) {
					return []
				}
				const checked = held > 0 && held === selected.length
				return [
					{
						id: label.id,
						label: label.archived && !checked ? `Remove ${name}` : name,
						glyph: { _tag: "Swatch", color: choice[label.color] },
						key: undefined,
						checked,
						does: { label: label.id, removeOnly: label.archived },
					},
				]
			})
		// Projects and people have no key: their names are typed to find them, and a name
		// may start with a digit. A key there would move every selected issue on the first letter.
		case "project":
			return [
				{
					id: ":none",
					label: "No project",
					glyph: "none",
					key: undefined,
					does: { change: { project: null } },
				},
				...projects.map((project) => ({
					id: project.id,
					label: project.title,
					glyph: projectRing(project.status),
					key: undefined,
					does: { change: { project: project.id } },
				})),
			]
		case "cycle":
			return [
				{
					id: ":none",
					label: "No cycle",
					glyph: "none",
					key: undefined,
					does: { change: { cycle: null } },
				},
				...open.map(
					(cycle) =>
						({
							id: cycle.id,
							label: cycle.name,
							glyph: undefined,
							icon: "refresh",
							key: undefined,
							does: { change: { cycle: cycle.id } },
						}) satisfies PaletteEntry,
				),
			]
		case "status":
			return STATUSES.filter((status) => status !== "duplicate").map((status, index) => ({
				id: status,
				label: statusLabel[status],
				glyph: glyphOf("status", status),
				key: digit(index),
				does: { change: { status } },
			}))
		case "priority":
			return [...PRIORITIES.filter((p) => p !== "none"), "none" as const].map(
				(priority, index) => ({
					id: priority,
					label: priorityLabel[priority],
					glyph: priority === "none" ? undefined : glyphOf("priority", priority),
					key: digit(index),
					does: { change: { priority } },
				}),
			)
		case "assignee":
			return [
				{
					id: ":none",
					label: "No assignee",
					glyph: "none",
					key: undefined,
					does: { change: { assignee: null } },
				},
				...people.flatMap((person) =>
					isMember(person)
						? [
								{
									id: person.email,
									label: person.name,
									glyph: personGlyph(person),
									key: undefined,
									does: { change: { assignee: person.email } },
								},
							]
						: [],
				),
				// the bots that can be given work, after the people: one picked leaves the assignee be
				...(delegateField(bots).options ?? []).map((bot) => ({
					id: bot.value,
					label: bot.label,
					glyph: bot.glyph,
					key: undefined,
					does: { change: { delegate: bot.value } },
				})),
			]
	}
}

/** An issue a pick acts on, as the page shows it, and what its outcome is named by. */
/** The labels a read gave, none while it's on its way. */
export const labelsOf = (labels: AsyncResult.AsyncResult<ReadonlyArray<Label>, unknown>) =>
	AsyncResult.isSuccess(labels) ? labels.value : []

interface PaletteTarget {
	readonly request: string
	readonly shown: Omit<Issue, "projectTitle" | "subIssues" | "subIssuesDone">
}

/**
 * What a picked entry runs on its issues, each run with the requests it answers: a change or an
 * archive is one ask for many issues at once (KIR-1407); labels are set on each issue it changes;
 * a copy puts the one issue's link or key on the clipboard, and answers no request.
 */
export const paletteRuns = (
	does: Exclude<PaletteEntry["does"], { readonly step: unknown }>,
	targets: ReadonlyArray<PaletteTarget>,
	prefix: string,
) => {
	if ("change" in does) {
		const { description: _, ...change } = does.change
		const { field, to } = fieldOf(change)
		return together(
			targets.map(({ request, shown }) => ({
				request,
				id: shown.id,
				number: shown.number,
				field,
				was: shown[field],
				to,
			})),
			false,
		)
	}
	if ("label" in does) {
		const after = labelsAfter(
			targets.map(({ shown }) => shown),
			does.label,
			does.removeOnly,
		)
		return targets.flatMap(({ request, shown }) => {
			const to = after(shown.labels)
			return to.length === shown.labels.length
				? []
				: [{ requests: [request], run: setIssueLabels(request, shown, to) }]
		})
	}
	if ("archive" in does) {
		return together(
			targets.flatMap(({ request, shown }) =>
				shown.archived === does.archive
					? []
					: [
							{
								request,
								id: shown.id,
								number: shown.number,
								field: "archived" as const,
								was: !does.archive,
								to: does.archive,
							},
						],
			),
			does.archive,
		)
	}
	const [first] = targets
	if (first === undefined) {
		return []
	}
	return [{ requests: [], run: CopyText.make(copying(does.copy, prefix, first.shown)) }]
}

/** A change to many issues, as few asks as the board takes them in. */
export const together = (edits: ReadonlyArray<ManyEdit>, archived: boolean) =>
	Array.from({ length: Math.ceil(edits.length / EDITS_AT_ONCE) }, (_, at) => {
		const some = edits.slice(at * EDITS_AT_ONCE, (at + 1) * EDITS_AT_ONCE)
		return { requests: some.map(({ request }) => request), run: editIssues(some, archived) }
	})

export const shownEntries = (entries: ReadonlyArray<PaletteEntry>, query: string) => {
	const q = query.trim().toLowerCase()
	return q === "" ? entries : entries.filter((entry) => entry.label.toLowerCase().includes(q))
}

/** The palette's field: focused by its page as the palette opens and at each step, as it is drawn anew. */
export const PaletteField = Html.ref("ActionsPalette.field", "input")

export const paletteHint: Record<PaletteStep, string> = {
	commands: "Type a command or search…",
	status: "Change status…",
	priority: "Set priority…",
	assignee: "Assign to…",
	project: "Move to project…",
	cycle: "Put in cycle…",
	labels: "Add label…",
}

const styles = stylex.create({
	dialog: { alignSelf: "start", marginBlockStart: "12vh" },
	head: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		paddingBlock: "12px 0",
		paddingInline: 16,
	},
	count: {
		paddingBlock: 2,
		paddingInline: 8,
		borderRadius: 6,
		backgroundColor: color.hover,
		color: color.muted,
		fontSize: font.meta,
		fontWeight: 500,
	},
	input: {
		width: "100%",
		boxSizing: "border-box",
		height: 48,
		paddingInline: 16,
		borderWidth: 0,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
		outline: "none",
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.prose,
	},
	section: {
		margin: 0,
		paddingBlock: "10px 4px",
		paddingInline: 16,
		color: color.muted,
		fontSize: font.meta,
		fontWeight: 500,
	},
	list: {
		listStyle: "none",
		margin: 0,
		padding: 6,
		paddingBlockStart: 0,
		display: "flex",
		flexDirection: "column",
	},
	entry: {
		display: "flex",
		alignItems: "center",
		gap: 12,
		width: "100%",
		height: 40,
		paddingInline: 12,
		borderWidth: 0,
		borderRadius: 8,
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.base,
		fontWeight: 500,
		textAlign: "start",
		cursor: "pointer",
	},
	highlighted: { backgroundColor: color.hover },
	mark: { display: "grid", placeItems: "center", width: 16, flexShrink: 0, color: color.muted },
	label: { flexGrow: 1 },
	note: { margin: 0, paddingBlock: 14, paddingInline: 16, color: color.muted, fontSize: font.base },
})

interface PaletteMessages<M> {
	readonly closed: M
	readonly typed: (query: string) => M
	readonly moved: (highlight: number) => M
	readonly chose: (id: string) => M
}

/**
 * The entries with the keys this person has for them. A key of the palette's own that they gave to
 * another entry is that entry's.
 */
export const ownEntries = (
	own: OwnKeys | undefined,
	entries: ReadonlyArray<PaletteEntry>,
): ReadonlyArray<PaletteEntry> => {
	const taken = new Set(
		entries.flatMap(({ key, keyId }) =>
			key === undefined || keyId === undefined ? [] : [keyFor(own, keyId, key)],
		),
	)
	return entries.map((entry) =>
		entry.key === undefined
			? entry
			: entry.keyId === undefined
				? { ...entry, key: taken.has(entry.key) ? undefined : entry.key }
				: { ...entry, key: keyFor(own, entry.keyId, entry.key) },
	)
}

/** A key pressed in the palette's field, as the field's handler is given it. */
type KeyPress = {
	readonly key: string
	readonly ctrl?: boolean
	readonly meta?: boolean
	readonly alt?: boolean
	readonly composing?: boolean
}

/**
 * Whether a press is a hint letter's: the letter alone. Held with Ctrl, Cmd or Alt it is the
 * browser's or the system's (print, save, select all), and chooses nothing here.
 */
const isHintPress = (press: KeyPress): boolean =>
	press.ctrl !== true && press.meta !== true && press.alt !== true

export const ActionsPalette = <M>(
	h: Html.H<M>,
	state: PaletteState,
	entries: ReadonlyArray<PaletteEntry>,
	messages: PaletteMessages<M>,
) => {
	const shown = shownEntries(entries, state.query)
	const highlight = Math.min(state.highlight, Math.max(0, shown.length - 1))
	const count = plural(state.items.length, "issue")
	const listId = h.id("palette")
	const keys = (press: KeyPress) => {
		const { key } = press
		// a key the input method is using is the input method's: the Enter that settles a
		// composed word must not choose whatever is highlighted
		if (press.composing === true) {
			return undefined
		}
		if (key === "ArrowDown") {
			return messages.moved((highlight + 1) % Math.max(1, shown.length))
		}
		if (key === "ArrowUp") {
			return messages.moved((highlight - 1 + shown.length) % Math.max(1, shown.length))
		}
		if (shown.length > 0 && (key === "Home" || key === "End")) {
			return messages.moved(key === "Home" ? 0 : shown.length - 1)
		}
		if (key === "Enter") {
			const entry = shown[highlight]
			return entry === undefined ? undefined : messages.chose(entry.id)
		}
		if (state.query === "" && isHintPress(press)) {
			const entry = entries.find((e) => e.key !== undefined && e.key === key.toLowerCase())
			return entry === undefined ? undefined : messages.chose(entry.id)
		}
		return undefined
	}
	return Dialog(h, {
		key: "actions",
		open: true,
		onOpenChange: (open) => (open ? undefined : messages.closed),
		title: `Actions for ${count}`,
		hideTitle: true,
		size: "lg",
		style: styles.dialog,
		children: [
			state.step === "commands"
				? null
				: h.div.attrs(sx(styles.head)).children(h.span.attrs(sx(styles.count)).children(count)),
			h.input
				.attrs({
					type: "text",
					placeholder: paletteHint[state.step],
					"aria-label": paletteHint[state.step],
					// the field keeps the focus while the keys move through its list: said as such, so
					// a screen reader reads each choice as it is reached
					role: "combobox",
					"aria-haspopup": "listbox",
					"aria-autocomplete": "list",
					"aria-expanded": shown.length === 0 ? "false" : "true",
					"aria-controls": shown.length === 0 ? undefined : listId,
					"aria-activedescendant":
						shown[highlight] === undefined ? undefined : `${listId}-${highlight}`,
					autocomplete: "off",
					...sx(styles.input),
				})
				.ref(PaletteField)
				.value(state.query)
				.on("input", ({ value }) => messages.typed(value))
				.on("keydown", keys, { preventDefault: true }),
			state.step === "commands" && h.p.attrs(sx(styles.section)).children(count),
			shown.length === 0
				? h.p.attrs(sx(styles.note)).children("No matches")
				: h.ul
						.attrs({
							id: listId,
							role: "listbox",
							"aria-label": paletteHint[state.step],
							...sx(styles.list),
						})
						.children(
							shown.map((entry, index) =>
								h.li
									.key(entry.id)
									.attrs({ role: "presentation" })
									.children(
										h.button
											.attrs({
												type: "button",
												id: `${listId}-${index}`,
												role: "option",
												"aria-selected": index === highlight ? "true" : "false",
												tabindex: "-1",
												...sx(styles.entry, index === highlight && styles.highlighted),
											})
											.on("pointermove", messages.moved(index))
											.on("click", messages.chose(entry.id))
											.children(
												h.span
													.attrs(sx(styles.mark))
													.children(
														entry.glyph === "none"
															? NoOne(h, entry.label, 14)
															: entry.glyph !== undefined
																? GlyphView(h, entry.glyph, 14)
																: entry.icon !== undefined
																	? FrameIcon(h, entry.icon, 14)
																	: "–",
													),
												h.span.attrs(sx(styles.label)).children(entry.label),
												entry.key === undefined ? null : Kbd(h, entry.key.toUpperCase()),
												entry.checked === true ? FrameIcon(h, "check", 14) : null,
											),
									),
							),
						),
		],
	})
}

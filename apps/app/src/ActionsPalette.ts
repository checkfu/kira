import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Dialog } from "./ui/uicontext/components/Dialog.ts"
import type { Glyph } from "./ui/uicontext/components/domain/Glyph.ts"
import { GlyphView, NoOne } from "./ui/uicontext/components/Glyph.ts"
import { Kbd } from "./ui/uicontext/components/Kbd.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { isMember } from "./Members.ts"
import type { Issue, IssueChange, Person } from "./Issue.ts"
import { PRIORITIES, priorityLabel, STATUSES, statusLabel } from "./Issue.ts"
import { issueFields, personGlyph, issueKeyFor } from "./fields.ts"
import type { Project } from "./Project.ts"
import { projectRing } from "./Project.ts"
import { text } from "./text.stylex.ts"

export const PaletteStep = Schema.Literals([
	"commands",
	"status",
	"priority",
	"assignee",
	"project",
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
	readonly does:
		| { readonly step: Exclude<PaletteStep, "commands"> }
		| { readonly change: IssueChange }
}

const glyphOf = (key: "status" | "priority", value: string) =>
	issueFields.find((f) => f.key === key)?.options?.find((o) => o.value === value)?.glyph

const digit = (index: number) => (index < 9 ? String(index + 1) : undefined)

export const paletteEntries = (
	state: PaletteState,
	/** what it acts on: whose they are decides "Assign to me" or "Unassign from me" */
	selected: ReadonlyArray<Pick<Issue, "assignee">>,
	people: ReadonlyArray<Person>,
	me: Person | undefined,
	projects: ReadonlyArray<Project>,
): ReadonlyArray<PaletteEntry> => {
	switch (state.step) {
		case "commands": {
			const allMine = me !== undefined && selected.every((issue) => issue.assignee === me.email)
			return [
				{
					id: "assign",
					label: "Assign to…",
					glyph: "none",
					key: issueKeyFor("assignee"),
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
					key: issueKeyFor("status"),
					does: { step: "status" },
				},
				{
					id: "priority",
					label: "Set priority…",
					glyph: glyphOf("priority", "high"),
					key: issueKeyFor("priority"),
					does: { step: "priority" },
				},
				{
					id: "project",
					label: "Move to project…",
					glyph: projectRing("started"),
					key: issueKeyFor("project"),
					does: { step: "project" },
				},
			]
		}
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
			]
	}
}

export const shownEntries = (entries: ReadonlyArray<PaletteEntry>, query: string) => {
	const q = query.trim().toLowerCase()
	return q === "" ? entries : entries.filter((entry) => entry.label.toLowerCase().includes(q))
}

export const paletteHint: Record<PaletteStep, string> = {
	commands: "Type a command or search…",
	status: "Change status…",
	priority: "Set priority…",
	assignee: "Assign to…",
	project: "Move to project…",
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
		fontSize: 12,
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
		fontSize: text.body,
	},
	section: {
		margin: 0,
		paddingBlock: "10px 4px",
		paddingInline: 16,
		color: color.muted,
		fontSize: 12,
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
		fontSize: text.base,
		fontWeight: 500,
		textAlign: "start",
		cursor: "pointer",
	},
	highlighted: { backgroundColor: color.hover },
	mark: { display: "grid", placeItems: "center", width: 16, flexShrink: 0, color: color.muted },
	label: { flexGrow: 1 },
	note: { margin: 0, paddingBlock: 14, paddingInline: 16, color: color.muted, fontSize: text.base },
})

export interface PaletteMessages<M> {
	readonly closed: M
	readonly typed: (query: string) => M
	readonly moved: (highlight: number) => M
	readonly chose: (id: string) => M
}

export const ActionsPalette = <M>(
	h: Html.H<M>,
	state: PaletteState,
	entries: ReadonlyArray<PaletteEntry>,
	messages: PaletteMessages<M>,
) => {
	const shown = shownEntries(entries, state.query)
	const highlight = Math.min(state.highlight, Math.max(0, shown.length - 1))
	const count = `${state.items.length} ${state.items.length === 1 ? "issue" : "issues"}`
	const listId = h.id("palette")
	const keys = ({ key }: { readonly key: string }) => {
		if (key === "ArrowDown") {
			return messages.moved((highlight + 1) % Math.max(1, shown.length))
		}
		if (key === "ArrowUp") {
			return messages.moved((highlight - 1 + shown.length) % Math.max(1, shown.length))
		}
		if (key === "Enter") {
			const entry = shown[highlight]
			return entry === undefined ? undefined : messages.chose(entry.id)
		}
		if (state.query === "") {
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
					"aria-controls": listId,
					"aria-activedescendant":
						shown[highlight] === undefined ? undefined : `${listId}-${highlight}`,
					autocomplete: "off",
					autofocus: "",
					...sx(styles.input),
				})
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
															: entry.glyph === undefined
																? "–"
																: GlyphView(h, entry.glyph, 14),
													),
												h.span.attrs(sx(styles.label)).children(entry.label),
												entry.key === undefined ? null : Kbd(h, entry.key.toUpperCase()),
											),
									),
							),
						),
		],
	})
}

import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Menu } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import {
	ChoicePicker,
	choicePickerStyle,
	digitPick,
} from "./ui/uicontext/components/ChoicePicker.ts"
import { choiceItems } from "./ui/uicontext/components/Detail.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { GlyphView, NoOne } from "./ui/uicontext/components/Glyph.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import type { FrameIconName } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { text } from "./text.stylex.ts"
import { color, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { Status } from "@kira/board/Issues"
import { Priority } from "@kira/board/Values"
import type { IssueChange, Person } from "./Issue.ts"
import type { AgentChoice } from "./Kira.ts"
import {
	assigneeField,
	delegateField,
	originalField,
	parentField,
	issueFields,
	projectField,
} from "./fields.ts"
import type { Project } from "./Project.ts"

const NONE = ":none"

export const PickerKey = Schema.Literals([
	"status",
	"priority",
	"assignee",
	"delegate",
	"project",
	"original",
	"parent",
	// a link to add: what the other issue is to this one
	"blocks",
	"blocked_by",
	"relates",
	// the menu of what isn't set yet: picking one opens its own picker
	"add",
])
/** The pickers that add a link rather than set a field. */
export const linking = (key: PickerKey | undefined) =>
	key === "blocks" || key === "blocked_by" || key === "relates"
/** The pickers that name another issue, found by a search as one types. */
export const pickingIssue = (key: PickerKey | undefined) =>
	key === "original" || key === "parent" || linking(key)
export type PickerKey = typeof PickerKey.Type

export const PickerState = Schema.NullOr(Schema.Struct({ key: PickerKey, query: Schema.String }))
export type PickerState = typeof PickerState.Type
export const closedPicker: PickerState = null
export const openPicker = (key: PickerKey): PickerState => ({ key, query: "" })

export interface PickerMessages<M> {
	readonly opened: (key: PickerKey) => M
	readonly closed: M
	readonly typed: (query: string) => M
	readonly picked: (value: string) => M
}

const decodeStatus = Schema.decodeUnknownOption(Status)
const decodePriority = Schema.decodeUnknownOption(Priority)
const decodeKey = Schema.decodeUnknownOption(PickerKey)

export const pickedChange = (picking: PickerKey | null, value: string): IssueChange | undefined => {
	if (picking === "status") {
		const status = decodeStatus(value)
		return status._tag === "Some" ? { status: status.value } : undefined
	}
	if (picking === "priority") {
		const priority = decodePriority(value === NONE ? "none" : value)
		return priority._tag === "Some" ? { priority: priority.value } : undefined
	}
	if (picking === "assignee") {
		return { assignee: value === NONE ? null : value }
	}
	if (picking === "delegate") {
		return { delegate: value === NONE ? null : value }
	}
	if (picking === "project") {
		return { project: value === NONE ? null : value }
	}
	if (picking === "original") {
		return { original: value === NONE ? null : value }
	}
	if (picking === "parent") {
		return { parent: value === NONE ? null : value }
	}
	return undefined
}

const styles = stylex.create({
	chips: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" },
	rows: { display: "flex", flexDirection: "column" },
	button: {
		display: "inline-flex",
		alignItems: "center",
		gap: 8,
		height: 28,
		borderWidth: 0,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.fg,
		fontFamily: "inherit",
		fontSize: text.base,
		fontWeight: 500,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	chip: {
		paddingInline: 10,
		borderRadius: 999,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	row: {
		width: "100%",
		height: 32,
		paddingInline: space.sm,
		borderRadius: 6,
		textAlign: "start",
		fontSize: text.base,
	},
	empty: { color: color.muted },
	icon: { display: "grid", placeItems: "center" },
	positioner: {
		zIndex: 60,
		margin: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		overflow: "visible",
		color: "inherit",
	},
	popup: { outline: { default: "none", ":focus": "none", ":focus-visible": "none" } },
})

/** The icon of a property that isn't set, where its value's own would be. */
const UNSET_ICON: Partial<Record<PickerKey, FrameIconName>> = {
	project: "target",
	delegate: "bot",
	parent: "issues",
	original: "copy",
}

/** An issue a picker offers: its id, and its key and title as shown. */
export interface IssueChoice {
	readonly id: string
	readonly label: string
}

export const IssuePickers = <M>(
	h: Html.H<M>,
	options: {
		readonly status: Status
		readonly priority: Priority
		readonly assignee: string | null
		readonly project: string | null
		/**
		 * Where the page offers an agent to do the issue: the agents that can
		 * be given work, and the one doing it now.
		 */
		readonly delegation?: {
			readonly delegate: string | null
			readonly agents: ReadonlyArray<AgentChoice>
		}
		/**
		 * Where the page offers "Parent" and "Duplicate of": the issues named
		 * now, and the issues the picker's search found.
		 */
		readonly related?: {
			readonly parent: IssueChoice | null
			readonly original: IssueChoice | null
			readonly candidates: ReadonlyArray<IssueChoice>
		}
		readonly people: ReadonlyArray<Person>
		readonly projects: ReadonlyArray<Project>
		readonly state: PickerState
		readonly messages: PickerMessages<M>
		readonly look: "chips" | "rows"
		readonly after?: View.Input<M, never> | undefined
	},
) => {
	const { state, messages, look } = options
	const related = options.related
	// the issue named now stays a choice while the search looks elsewhere
	const choices = (named: IssueChoice | null | undefined) => [
		...(named === null ||
		named === undefined ||
		related?.candidates.some((c) => c.id === named.id) === true
			? []
			: [named]),
		...(related?.candidates ?? []),
	]
	const fields = [
		...issueFields,
		assigneeField(options.people),
		delegateField(options.delegation?.agents ?? [], options.delegation?.delegate ?? null),
		projectField(options.projects),
		parentField(choices(related?.parent)),
		originalField(choices(related?.original)),
	]
	const field = (key: PickerKey) => fields.find((f) => f.key === key)
	const picking = state === null ? undefined : field(state.key)
	const current =
		state?.key === "status"
			? options.status
			: state?.key === "assignee"
				? options.assignee
				: state?.key === "delegate"
					? (options.delegation?.delegate ?? null)
					: state?.key === "project"
						? options.project
						: state?.key === "original"
							? (related?.original?.id ?? null)
							: state?.key === "parent"
								? (related?.parent?.id ?? null)
								: options.priority === "none"
									? null
									: options.priority
	// what "Add" offers: the properties an issue may have that this one doesn't yet
	const unset: ReadonlyArray<{ readonly value: PickerKey; readonly label: string }> = [
		...(options.delegation !== undefined && options.delegation.delegate === null
			? [{ value: "delegate" as const, label: "Delegate to an agent" }]
			: []),
		...(related !== undefined && related.parent === null
			? [{ value: "parent" as const, label: "Parent issue" }]
			: []),
		...(related !== undefined && related.original === null && options.status !== "duplicate"
			? [{ value: "original" as const, label: "Duplicate of" }]
			: []),
	]
	const adding = state?.key === "add"
	const items = adding
		? unset.filter(({ label }) => label.toLowerCase().includes(state.query.trim().toLowerCase()))
		: picking === undefined
			? []
			: choiceItems(picking, current, NONE)
	const triggerId = h.id("picker")

	return Menu(h, {
		key: "pickers-menu",
		props: {
			open: adding || picking !== undefined,
			triggerId: adding || picking !== undefined ? triggerId : null,
			items,
			query: state?.query ?? "",
			autoHighlight: "always",
			side: "bottom",
			align: "start",
			sideOffset: 4,
		},
		onEmit: only({
			// the menu asks to close after a pick too; in rows the pick itself decides (a value closes
			// the picker, a pick from "Add" opens the next one), so only the other closes are followed
			RequestedClose: ({ reason }) =>
				look === "rows" && reason === "item-press" ? undefined : messages.closed,
			RequestedQuery: ({ query }) => {
				const value = digitPick(items, NONE, state?.query ?? "", query)
				return value === undefined || adding ? messages.typed(query) : messages.picked(value)
			},
			// a pick from "Add" opens that property's own picker; any other is the property's new value
			Picked: ({ value }) => {
				const key = adding ? decodeKey(value) : undefined
				return key?._tag === "Some" ? messages.opened(key.value) : messages.picked(value)
			},
		}),
		view: (menu) => {
			const trigger = (key: PickerKey, value: string, empty: string) => {
				const property = field(key)
				const option = property?.options?.find((o) => o.value === value)
				const button = h.button.attrs({
					type: "button",
					"aria-haspopup": "menu",
					"aria-label": `${property?.label ?? key}: ${option?.label ?? empty}`,
					id: state?.key === key ? triggerId : undefined,
					...sx(styles.button, look === "chips" ? styles.chip : styles.row),
				})
				return (
					state?.key === key
						? menu.trigger({ element: button })
						: button.on("click", messages.opened(key))
				).children(
					option?.glyph === undefined
						? key === "assignee"
							? NoOne(h, empty)
							: key === "priority"
								? h.span
										.attrs(sx(styles.empty, styles.icon))
										.children(GlyphView(h, { _tag: "Bars", level: 0, label: empty }, 14))
								: h.span
										.attrs(sx(styles.empty, styles.icon))
										.children(FrameIcon(h, UNSET_ICON[key] ?? "plus", 14))
						: GlyphView(h, option.glyph, 14),
					h.span.attrs(sx(option === undefined && styles.empty)).children(option?.label ?? empty),
				)
			}
			const shown = (key: PickerKey, set: boolean) => look === "chips" || set || state?.key === key
			const addButton = h.button.attrs({
				type: "button",
				"aria-haspopup": "menu",
				"aria-label": "Add a property",
				id: adding ? triggerId : undefined,
				...sx(styles.button, styles.row),
			})
			return h.div.attrs(sx(look === "chips" ? styles.chips : styles.rows)).children(
				trigger("status", options.status, "Status"),
				trigger("priority", options.priority, "Priority"),
				trigger("assignee", options.assignee ?? "", "Assign"),
				// in rows, what isn't set waits behind "Add": a row shows once it is set, or while it is being picked
				options.delegation !== undefined &&
					shown("delegate", options.delegation.delegate !== null) &&
					trigger("delegate", options.delegation.delegate ?? "", "Delegate to an agent"),
				trigger("project", options.project ?? "", "Project"),
				related !== undefined &&
					shown("parent", related.parent !== null) &&
					trigger("parent", related.parent?.id ?? "", "No parent"),
				related !== undefined &&
					shown("original", related.original !== null || options.status === "duplicate") &&
					trigger(
						"original",
						related.original?.id ?? "",
						// a duplicate kept from before, with no original: say what's missing, not "Not a duplicate"
						options.status === "duplicate" ? "Duplicate of an unknown issue" : "Not a duplicate",
					),
				look === "rows" &&
					unset.length > 0 &&
					(adding
						? menu.trigger({ element: addButton })
						: addButton.on("click", messages.opened("add"))
					).children(
						h.span.attrs(sx(styles.empty, styles.icon)).children(FrameIcon(h, "plus", 14)),
						h.span.attrs(sx(styles.empty)).children("Add"),
					),
				menu
					.positioner(h.div)
					.attrs(sx(styles.positioner))
					.children(
						menu
							.popup(h.div)
							.attrs(sx(choicePickerStyle.popup, styles.popup))
							.children(
								...ChoicePicker(h, menu, {
									label: adding ? "Add a property" : (picking?.label ?? ""),
									placeholder: adding
										? "Add…"
										: picking === undefined
											? ""
											: `Change ${picking.label.toLowerCase()}…`,
									items: items.map((item) => ({
										...item,
										glyph: picking?.options?.find((o) => o.value === item.value)?.glyph,
									})),
									none: NONE,
									empty: "No matches",
								}),
							),
					),
				options.after,
			)
		},
	})
}

import { Option } from "effect"
import type { Day } from "@kira/board/Values"
import { paletteEntries, openPalette } from "../ActionsPalette.ts"
import type { PaletteEntry } from "../ActionsPalette.ts"
import { dayLabel, todayIso } from "../Dates.ts"
import { issueFields } from "../fields.ts"
import type { Issue } from "../Issue.ts"
import { dayFromIso } from "../Project.ts"
import type { Glyph } from "../ui/uicontext/components/domain/Glyph.ts"
import type { RecordMenu } from "../ui/uicontext/components/RecordMenu.core.ts"

// The menu a right click (a long press on a phone, the Menu key) opens on an issue's row: its fields'
// choices, which the list's own edits set, then these. What a pick does is what the actions palette
// does for the same command, so a row's menu and "Actions" never differ.

const DUE = "due"
const NO_DAY = "none"
const OPEN_TAB = "open-tab"
const MAKE_COPY = "make-copy"
const STAR = "star"

/** What a pick of the app's own entries asks for. */
type RowPick =
	| {
			readonly _tag: "Command"
			readonly does: Exclude<PaletteEntry["does"], { readonly step: unknown }>
	  }
	| { readonly _tag: "Star"; readonly on: boolean }
	| { readonly _tag: "OpenTab" }
	| { readonly _tag: "Copy" }

const icon = (name: NonNullable<Extract<Glyph, { readonly _tag: "Text" }>["icon"]>): Glyph => ({
	_tag: "Text",
	text: "",
	icon: name,
})

const optionGlyph = (field: string, value: string) =>
	issueFields.find((each) => each.key === field)?.options?.find((option) => option.value === value)
		?.glyph

/** The mark before each field, as the row or the palette shows it. */
const glyphs = {
	status: optionGlyph("status", "in_progress") ?? icon("form"),
	priority: optionGlyph("priority", "high") ?? icon("form"),
	assignee: icon("person"),
	labels: icon("tag"),
	project: icon("cube"),
} satisfies Record<string, Glyph>

/** The day so many days from today, as an issue's due day is kept. */
const dayAfter = (days: number): Day | null => {
	const day = new Date()
	day.setDate(day.getDate() + days)
	return dayFromIso(todayIso(day))
}

/** The due days a row's menu offers; any other is set on the issue's page. */
const DUE_DAYS = [
	{ label: "Today", days: 0 },
	{ label: "Tomorrow", days: 1 },
	{ label: "In a week", days: 7 },
	{ label: "In two weeks", days: 14 },
]

type Acted = Pick<Issue, "id" | "due" | "assignee" | "labels" | "archived">

const allStarred = (issues: ReadonlyArray<Acted>, starred: ReadonlySet<string>) =>
	issues.length > 0 && issues.every((issue) => starred.has(issue.id))

/** The palette's commands for these issues; the menu takes the ones it names. */
const commands = (issues: ReadonlyArray<Acted>) =>
	paletteEntries(openPalette(issues.map((issue) => issue.id)), issues, [], undefined, [])

/** The entries for the issues the menu is open on: one, or every selected one. */
export const rowMenu = (
	issues: ReadonlyArray<Acted>,
	starred: ReadonlySet<string>,
	/** the reader may only look: what changes an issue is left out */
	looking = false,
): RecordMenu => {
	const one = issues.length === 1
	const due = issues[0]?.due ?? null
	const shared = issues.every((issue) => issue.due === due)
	const archives = commands(issues).find((each) => each.id === "archive" || each.id === "restore")
	return {
		fields: looking ? [] : ["status", "priority", "assignee", "labels", "project"],
		glyphs,
		entries: [
			...(looking
				? []
				: ([
						{
							_tag: "Submenu",
							value: "due-date",
							label: "Due date",
							glyph: icon("calendar"),
							entries: [
								{
									_tag: "Radio",
									group: DUE,
									value:
										issues.length === 0 || !shared ? null : due === null ? NO_DAY : String(due),
									options: [
										{ value: NO_DAY, label: "No due date" },
										...DUE_DAYS.flatMap(({ label, days }) => {
											const day = dayAfter(days)
											return day === null
												? []
												: [{ value: String(day), label, description: dayLabel(day) ?? "" }]
										}),
									],
								},
							],
						},
						{ _tag: "Separator" },
					] as const)),
			// a link, a key and a tab are one issue's
			...(one
				? ([
						{ _tag: "Item", value: "copy-link", label: "Copy link", glyph: icon("link") },
						{ _tag: "Item", value: "copy-id", label: "Copy key", glyph: icon("copy") },
						{ _tag: "Item", value: OPEN_TAB, label: "Open in new tab", glyph: icon("open") },
						...(looking
							? []
							: ([
									{ _tag: "Item", value: MAKE_COPY, label: "Make a copy", glyph: icon("copy") },
								] as const)),
						{ _tag: "Separator" },
					] as const)
				: []),
			{
				_tag: "Item",
				value: STAR,
				label: allStarred(issues, starred) ? "Remove from favorites" : "Favorite",
				glyph: icon("star"),
			},
			...(looking || archives === undefined
				? []
				: ([
						{
							_tag: "Item",
							value: archives.id,
							label: archives.id === "restore" ? "Restore" : "Archive",
							glyph: icon("archive"),
						},
					] as const)),
		],
	}
}

/** What a pick in the menu does to the issues it was for. */
export const rowPick = (
	action: string,
	issues: ReadonlyArray<Acted>,
	starred: ReadonlySet<string>,
): Option.Option<RowPick> => {
	if (action === STAR) {
		return Option.some({ _tag: "Star", on: !allStarred(issues, starred) })
	}
	if (action === OPEN_TAB) {
		return Option.some({ _tag: "OpenTab" })
	}
	if (action === MAKE_COPY) {
		return issues.length === 1 ? Option.some({ _tag: "Copy" }) : Option.none()
	}
	if (action.startsWith(`${DUE}:`)) {
		const day = action.slice(DUE.length + 1)
		return Option.some({
			_tag: "Command",
			does: { change: { due: day === NO_DAY ? null : Number(day) } },
		})
	}
	const does = commands(issues).find((each) => each.id === action)?.does
	return does === undefined || "step" in does
		? Option.none()
		: Option.some({ _tag: "Command", does })
}

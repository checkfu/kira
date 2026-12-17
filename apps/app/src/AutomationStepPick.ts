import { actionsOf, CATALOG_APPS, catalogAction } from "@kira/board/ActCatalog"
import type { FlatEntry, MenuEntry } from "./ui/uicontext/components/Menu.core.ts"
import type { FormKind } from "./AutomationForm.ts"
import { KIND_WORDS } from "./AutomationForm.ts"

// Picking a step to add: the app first, then one of its actions, as picking what starts an
// automation is the app first, then its event. Kira's own apps list what an automation can do in
// them; "Flow" holds what steers a run, and "Outside" what reaches beyond Kira.

/** What steers a run: the kinds that are no app's. */
const FLOW: ReadonlyArray<FormKind> = [
	"agent",
	"chat",
	"wait",
	"if",
	"decide",
	"approve",
	"loop",
	"sub",
	"transform",
	"filter",
	"parallel",
	"end",
]

/** What reaches beyond Kira: the app action, a web request, and code. */
const OUTSIDE: ReadonlyArray<FormKind> = ["tool", "web", "code"]

const ACT = "act:"

/** What a pick is: a kind of step, and for an action in Kira, its command. */
interface StepPick {
	readonly kind: FormKind
	readonly command?: string
}

/** The picker's entries: each app with its actions, then Flow and Outside. */
export const stepEntries = (last: boolean): ReadonlyArray<MenuEntry> => {
	const kinds = (held: ReadonlyArray<FormKind>): ReadonlyArray<FlatEntry> =>
		held.flatMap((kind) =>
			kind === "end" && !last
				? []
				: [{ _tag: "Item" as const, value: kind, label: KIND_WORDS[kind] }],
		)
	return [
		...CATALOG_APPS.map((app) => ({
			_tag: "Submenu" as const,
			value: `app-${app.key}`,
			label: app.name,
			entries: actionsOf(app.key).map((each) => ({
				_tag: "Item" as const,
				value: `${ACT}${each.command}`,
				label: each.name,
			})),
		})),
		{ _tag: "Separator" as const },
		{ _tag: "Submenu" as const, value: "flow", label: "Flow", entries: kinds(FLOW) },
		{ _tag: "Submenu" as const, value: "outside", label: "Outside Kira", entries: kinds(OUTSIDE) },
	]
}

/** What an item of the picker stands for; none for a value it never listed. */
export const stepPicked = (value: string): StepPick | undefined => {
	if (value.startsWith(ACT)) {
		const command = value.slice(ACT.length)
		return catalogAction(command) === undefined ? undefined : { kind: "act", command }
	}
	const kind = [...FLOW, ...OUTSIDE].find((each) => each === value)
	return kind === undefined ? undefined : { kind }
}

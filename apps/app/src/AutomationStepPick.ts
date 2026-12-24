import { actionsOf, CATALOG_APPS, catalogAction } from "@kira/board/ActCatalog"
import type { FlatEntry, MenuEntry } from "./ui/uicontext/components/Menu.core.ts"
import type { FormKind } from "./AutomationForm.ts"
import { ADDABLE, LOOPED, STEP_UI } from "./AutomationForm.ts"

// Picking a step to add: the app first, then one of its actions, as picking what starts an
// automation is the app first, then its event. kira's own apps list what an automation can do in
// them; "Flow" holds what steers a run, and "Outside" what reaches beyond kira.

const ACT = "act:"

/** What a pick is: a kind of step, and for an action in kira, its command. */
interface StepPick {
	readonly kind: FormKind
	readonly command?: string
}

/** The picker's entries: each app with its actions, then Flow and Outside; in a loop, what one runs. */
export const stepEntries = (last: boolean, looped = false): ReadonlyArray<MenuEntry> => {
	const kinds = (group: "flow" | "outside"): ReadonlyArray<FlatEntry> =>
		ADDABLE.flatMap((kind) =>
			STEP_UI[kind].group !== group || (kind === "end" && !last) || (looped && !LOOPED.has(kind))
				? []
				: [{ _tag: "Item" as const, value: kind, label: STEP_UI[kind].label }],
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
		{ _tag: "Submenu" as const, value: "flow", label: "Flow", entries: kinds("flow") },
		{
			_tag: "Submenu" as const,
			value: "outside",
			label: "Outside kira",
			entries: kinds("outside"),
		},
	]
}

/** What an item of the picker stands for; none for a value it never listed. */
export const stepPicked = (value: string): StepPick | undefined => {
	if (value.startsWith(ACT)) {
		const command = value.slice(ACT.length)
		return catalogAction(command) === undefined ? undefined : { kind: "act", command }
	}
	const kind = ADDABLE.find((each) => each === value)
	return kind === undefined ? undefined : { kind }
}

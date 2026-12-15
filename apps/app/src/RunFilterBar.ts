import { RunCause, RunStanding } from "@kira/board/RunList"
import type { RunFilter } from "@kira/board/RunList"
import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import type { Html } from "effect/ui/html"
import { ENDED } from "./AutomationWords.ts"
import { dayLabel } from "./Dates.ts"
import { FilterButton, FilterChipRow } from "./FilterParts.ts"
import type { FilterButtonMessages } from "./FilterParts.ts"
import { dayFromIso, dayToIso } from "./Project.ts"
import { dayPicker } from "./PropertyPickers.ts"
import type { RunSearch } from "./routes.ts"
import { IsoDate } from "./ui/uicontext/components/DateField.ts"
import type { ChoicePickerItem } from "./ui/uicontext/components/ChoicePicker.ts"
import type { IconName } from "./ui/uicontext/components/icons/paths.ts"

// What the runs list is narrowed by: which automation, how a run stands, what started it, when, and
// tests. It lives in the list's address alone (`?state=failed&started=7d`), so a link, a reload and
// the back button keep it, and the sidebar's Failed and Waiting on you are two such addresses.

/** When a run was started: whenever, in the last days (today is 1), or between two days. */
export const Started = UiSchema.TaggedEnum({
	Any: {},
	Last: { days: Schema.Literals([1, 7, 30]) },
	/** both days counted in; one not picked yet leaves that side open */
	Between: { first: Schema.NullOr(IsoDate), last: Schema.NullOr(IsoDate) },
})
export type Started = typeof Started.Type

export const RunsChosen = Schema.Struct({
	automation: Schema.NullOr(Schema.String),
	state: Schema.Array(RunStanding),
	cause: Schema.NullOr(RunCause),
	started: Started,
	tests: Schema.NullOr(Schema.Literals(["only", "hide"])),
	waiting: Schema.Boolean,
})
export type RunsChosen = typeof RunsChosen.Type

export const RunField = Schema.Literals([
	"automation",
	"state",
	"cause",
	"started",
	"tests",
	"waiting",
])
export type RunField = typeof RunField.Type

const FIELDS: Readonly<Record<RunField, { readonly label: string; readonly icon: IconName }>> = {
	automation: { label: "Automation", icon: "flow" },
	state: { label: "State", icon: "circle" },
	cause: { label: "Cause", icon: "activity" },
	started: { label: "Started", icon: "calendar" },
	tests: { label: "Tests", icon: "eye" },
	waiting: { label: "Waiting on", icon: "person" },
}

const STANDINGS: Readonly<Record<RunStanding, string>> = {
	queued: "Queued",
	running: "Running",
	waiting: "Waiting",
	...ENDED,
}
const CAUSES: Readonly<Record<RunCause, string>> = {
	manual: "By hand",
	schedule: "Schedule",
	event: "Change in Kira",
	date: "Date",
	webhook: "Webhook",
	email: "Email",
	run: "Another run",
}
const TESTS = { only: "Only tests", hide: "Hide tests" } as const

/** Each choice of when, as the address and the menu hold it. Two days are `2026-12-01..2026-12-07`. */
const LASTS = [
	{ value: "today", label: "Today", started: Started.Last({ days: 1 }) },
	{ value: "7d", label: "Last 7 days", started: Started.Last({ days: 7 }) },
	{ value: "30d", label: "Last 30 days", started: Started.Last({ days: 30 }) },
] as const
const BETWEEN = ".."

const startedIn = (said: string | undefined): Started => {
	const last = LASTS.find(({ value }) => value === said)
	if (last !== undefined) {
		return last.started
	}
	if (said === undefined || !said.includes(BETWEEN)) {
		return Started.Any()
	}
	const [first, end] = said
		.split(BETWEEN)
		.map((day) => Option.getOrNull(Schema.decodeUnknownOption(IsoDate)(day)))
	return Started.Between({ first: first ?? null, last: end ?? null })
}
const startedOut = (started: Started): string | undefined =>
	Started.match(started, {
		Any: () => undefined,
		Last: ({ days }) => LASTS.find((each) => each.started.days === days)?.value,
		Between: ({ first, last }) => `${first ?? ""}${BETWEEN}${last ?? ""}`,
	})
const startedWords = (started: Started): string =>
	Started.match(started, {
		Any: () => "Any time",
		Last: ({ days }) => LASTS.find((each) => each.started.days === days)?.label ?? "",
		Between: ({ first, last }) =>
			first === null && last === null
				? "Between two days"
				: first === null
					? `Until ${dayLabel(dayFromIso(last)) ?? ""}`
					: last === null
						? `Since ${dayLabel(dayFromIso(first)) ?? ""}`
						: `${dayLabel(dayFromIso(first)) ?? ""} to ${dayLabel(dayFromIso(last)) ?? ""}`,
	})

const known = <A>(schema: Schema.Codec<A>, said: string | undefined): A | null =>
	Option.getOrNull(Schema.decodeUnknownOption(schema)(said))

/** What is chosen, read from the address: what it cannot read is left out, never an error. */
export const runsChosenOf = (search: RunSearch): RunsChosen => ({
	automation:
		search.automation === undefined || search.automation === "" ? null : search.automation,
	state: RunStanding.literals.filter((each) => search.state?.split(",").includes(each) === true),
	cause: known(RunCause, search.cause),
	started: startedIn(search.started),
	tests: known(Schema.Literals(["only", "hide"]), search.tests),
	waiting: search.waiting === "me",
})

/** The address for what is chosen: each field that narrows the list, and nothing else. */
export const runSearchOf = (chosen: RunsChosen): RunSearch => {
	const started = startedOut(chosen.started)
	return {
		...(chosen.automation === null ? {} : { automation: chosen.automation }),
		...(chosen.state.length === 0 ? {} : { state: chosen.state.join(",") }),
		...(chosen.cause === null ? {} : { cause: chosen.cause }),
		...(started === undefined ? {} : { started }),
		...(chosen.tests === null ? {} : { tests: chosen.tests }),
		...(chosen.waiting ? { waiting: "me" } : {}),
	}
}

/** The runs list as the sidebar opens it: every run, the failed ones, those waiting on the reader. */
export const RunsView = Schema.Literals(["all", "failed", "waiting"])
export type RunsView = typeof RunsView.Type
export const RUNS_VIEWS: Readonly<Record<RunsView, RunSearch>> = {
	all: {},
	// over its budget is a failure too, to whoever looks for what went wrong
	failed: { state: "failed,over_budget" },
	waiting: { waiting: "me" },
}
/** Which of them an address is: one narrowed any other way is the list of every run. */
export const runsViewOf = (search: RunSearch): RunsView => {
	const said = JSON.stringify(runSearchOf(runsChosenOf(search)))
	return RunsView.literals.find((view) => JSON.stringify(RUNS_VIEWS[view]) === said) ?? "all"
}

/** Midnight at the start of a day in the reader's own time zone, some days on. */
const midnight = (day: Date, plus: number) =>
	new Date(day.getFullYear(), day.getMonth(), day.getDate() + plus).getTime()
const dayAt = (iso: IsoDate) => new Date(`${iso}T00:00:00`)

/** The board's filter for what is chosen; its days begin and end in the reader's time zone. */
export const runFilterOf = (chosen: RunsChosen, now = new Date()): RunFilter => ({
	...(chosen.automation === null ? {} : { automation: chosen.automation }),
	...(chosen.state.length === 0 ? {} : { standings: chosen.state }),
	...(chosen.cause === null ? {} : { cause: chosen.cause }),
	...Started.match(chosen.started, {
		Any: () => ({}),
		Last: ({ days }) => ({ from: midnight(now, 1 - days) }),
		Between: ({ first, last }) => ({
			...(first === null ? {} : { from: midnight(dayAt(first), 0) }),
			...(last === null ? {} : { before: midnight(dayAt(last), 1) }),
		}),
	}),
	...(chosen.tests === null ? {} : { tests: chosen.tests }),
	...(chosen.waiting ? { waitingOnMe: true } : {}),
})

/** The menu: closed, choosing a field, or choosing that field's values. */
export const RunFilterMenu = UiSchema.TaggedEnum({
	Closed: {},
	Fields: { query: Schema.String },
	Values: { field: RunField, query: Schema.String },
})
export type RunFilterMenu = typeof RunFilterMenu.Type

/** An automation as the filter names it. */
export interface RunsOf {
	readonly id: string
	readonly title: string
}

const NONE = ":none"
const BETWEEN_TWO = "between"

/** A field's choices, each saying whether it is chosen. */
const valuesOf = (
	field: RunField,
	chosen: RunsChosen,
	automations: ReadonlyArray<RunsOf>,
): ReadonlyArray<ChoicePickerItem> => {
	switch (field) {
		case "automation":
			return automations.map(({ id, title }) => ({
				value: id,
				label: title,
				checked: chosen.automation === id,
			}))
		case "state":
			return RunStanding.literals.map((value) => ({
				value,
				label: STANDINGS[value],
				checked: chosen.state.includes(value),
			}))
		case "cause":
			return RunCause.literals.map((value) => ({
				value,
				label: CAUSES[value],
				checked: chosen.cause === value,
			}))
		case "started":
			return [
				...LASTS.map(({ value, label }) => ({
					value,
					label,
					checked: startedOut(chosen.started) === value,
				})),
				{
					value: BETWEEN_TWO,
					label: "Between two days",
					checked: chosen.started._tag === "Between",
				},
			]
		case "tests":
			return (["only", "hide"] as const).map((value) => ({
				value,
				label: TESTS[value],
				checked: chosen.tests === value,
			}))
		case "waiting":
			return [{ value: "me", label: "You", checked: chosen.waiting }]
	}
}

/** What is chosen without one field. */
export const withoutField = (chosen: RunsChosen, field: RunField): RunsChosen => {
	const { [field]: _, ...rest } = runSearchOf(chosen)
	return runsChosenOf(rest)
}

/** What is chosen once a field's value is picked: the state keeps several, the rest one. */
const withValue = (chosen: RunsChosen, field: RunField, value: string): RunsChosen => {
	switch (field) {
		case "automation":
			return { ...chosen, automation: value }
		case "state":
			return {
				...chosen,
				state: RunStanding.literals.filter((each) =>
					each === value ? !chosen.state.includes(each) : chosen.state.includes(each),
				),
			}
		case "cause":
			return { ...chosen, cause: known(RunCause, value) }
		case "started":
			return {
				...chosen,
				started:
					value === BETWEEN_TWO ? Started.Between({ first: null, last: null }) : startedIn(value),
			}
		case "tests":
			return { ...chosen, tests: known(Schema.Literals(["only", "hide"]), value) }
		case "waiting":
			return { ...chosen, waiting: true }
	}
}

/** What the menu does with a pick: the next step, and what is chosen then. */
export const runPicked = (
	menu: RunFilterMenu,
	chosen: RunsChosen,
	value: string,
): { readonly menu: RunFilterMenu; readonly chosen: RunsChosen } =>
	RunFilterMenu.match(menu, {
		Closed: () => ({ menu, chosen }),
		Fields: () => {
			const field = known(RunField, value)
			return {
				menu: field === null ? menu : RunFilterMenu.Values({ field, query: "" }),
				chosen,
			}
		},
		Values: ({ field }) => ({
			menu: field === "state" ? RunFilterMenu.Values({ field, query: "" }) : RunFilterMenu.Closed(),
			// the one chosen, picked again, is taken off; the state's are ticked and unticked
			chosen:
				field !== "state" &&
				valuesOf(field, chosen, [{ id: value, title: "" }]).some(
					(item) => item.value === value && item.checked,
				)
					? withoutField(chosen, field)
					: withValue(chosen, field, value),
		}),
	})

const isSet = (chosen: RunsChosen, field: RunField) => runSearchOf(chosen)[field] !== undefined

/** The bar's Filter button and its menu. */
export const RunFilterButton = <M>(
	h: Html.H<M>,
	options: {
		readonly menu: RunFilterMenu
		readonly chosen: RunsChosen
		readonly automations: ReadonlyArray<RunsOf>
		readonly messages: FilterButtonMessages<M>
	},
) => {
	const { menu, chosen, automations, messages } = options
	return FilterButton(h, {
		open: menu._tag !== "Closed",
		lit: RunField.literals.some((field) => isSet(chosen, field)),
		query: menu._tag === "Closed" ? "" : menu.query,
		items: RunFilterMenu.match(menu, {
			Closed: (): ReadonlyArray<ChoicePickerItem> => [],
			Fields: () =>
				RunField.literals.map((field) => ({
					value: field,
					label: FIELDS[field].label,
					checked: isSet(chosen, field),
				})),
			Values: ({ field }) => valuesOf(field, chosen, automations),
		}),
		none: NONE,
		field: menu._tag === "Values" ? FIELDS[menu.field].label : undefined,
		multi: menu._tag === "Fields" || (menu._tag === "Values" && menu.field === "state"),
		messages,
	})
}

/** What is chosen, a chip for each field, with the two days to pick when it is between two. */
export const RunFilterChips = <M>(
	h: Html.H<M>,
	options: {
		readonly chosen: RunsChosen
		readonly automations: ReadonlyArray<RunsOf>
		readonly removed: (field: RunField) => M
		readonly reopened: (field: RunField) => M
		readonly added: M
		readonly cleared: M
		readonly between: (started: Started) => M
	},
) => {
	const { chosen, automations } = options
	const started = chosen.started
	const wordsOf = (field: RunField) =>
		field === "started"
			? startedWords(started)
			: // one it cannot name, archived say before its list is read, is said to be one
				valuesOf(field, chosen, automations)
					.filter((item) => item.checked)
					.map((item) => item.label)
					.join(", ") || "One automation"
	return FilterChipRow(h, {
		chips: RunField.literals
			.filter((field) => isSet(chosen, field))
			.map((field) => ({
				key: field,
				...FIELDS[field],
				words: wordsOf(field),
				is: field !== "tests" && field !== "started" && field !== "waiting",
			})),
		removed: options.removed,
		reopened: options.reopened,
		added: options.added,
		cleared: options.cleared,
		more: started._tag === "Between" && [
			dayPicker(h, {
				key: "first",
				label: "First day",
				icon: "calendar",
				day: dayFromIso(started.first),
				empty: "First day",
				look: "chips",
				picked: (day) =>
					options.between(Started.Between({ first: dayToIso(day), last: started.last })),
			}),
			dayPicker(h, {
				key: "last",
				label: "Last day",
				icon: "calendar",
				day: dayFromIso(started.last),
				empty: "Last day",
				look: "chips",
				picked: (day) =>
					options.between(Started.Between({ first: started.first, last: dayToIso(day) })),
			}),
		],
	})
}

import type { EventApp, NamedEvent } from "@kira/board/AutomationEvents"
import {
	EVENT_APPS,
	EVENT_RECORDS,
	eventNamed,
	eventsIn,
	Happening,
} from "@kira/board/AutomationEvents"
import type { EventWhen } from "@kira/board/Automations"
import { EVENT_FIELDS } from "@kira/board/Automations"
import { subjectWords } from "@kira/board/FieldWords"
import { Schema } from "effect"
import { WAITED_USUAL } from "@kira/board/ApprovalsWaiting"
import { stillAsked } from "./AutomationChatPick.ts"
import { waitedMinutes, WAITING_EVENT } from "./AutomationWaited.ts"
import type { FormCondition, FormTrigger } from "./AutomationForm.ts"

// Picking what starts an automation in the builder: the app first, then one of its events by name.
// The form keeps the trigger the name stands for, with the conditions the name says among its own,
// so what a person sees under "Only if" is all it asks for.

/** Said for a trigger on docs of every kind, which no event names any more. */
const EVERY_DOC = "A doc, a design or a whiteboard, as saved"

/** Whether a name is one of the picker's apps. */
export const isApp = (app: string): app is EventApp => app in EVENT_APPS

/** The apps, as the first choice lists them. */
export const APP_CHOICES: ReadonlyArray<readonly [EventApp, string]> = Object.entries(
	EVENT_APPS,
).flatMap(([app, words]) => (isApp(app) ? [[app, words] as const] : []))

const conditionsIn = (trigger: FormTrigger) =>
	trigger.conditions.map(({ field, op, value }) =>
		op === "is"
			? { field, is: value }
			: op === "has"
				? { field, has: String(value ?? "") }
				: { field, hasNot: String(value ?? "") },
	)

/** Whether a trigger in the form waits for a bot's ask to go unanswered, so it says for how long. */
export const isWaiting = (trigger: FormTrigger): boolean =>
	trigger.kind === "event" && trigger.when === "happens" && trigger.whenField === WAITING_EVENT

/** The change or the happening a trigger in the form waits for. */
export const whenOf = (trigger: FormTrigger): EventWhen => {
	const named = trigger.whenField.trim()
	switch (trigger.when) {
		case "changed":
			return named === "" ? { kind: "changed" } : { kind: "changed", field: named }
		case "happens":
			// the form is only ever given one by its event's name
			return Schema.is(Happening)(named)
				? {
						kind: "happens",
						event: named,
						// one typed that can't be written is said before the trigger is
						...(isWaiting(trigger) ? { after: waitedMinutes(trigger.waited) ?? WAITED_USUAL } : {}),
					}
				: { kind: "any" }
		case "created":
		case "any":
			return { kind: trigger.when }
	}
}

const pickedOf = (trigger: FormTrigger) =>
	eventNamed(trigger.on, whenOf(trigger), conditionsIn(trigger))

/** The event a trigger in the form is, by its name; undefined for one no name says. */
export const eventPicked = (trigger: FormTrigger): NamedEvent | undefined =>
	pickedOf(trigger)?.event

export const appPicked = (trigger: FormTrigger): EventApp => EVENT_RECORDS[trigger.on].app

/** The trigger an event stands for. What else the person asked of the same thing stays asked. */
const withEvent = (trigger: FormTrigger, event: NamedEvent): FormTrigger => {
	const said = pickedOf(trigger)?.said
	const implied = event.implied.map(({ field, is }): FormCondition => ({
		field,
		op: "is",
		value: is,
	}))
	const kept =
		trigger.on === event.on
			? trigger.conditions.filter(
					(condition, at) =>
						said?.has(at) !== true &&
						stillAsked(event, condition) &&
						!implied.some(
							({ field, value }) =>
								condition.op === "is" && condition.field === field && condition.value === value,
						),
				)
			: []
	return {
		...trigger,
		on: event.on,
		when: event.when.kind,
		whenField:
			event.when.kind === "happens"
				? event.when.event
				: event.when.kind === "changed"
					? (event.when.field ?? "")
					: "",
		table: trigger.on === event.on ? trigger.table : "",
		conditions: [...implied, ...kept],
	}
}

/** The trigger with an event picked by its id. One that isn't there changes nothing. */
export const pickEvent = (trigger: FormTrigger, id: string): FormTrigger => {
	const event = eventsIn(appPicked(trigger)).find((each) => each.id === id)
	return event === undefined ? trigger : withEvent(trigger, event)
}

/** The trigger turned to another app: its first event, until the person picks one. */
export const pickApp = (trigger: FormTrigger, app: string): FormTrigger => {
	const [first] = APP_CHOICES.flatMap(([id]) => (id === app ? eventsIn(id) : []))
	return first === undefined || app === appPicked(trigger) ? trigger : withEvent(trigger, first)
}

/** The event a trigger was saved with, when Kira no longer has it: listed while it is the one picked. */
const retiredChoice = (trigger: FormTrigger): ReadonlyArray<readonly [string, string]> => {
	const event = eventPicked(trigger)
	return event === undefined || EVENT_RECORDS[event.on].retired !== true
		? []
		: [[event.id, `${event.words} (no longer happens)`]]
}

/** The events of the app picked, as the second choice lists them. */
export const eventChoices = (trigger: FormTrigger): ReadonlyArray<readonly [string, string]> => [
	...(eventPicked(trigger) === undefined ? [["", EVERY_DOC] as const] : []),
	...retiredChoice(trigger),
	...eventsIn(appPicked(trigger)).map(({ id, words }) => [id, words] as const),
]

/**
 * Which field's change is meant, for an event that is a change of any: those no event names, and
 * the one it has. Null for an event that says its own change.
 */
export const fieldChoices = (
	trigger: FormTrigger,
): ReadonlyArray<readonly [string, string]> | null => {
	const event = eventPicked(trigger)
	if (trigger.when !== "changed" || (event !== undefined && event.field !== true)) {
		return null
	}
	const named = new Set(
		eventsIn(appPicked(trigger)).flatMap(({ on, when }) =>
			on === trigger.on && when.kind === "changed" && when.field !== undefined ? [when.field] : [],
		),
	)
	const fields = [...(EVENT_FIELDS.get(trigger.on) ?? [])].filter(
		(field) =>
			field === trigger.whenField ||
			!(
				named.has(field) ||
				["id", "number", "created_at", "updated_at", "home_type"].includes(field)
			),
	)
	return [
		["", "in any field"],
		...[
			...fields,
			...(trigger.whenField === "" || fields.includes(trigger.whenField)
				? []
				: [trigger.whenField]),
		].map((field) => [field, subjectWords(trigger.on, field)] as const),
	]
}

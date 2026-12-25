import { appNameOf, WORKSPACE } from "@kira/board/Connections"
import type { Connection, Tool } from "@kira/board/Connections"
import { isRecord } from "@kira/board/JsonValues"
import type { AppCall } from "@kira/board/WatchedPages"
import { Schema } from "effect"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import {
	fieldWords,
	objectOf,
	toolFieldsOf,
	unfilledOf,
	withToolInput,
} from "../AutomationToolForms.ts"
import type { ToolField } from "../AutomationToolForms.ts"
import { FormField, Input, Select, Textarea } from "../ui/uicontext/components/FormControls.ts"

// What a watch asks a connected app, picked on its form: one of the bot's apps, one of that app's
// tools that only read, and what the tool takes. No app tells kira when something happens in it, so
// kira asks on a schedule and compares.

/** What is picked and typed so far: `given` holds each of the tool's fields as typed, by its path. */
export const AppPicked = Schema.Struct({
	connection: Schema.String,
	tool: Schema.String,
	given: Schema.Record(Schema.String, Schema.String),
})
export type AppPicked = typeof AppPicked.Type
export const NO_APP: AppPicked = { connection: "", tool: "", given: {} }

/** Where the whole input is typed, for a tool whose schema names no fields. */
const WHOLE = ""

interface WatchableApp {
	readonly id: string
	readonly name: string
	readonly tools: ReadonlyArray<Tool>
}

/**
 * The apps a bot has that a watch can ask, each with its tools that only read and run without a yes
 * each time. The board holds the same line when the watch is set, and each time it asks.
 */
export const watchableApps = (
	connections: ReadonlyArray<Connection>,
	bot: string,
	me: string | undefined,
): ReadonlyArray<WatchableApp> =>
	connections.flatMap((each) => {
		const its =
			each.owner === bot ||
			(each.owner === WORKSPACE &&
				each.attached.includes(bot) &&
				(each.ownAccount === null || each.ownAccount === me))
		const tools = each.tools.filter(
			({ readOnly, policy }) => readOnly && policy !== "off" && policy !== "each",
		)
		return its && each.state === "working" && each.kind === "mcp" && tools.length > 0
			? [{ id: each.id, name: appNameOf(each), tools }]
			: []
	})

const pickedIn = (apps: ReadonlyArray<WatchableApp>, picked: AppPicked) => {
	const app = apps.find(({ id }) => id === picked.connection)
	return { app, tool: app?.tools.find(({ name }) => name === picked.tool) }
}

/** A tool's fields, and whether what it takes has to be written whole instead: its schema names none. */
const takenBy = ({ inputSchema = null }: Tool) => {
	const fields = toolFieldsOf(inputSchema)
	const takesNothing = isRecord(inputSchema) && inputSchema["type"] === "object"
	return { fields, whole: fields.length === 0 && !takesNothing }
}

/** What the watch would ask, once all of it is picked and filled in; undefined until then. */
export const askedOfApp = (
	apps: ReadonlyArray<WatchableApp>,
	picked: AppPicked,
): AppCall | undefined => {
	const { app, tool } = pickedIn(apps, picked)
	if (app === undefined || tool === undefined) {
		return undefined
	}
	const { fields, whole } = takenBy(tool)
	const text = whole
		? (picked.given[WHOLE] ?? "").trim()
		: fields.reduce(
				(input, field) => withToolInput(input, field, picked.given[field.path] ?? "") ?? input,
				"{}",
			)
	const input = objectOf(text)
	return input === undefined || unfilledOf(text, fields).length > 0
		? undefined
		: { connection: app.id, tool: tool.name, input }
}

/** What a tool is asked with, in a line: each of its arguments and what it is given. */
export const askedWith = (input: AppCall["input"]): string =>
	Object.entries(input)
		.map(([name, value]) => `${name}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
		.join(", ")

/** The fields of the form that say what to ask: the app, its tool, then what that tool takes. */
export const watchedAppFields = <M>(
	h: Html.H<M>,
	{
		apps,
		picked,
		id,
		on,
	}: {
		readonly apps: ReadonlyArray<WatchableApp>
		readonly picked: AppPicked
		/** what tells these fields from another form's */
		readonly id: string
		readonly on: {
			readonly app: (id: string) => M
			readonly tool: (name: string) => M
			readonly given: (path: string, value: string) => M
		}
	},
): ReadonlyArray<View.Content<M>> => {
	const { app, tool } = pickedIn(apps, picked)
	const taken = tool === undefined ? undefined : takenBy(tool)
	const pickOne = (
		label: string,
		key: string,
		options: ReadonlyArray<readonly [value: string, words: string]>,
		selected: string,
		change: (value: string) => M,
		more: { readonly description?: string; readonly optional?: boolean } = {},
	) =>
		FormField(h, { id: `watch-${key}-${id}`, label, ...more }, (attrs) =>
			Select(h, { size: "sm" })
				.attrs(attrs)
				.on("change", ({ value }) => change(value))
				.children(
					[["", more.optional === true ? "Not set" : "Pick one"] as const, ...options].map(
						([value, words]) =>
							h.option
								.key(value)
								.attrs({ value, selected: value === selected ? "" : undefined })
								.children(words),
					),
				),
		)
	const fieldOf = (field: ToolField): View.Content<M> => {
		const label = fieldWords(field.path.replaceAll(".", " "))
		const held = picked.given[field.path] ?? ""
		const typed = (value: string) => on.given(field.path, value)
		const more = field.required ? {} : { optional: true }
		if (field.kind._tag === "Choice" || field.kind._tag === "Yes") {
			return pickOne(
				label,
				`given-${field.path}`,
				field.kind._tag === "Yes"
					? [
							["yes", "Yes"],
							["no", "No"],
						]
					: field.kind.options.map((each) => [each, each] as const),
				held,
				typed,
				more,
			)
		}
		const long = field.kind._tag === "Long" || field.kind._tag === "Json"
		const description =
			field.kind._tag === "List"
				? { description: "With commas between." }
				: field.kind._tag === "Json"
					? { description: "As JSON." }
					: {}
		const options = { id: `watch-given-${field.path}-${id}`, label, ...more, ...description }
		return long
			? FormField(h, options, (attrs) =>
					Textarea(h, { size: "sm" })
						.attrs({ ...attrs, rows: "2" })
						.value(held)
						.on("input", ({ value }) => typed(value)),
				)
			: FormField(h, options, (attrs) =>
					Input(h, { size: "sm" })
						.attrs(attrs)
						.value(held)
						.on("input", ({ value }) => typed(value)),
				)
	}
	return [
		pickOne(
			"App",
			"app",
			apps.map((each) => [each.id, each.name] as const),
			picked.connection,
			on.app,
		),
		app !== undefined &&
			pickOne(
				"What to ask it",
				"tool",
				app.tools.map(({ name }) => [name, name] as const),
				picked.tool,
				on.tool,
				// the app's own words for it, shown as they are
				tool === undefined || tool.description === ""
					? {}
					: { description: tool.description.slice(0, 200) },
			),
		...(taken?.fields.map(fieldOf) ?? []),
		taken?.whole === true &&
			FormField(
				h,
				{
					id: `watch-given-${id}`,
					label: "Asked with",
					optional: true,
					description: "Its arguments by name, as JSON.",
				},
				(attrs) =>
					Textarea(h, { size: "sm" })
						.attrs({ ...attrs, rows: "2", spellcheck: "false" })
						.value(picked.given[WHOLE] ?? "")
						.on("input", ({ value }) => on.given(WHOLE, value)),
			),
	]
}

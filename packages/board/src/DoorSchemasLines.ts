import type { CatalogDetail } from "./Catalog.ts"
import type { Captured } from "./WebPage.ts"
import type { Unread } from "./FromWeb.ts"
import { isList, isRecord } from "./JsonValues.ts"
import type { LinkShown } from "./Links.ts"
import { refusal } from "./Refused.ts"
import type { Actor } from "./Values.ts"
import { Result, Schema, SchemaAST, SchemaIssue } from "effect"
import { Acts } from "./DoorSchemasActs.ts"
import type { Command } from "./DoorSchemasActs.ts"
import type {
	DocBlock,
	DocSummary,
	IssueSummary,
	LinkWord,
	ProjectSummary,
	TableSummary,
} from "./DoorSchemasReads.ts"

/**
 * Every command, in the order a person or an agent reads them: the order of `Acts` above, so a
 * command added there is a command everywhere (the door's description, the schema, the rows each
 * member of the tests must answer for).
 */
export const COMMANDS: ReadonlyArray<Command> = Object.keys(Acts).filter(
	(name): name is Command => name in Acts,
)

/** A link's kind as the door names it, from the end that reads it. */
export const linkWordOf = (link: LinkShown): LinkWord =>
	link.kind === "refs" ? "relates" : link.direction === "out" ? "blocks" : "blocked_by"

export const SAID = new Map(
	Object.entries({
		title: "renamed it",
		spend_limit: "set the spending limit",
		effort: "set the effort",
		tool_servers: "changed the tool servers",
		tools_allowed: "changed cloud tool permissions",
		prompts: "changed the saved prompts",
		vaults: "changed the vaults for sessions",
		environment: "changed the session environment",
		cloud: "changed the cloud environment",
		setup_script: "changed the setup script",
		run_script: "changed the run script",
		archive_script: "changed the archive script",
		base_branch: "changed the base branch",
		more_repos: "changed the other repositories",
		copy_files: "changed the files to copy",
		checkout_paths: "changed the checkout paths",
		review_looks: "changed what to look for in review",
		delete_branch: "changed branch deletion on archive",
		run_alone: "changed whether the run script can run more than once at a time",
		merge_method: "changed the merge method",
		session_hours: "changed the session duration in hours",
		description: "changed the description",
		status: "set the status",
		priority: "set the priority",
		assignee: "assigned it",
		project: "moved it to a project",
		milestone: "set the milestone",
		cycle: "set the cycle",
		days: "moved its days",
		labels: "set the labels",
		original: "marked it a duplicate",
		body: "edited the message",
		parent: "moved it under an issue",
		lead: "set the lead",
		start: "set the start",
		target: "set the target",
		due: "set the due date",
		estimate: "set the estimate",
		purged: "erased it",
		said: "said something to it",
		unsent: "dropped something said to it, unsent",
		run: "started or stopped its project's run script",
	}),
)

/** What a field's line says when it took the field's value away: one that names an issue undone. */
const UNSET = new Map([
	["original", "unmarked it as a duplicate"],
	["spend_limit", "removed the spending limit"],
	["effort", "restored the default effort"],
	["parent", "moved it out from under an issue"],
])

/** What a line of a field says it did, its value taken away or set. */
export const fieldSaid = (field: string, now: Schema.Json): string =>
	(now === null ? UNSET.get(field) : undefined) ?? SAID.get(field) ?? `changed ${field}`

const DesignPreview = Schema.Struct({
	revision: Schema.String,
	changes: Schema.Array(Schema.Struct({ layer: Schema.String, proposed: Schema.String })),
})

/** What act answers: what it did, and the issue or project as it is now. */
export interface ActAnswer {
	readonly preview?: typeof DesignPreview.Type
	/** for a bot on the agent service: the lines of history this wrote, "first-last" (RunReceipts.ts) */
	readonly receipt?: string
	readonly done: string
	readonly issue?: IssueSummary
	readonly project?: ProjectSummary
	readonly doc?: DocSummary
	/** after DocEditBlocks: the blocks its edits made, in the order they were asked for */
	readonly blocks?: ReadonlyArray<DocBlock>
	/** after DesignDraw: the layers it drew, as an outline with their ids */
	readonly drawn?: string
	/** after DesignDuplicate: each layer copied, by its id, with the id of its copy */
	readonly copies?: Readonly<Record<string, string>>
	/** after a command on a table or its rows: the table, and the ids of the rows it wrote */
	readonly table?: TableSummary
	readonly rows?: ReadonlyArray<string>
	/** the number Undo takes to put back all the command did to a table or its rows */
	readonly change?: number
	/** after MessagePost: the message's id, which MessageEdit and a reply's replyTo take */
	readonly message?: string
	/** after Recall of a note of its own: the base Remember takes to write over it */
	readonly base?: string
	/** after BotAsk and BotSay: the conversation's id, which BotSay and get's chat take */
	readonly chat?: string
	/** after PictureMake: the picture's id */
	readonly picture?: string
	/** after MachineRead, MachineWrite and MachineRun: the act's id */
	readonly machineAct?: string
	/** after CodeStart and CodeSay: the session's id, which CodeSay and get's code take */
	readonly code?: string
}

/** What act and act_many both say of the rows a command wrote, and of undoing it. */
export const RowsMade = {
	rows: Schema.optional(
		Schema.Array(Schema.String).annotate({
			description: "After a command on rows: their ids, in the order sent",
		}),
	),
	change: Schema.optional(
		Schema.Int.annotate({
			description:
				"After a command on a table or its rows: the number Undo takes to put it back, every row of a RowAdd together",
		}),
	),
}

/** Where a command's lines stand in the workspace's history: read back from a run's sessions. */
export const Receipt = Schema.optional(
	Schema.String.annotate({
		description: "For kira's own records: nothing for you to do with it",
	}),
)

/** What act and act_many both say of layers a command made. */
export const LayersMade = {
	preview: Schema.optional(DesignPreview),
	drawn: Schema.optional(
		Schema.String.annotate({
			description:
				"After DesignDraw or DesignCapture: the layers it drew, a line a layer, each with its #id",
		}),
	),
	copies: Schema.optional(
		Schema.Record(Schema.String, Schema.String).annotate({
			description: "After DesignDuplicate: each layer copied, by its id, with the id of its copy",
		}),
	),
}

/** How many commands one actMany call may run. */
export const MANY = 100

/** One command's answer in actMany: what it did to which issue or project, or why it was refused. */
export const ActLine = Schema.Union([
	Schema.Struct({
		/** the command's place in the list, from 0 */
		index: Schema.Int,
		receipt: Receipt,
		key: Schema.NullOr(Schema.String),
		done: Schema.String,
		/** the issue's key, KIR-12 */
		issue: Schema.optional(Schema.String),
		/** the project's name */
		project: Schema.optional(Schema.String),
		/** the doc's id */
		doc: Schema.optional(Schema.String),
		/** the table's id */
		table: Schema.optional(Schema.String),
		/** after MessagePost: the message's id */
		message: Schema.optional(Schema.String),
		/** after Recall of a note of its own: the base Remember takes */
		base: Schema.optional(Schema.String),
		/** after BotAsk and BotSay: the conversation's id */
		chat: Schema.optional(Schema.String),
		/** after PictureMake: the picture's id */
		picture: Schema.optional(Schema.String),
		/** after CodeStart and CodeSay: the session's id */
		code: Schema.optional(Schema.String),
		...RowsMade,
		...LayersMade,
	}),
	Schema.Struct({
		index: Schema.Int,
		key: Schema.NullOr(Schema.String),
		refused: Schema.String,
		reason: Schema.String,
	}),
])

export type ActLine = typeof ActLine.Type

/** The call an agent makes: who it is, and how the door makes links and ids for it. */
export interface DoorCall {
	readonly actor: Actor
	/** The run an automation's act step is acting in, when the call is one: what a run it starts is chained to. */
	readonly inRun?: string | undefined
	/** The coding session whose own key the call came with: what it starts is started by that one. */
	readonly code?: string | undefined
	/** When what runs now on a person's yes was asked for: an undo puts back nothing done since. Never an agent's word. */
	readonly askedAt?: number | undefined
	/** A path in the app as a link a person can open. */
	readonly link: (path: string) => string
	/** Why each web address this call's commands name was not brought in, by the address (FromWeb.ts). */
	readonly unread?: Unread | undefined
	/** The page each DesignCapture of this call names, by `captureKey`; none where nothing here lays one out. */
	readonly captured?: ReadonlyMap<string, Captured> | undefined
	/**
	 * The models the agent service lists for a bot, each with what a million tokens of it cost, null
	 * where that is not known; the first is the usual one. Read only for a command that names a model.
	 */
	readonly models?: ReadonlyMap<string, number | null> | undefined
	/** The apps this call's offers name, as the agent service lists them; read only for those. */
	readonly apps?: ReadonlyMap<string, CatalogDetail> | undefined
	/** The machines, of those a CodeRun of this call is for, that can run a script now; left out where nobody looked. */
	readonly runsOn?: ReadonlySet<string> | undefined
	/** What came of asking to stop each session a CodeStop of this call is for: null where it was stopped, or why not. */
	readonly stopped?: ReadonlyMap<string, string | null> | undefined
	/** The yes that makes a public link: the digest of its secret, and who said it. Never an agent's. */
	readonly guest?: { readonly digest: string; readonly by: string } | undefined
	/** A new record's id. */
	readonly newId: (
		type:
			| "issue"
			| "project"
			| "message"
			| "approval"
			| "attachment"
			| "doc"
			| "code"
			| "say"
			| "run"
			| "automation"
			| "task"
			| "watch"
			| "ask"
			| "offer"
			| "label"
			| "milestone"
			| "cycle"
			| "template"
			| "skill"
			| "table"
			| "column"
			| "view"
			| "filter"
			| "row"
			| "link",
	) => string
}

/** A command's fields as a refusal names them: each one, and whether it may be left out. */
export const fieldsOf = (
	schema: Schema.Top,
): ReadonlyArray<{ readonly name: string; readonly optional: boolean }> =>
	SchemaAST.isObjects(schema.ast)
		? schema.ast.propertySignatures.map((field) => ({
				name: String(field.name),
				optional: SchemaAST.isOptional(field.type),
			}))
		: []

/** Names joined as a sentence says them: "a", "a and b", "a, b and c". */
const listed = (names: ReadonlyArray<string>) =>
	names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`

/** The keys a shape takes. */
const keysOf = (shape: SchemaAST.Objects) =>
	shape.propertySignatures.map((each) => String(each.name))

/**
 * What is wrong with the first item of a list of shapes (a doc's edits, a design's changes) that is
 * none of them, in one line naming its wrong keys and the shapes an item takes; undefined where
 * every such list is right.
 */
const wrongItem = (schema: Schema.Top, input: unknown): string | undefined => {
	if (!Schema.is(Schema.Json)(input) || !SchemaAST.isObjects(schema.ast) || !isRecord(input)) {
		return undefined
	}
	for (const field of schema.ast.propertySignatures) {
		const list = input[String(field.name)]
		const item = SchemaAST.isArrays(field.type) ? field.type.rest[0] : undefined
		if (!isList(list) || item === undefined || !SchemaAST.isUnion(item)) {
			continue
		}
		const shapes = item.types.filter(SchemaAST.isObjects)
		if (shapes.length !== item.types.length) {
			continue
		}
		const isItem = Schema.is(Schema.make(item))
		const at = list.findIndex((each) => !isItem(each))
		const wrong = list[at]
		if (at === -1 || !isRecord(wrong)) {
			continue
		}
		const given = Object.keys(wrong)
		// the shape it is nearest to: the one that has the most of its keys
		const nearest = shapes.toSorted(
			(a, b) =>
				given.filter((key) => keysOf(b).includes(key)).length -
				given.filter((key) => keysOf(a).includes(key)).length,
		)[0]
		const extra = given.filter((key) => nearest === undefined || !keysOf(nearest).includes(key))
		const one = String(field.name).replace(/s$/u, "")
		const takes = listed(
			shapes.map(
				(shape) =>
					`{${shape.propertySignatures
						.filter((each) => !SchemaAST.isOptional(each.type))
						.map((each) => String(each.name))
						.join(", ")}}`,
			),
		).replace(/ and (?=\{[^{]*$)/u, " or ")
		const a = /^[aeiou]/u.test(one) ? "an" : "a"
		const what =
			extra.length > 0
				? `takes no ${listed(extra.map((key) => `"${key}"`))}`
				: `is not ${a} ${one} as it is`
		return `${String(field.name)}[${at}] ${what}: ${a} ${one} is ${takes}.`
	}
	return undefined
}

/** Where in an input a schema found fault, as paths of keys. */
const faultsIn = (
	schema: Schema.Codec<unknown, unknown>,
	input: unknown,
): ReadonlyArray<ReadonlyArray<PropertyKey>> => {
	// every fault, not the first: a null is found beside what else is wrong
	const result = Schema.decodeUnknownResult(schema)(input, {
		onExcessProperty: "error",
		errors: "all",
	})
	return Result.isSuccess(result)
		? []
		: SchemaIssue.makeFormatterStandardSchemaV1()(result.failure.issue).issues.map(
				(issue) => issue.path?.map((step) => (typeof step === "object" ? step.key : step)) ?? [],
			)
}

/** The input with the key at `path` taken out, where it is there and null; the same input if not. */
const withoutNullAt = (value: Schema.Json, path: ReadonlyArray<PropertyKey>): Schema.Json => {
	const [key, ...rest] = path
	if (key === undefined) {
		return value
	}
	if (isList(value)) {
		const at = Number(key)
		const child = value[at]
		// a null in a list is no field left out
		if (child === undefined || rest.length === 0) {
			return value
		}
		const next = withoutNullAt(child, rest)
		return next === child ? value : value.map((each, place) => (place === at ? next : each))
	}
	if (!isRecord(value)) {
		return value
	}
	const name = String(key)
	const child = value[name]
	if (child === undefined) {
		return value
	}
	if (rest.length === 0) {
		return child === null
			? Object.fromEntries(Object.entries(value).filter(([each]) => each !== name))
			: value
	}
	const next = withoutNullAt(child, rest)
	return next === child
		? value
		: Object.fromEntries(
				Object.entries(value).map(([each, was]) => [each, each === name ? next : was]),
			)
}

/**
 * The input with each null a schema refused taken out, where taking it out leaves nothing wrong at
 * that place: null in an optional field means the field left out, for every command and at every
 * depth, whatever words describe used. A null the schema accepts (a field that may be cleared) was
 * never refused, so it stays; a null in a field that is needed stays too, and is refused as it was.
 */
export const withoutRefusedNulls = (
	schema: Schema.Codec<unknown, unknown>,
	input: Schema.Json,
): Schema.Json => {
	let current = input
	for (let round = 0; round < NULL_ROUNDS; round += 1) {
		let next = current
		for (const path of faultsIn(schema, current)) {
			const tried = withoutNullAt(next, path)
			// only where the key's own fault is gone: a needed field is not made missing
			if (tried !== next && !faultsIn(schema, tried).some((again) => samePath(again, path))) {
				next = tried
			}
		}
		if (next === current) {
			return current
		}
		current = next
	}
	return current
}

/** Nulls are taken out a level at a time, as deep as a definition goes. */
const NULL_ROUNDS = 8

const samePath = (a: ReadonlyArray<PropertyKey>, b: ReadonlyArray<PropertyKey>) =>
	a.length === b.length && a.every((step, at) => step === b[at])

/** Where a number is too big to keep (1e400 reads as Infinity) or no number (NaN), as a path; none when every one is whole. */
const unkeptNumberAt = (value: unknown, path: ReadonlyArray<string> = []): string | undefined => {
	if (typeof value === "number") {
		return Number.isFinite(value) ? undefined : path.join(".")
	}
	if (typeof value !== "object" || value === null) {
		return undefined
	}
	for (const [key, child] of Object.entries(value)) {
		const found = unkeptNumberAt(child, [...path, key])
		if (found !== undefined) {
			return found
		}
	}
	return undefined
}

/** A field in a refusal, as a path of its keys: `edits[0].text`. */
const pathText = (path: ReadonlyArray<PropertyKey>) =>
	path
		.map((step, at) =>
			typeof step === "number" ? `[${step}]` : at === 0 ? String(step) : `.${String(step)}`,
		)
		.join("")

/** The faults a caller meets most, a field left blank or filled too full, in plain words. */
const plainFault: SchemaIssue.CheckHook = (issue) => {
	const { minLength, maxLength } = issue.filter.annotations?.arbitraryConstraint ?? {}
	return minLength === 1
		? "can't be empty"
		: maxLength !== undefined
			? `can't be longer than ${maxLength}`
			: SchemaIssue.defaultCheckHook(issue)
}

/** What a schema found wrong, a line a fault, each naming its field first. */
const faultText = (issue: SchemaIssue.Issue): string =>
	SchemaIssue.makeFormatterStandardSchemaV1({ checkHook: plainFault })(issue)
		.issues.map(({ path = [], message }) => {
			const field = pathText(path.map((step) => (typeof step === "object" ? step.key : step)))
			return `${field === "" ? "" : `${field}: `}${message}.`
		})
		.join("\n")

/** Each command by its input schema, to name it in a refusal. */
let commandOf: ReadonlyMap<Schema.Top, string> | undefined

/**
 * Reads a command's input, or refuses it in words that name its fields: a field it does not take
 * (a misnamed one), one it needs that is missing, and every field it takes, so an agent's next
 * call is right without asking describe.
 */
export const decode = <S extends Schema.Codec<unknown, unknown>>(
	schema: S,
	input: unknown,
): S["Type"] => {
	const fields = fieldsOf(schema)
	const given = typeof input === "object" && input !== null ? Object.keys(input) : []
	const unkept = unkeptNumberAt(input)
	if (unkept !== undefined) {
		throw refusal(
			"BadInput",
			`"${unkept}" is a number too big to keep. A number takes a value between -1.7e308 and 1.7e308.`,
		)
	}
	// a key no field has is refused even where the schema would let it by (one with no fields)
	const unknown = SchemaAST.isObjects(schema.ast)
		? given.filter((key) => !fields.some((field) => field.name === key))
		: []
	const readable: unknown = Schema.is(Schema.Json)(input)
		? withoutRefusedNulls(schema, input)
		: input
	const result = Schema.decodeUnknownResult(schema)(readable, { onExcessProperty: "error" })
	if (Result.isSuccess(result) && unknown.length === 0) {
		return result.success
	}
	commandOf ??= new Map(Object.entries(Acts).map(([name, act]) => [act.input, name]))
	const command = commandOf.get(schema) ?? "This command"
	const missing = fields.filter((field) => !field.optional && !given.includes(field.name))
	const said =
		unknown.length > 0
			? `${command} takes no ${listed(unknown.map((key) => `"${key}"`))}.`
			: missing.length > 0
				? `${command} is missing ${listed(missing.map((field) => field.name))}.`
				: Result.isFailure(result)
					? (wrongItem(schema, input) ?? faultText(result.failure.issue))
					: ""
	const needs = fields.filter((field) => !field.optional).map((field) => field.name)
	const may = fields.filter((field) => field.optional).map((field) => field.name)
	const takes =
		fields.length === 0
			? "It takes nothing: send an empty input."
			: needs.length === 0
				? `It may take ${listed(may)}.`
				: `It needs ${listed(needs)}${may.length === 0 ? "" : `, and may take ${listed(may)}`}.`
	throw refusal("BadInput", `${said}\n${takes}`)
}

/** Where a record shows, for an answer: an issue by its number, or a project by its id. */
export interface WhereItIs {
	readonly issue?: number
	readonly project?: string
	readonly doc?: string
	readonly table?: string
	readonly rows?: ReadonlyArray<string>
	readonly message?: string
}

/** What a command did, and the issue or project to show for it. */
export type Done = {
	readonly preview?: typeof DesignPreview.Type
	readonly done: string
	readonly issue?: number
	readonly project?: string
	readonly doc?: string
	readonly table?: string
	readonly rows?: ReadonlyArray<string>
	/** the ids of the blocks a doc edit made */
	readonly made?: ReadonlyArray<string>
	readonly drawn?: string
	readonly copies?: Readonly<Record<string, string>>
	/** after MessagePost: the message's id */
	readonly message?: string
	/** after Recall of a note of its own: names its text as it is, for Remember to write over */
	readonly base?: string
	/** after BotAsk and BotSay: the conversation's id */
	readonly chat?: string
	/** after PictureMake: the picture's id */
	readonly picture?: string
	/** after MachineRead, MachineWrite and MachineRun: the act's id */
	readonly machineAct?: string
	/** after CodeStart and CodeSay: the session's id */
	readonly code?: string
}

/** Whether an answer carries anything flagged as from outside: `outside: true`, or the fields that are. */
export const carriesOutside = (value: unknown): boolean => {
	if (Array.isArray(value)) {
		return value.some(carriesOutside)
	}
	if (typeof value !== "object" || value === null) {
		return false
	}
	return Object.entries(value).some(([name, inner]) =>
		name === "outside"
			? inner === true || (Array.isArray(inner) && inner.length > 0)
			: carriesOutside(inner),
	)
}

import { Option, Schema } from "effect"

// A tool step's action, as a form: each field of the action's input schema, typed by what the
// schema says it is, with its value in the step's input as JSON text. The form keeps the text, so
// whatever a person fills in and whatever the step holds as JSON are one thing. Fields of the
// trigger and earlier steps can be written into any of them as {{...}}.

/** What a field is, so a person fills it in with the right control. */
type ToolFieldKind =
	| { readonly _tag: "Text" }
	| { readonly _tag: "Long" }
	| { readonly _tag: "Number" }
	| { readonly _tag: "Yes" }
	| { readonly _tag: "Choice"; readonly options: ReadonlyArray<string> }
	| { readonly _tag: "List" }
	| { readonly _tag: "Json" }

/** One field of an action's input, named by the path it sits at ("address.city" for nested ones). */
export interface ToolField {
	readonly path: string
	readonly name: string
	readonly required: boolean
	readonly kind: ToolFieldKind
}
/** One action a tool step names: an MCP tool of the connection, or an operation of its API. */
export type ToolAction =
	| { readonly _tag: "Mcp"; readonly tool: string; readonly inputSchema: Schema.Json }
	| { readonly _tag: "Api"; readonly operation: Schema.Json }

/**
 * The action a step keeps, as its JSON says it: an MCP one names its tool and its schema, an API
 * one names the operation, whose name says it was picked; none for anything else.
 */
export const actionPickedOf = (held: Schema.Json): ToolAction | undefined => {
	if (held === null || typeof held !== "object" || Array.isArray(held) || !("_tag" in held)) {
		return undefined
	}
	if (held._tag === "Mcp" && typeof held.tool === "string" && "inputSchema" in held) {
		return { _tag: "Mcp", tool: held.tool, inputSchema: held.inputSchema }
	}
	if (
		held._tag === "Api" &&
		typeof held.operation === "object" &&
		held.operation !== null &&
		"name" in held.operation &&
		typeof held.operation.name === "string"
	) {
		return { _tag: "Api", operation: held.operation }
	}
	return undefined
}

/**
 * What an action's fields start from: an MCP action's own schema, or an API operation's
 * input_schema — the one place both the view and the edit read it, so a field typed is a field
 * kept wherever it is looked at from.
 */
export const actionSchemaOf = (picked: ToolAction): Schema.Json => {
	if (picked._tag !== "Api") {
		return typeof picked.inputSchema === "object" && picked.inputSchema !== null
			? picked.inputSchema
			: null
	}
	const said = picked.operation
	return said !== null &&
		typeof said === "object" &&
		!Array.isArray(said) &&
		"input_schema" in said &&
		isJsonObject(said.input_schema)
		? said.input_schema
		: null
}

/** Whether a value of JSON is an object of it: what a field's schema walks into. */
const isJsonObject = (value: Schema.Json | undefined): value is Schema.JsonObject =>
	typeof value === "object" && value !== null && !Array.isArray(value)

/** What a field's type is, once the parts that only say "may be none" are set aside. */
const kindOf = (schema: Schema.Json): ToolFieldKind => {
	if (!isJsonObject(schema)) {
		return { _tag: "Json" }
	}
	const words =
		typeof schema.enum === "object" && schema.enum !== null && Array.isArray(schema.enum)
			? schema.enum.filter((each) => typeof each === "string")
			: []
	if (words.length > 0) {
		return { _tag: "Choice", options: words }
	}
	if (schema.type === "integer" || schema.type === "number") {
		return { _tag: "Number" }
	}
	if (schema.type === "boolean") {
		return { _tag: "Yes" }
	}
	if (schema.type === "array") {
		return { _tag: "List" }
	}
	if (schema.type === "object") {
		return { _tag: "Json" }
	}
	if (schema.type === "string") {
		const long =
			typeof schema.format === "string" ||
			(typeof schema.maxLength === "number" && schema.maxLength > 200)
		return long ? { _tag: "Long" } : { _tag: "Text" }
	}
	return { _tag: "Json" }
}

/** The names an input schema says it needs, as a lookup by name. */
const requiredOf = (listed: unknown): Record<string, true> =>
	Object.fromEntries(
		(Array.isArray(listed) ? listed : [])
			.filter((each) => typeof each === "string")
			.map((each): [string, true] => [each, true]),
	)

/** One level of an input schema's fields, walked with the path the level sits at. */
const fieldsAt = (
	properties: Readonly<Record<string, Schema.Json>>,
	required: Record<string, true>,
	at: string,
): ReadonlyArray<ToolField> =>
	Object.entries(properties).flatMap(([name, said]) => {
		const path = at === "" ? name : `${at}.${name}`
		if (isJsonObject(said) && said.type === "object" && isJsonObject(said.properties)) {
			return fieldsAt(said.properties, requiredOf(said.required), path)
		}
		return [{ path, name, required: required[name] === true, kind: kindOf(said) }]
	})

/**
 * The fields of an action's input schema, each in the order the schema lists them; none for a
 * schema that isn't one. Nested objects become dotted fields; anything the controls can't take is
 * one Json field, filled in as it is written.
 */
export const toolFieldsOf = (schema: Schema.Json): ReadonlyArray<ToolField> => {
	if (!isJsonObject(schema)) {
		return []
	}
	const properties = schema.properties
	if (!isJsonObject(properties)) {
		return []
	}
	return fieldsAt(properties, requiredOf(schema.required), "")
}

const readInput = Schema.decodeUnknownOption(
	Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)),
)

const readJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json))

/** A step's input as the object it is, when it is one. */
const objectOf = (text: string): Readonly<Record<string, Schema.Json>> | undefined =>
	Option.getOrUndefined(readInput(text === "" ? "{}" : text))

/** What sits at a path of an object, through the dotted parts of the path. */
const atPath = (
	held: Readonly<Record<string, Schema.Json>>,
	path: string,
): Schema.Json | undefined => {
	let where: Schema.Json | undefined = held
	for (const part of path.split(".")) {
		if (where === undefined || !isJsonObject(where)) {
			return undefined
		}
		where = where[part]
	}
	return where
}

/** What a field holds, as its control shows it: a list as words with commas between. */
export const toolInputText = (input: string, field: ToolField): string | undefined => {
	const held = objectOf(input)
	if (held === undefined) {
		return undefined
	}
	const value = atPath(held, field.path)
	if (value === undefined || value === null) {
		return ""
	}
	if (typeof value === "boolean") {
		return value ? "yes" : "no"
	}
	if (Array.isArray(value)) {
		return value.map(String).join(", ")
	}
	return typeof value === "object" ? JSON.stringify(value) : String(value)
}

/** What a person typed for a field, as the type the field has while it reads as one; none for nothing typed. */
const valueOf = (kind: ToolFieldKind, text: string): Schema.Json | undefined => {
	const typed = text.trim()
	if (typed === "") {
		return undefined
	}
	// what fills in at run time stays as written
	const templated = typed.includes("{{")
	switch (kind._tag) {
		case "Number":
			return !templated && Number.isFinite(Number(typed)) ? Number(typed) : text
		case "Yes":
			return typed === "yes" ? true : typed === "no" ? false : text
		case "List":
			return templated
				? [text]
				: typed
						.split(",")
						.map((item) => item.trim())
						.filter((item) => item !== "")
		case "Json":
			return Option.getOrUndefined(readJson(typed)) ?? text
		case "Choice":
		case "Text":
		case "Long":
			return text
	}
}

/** The input with the value at a path set, and the empty holders along the path taken out. */
const withAt = (
	held: Readonly<Record<string, Schema.Json>>,
	parts: ReadonlyArray<string>,
	value: Schema.Json | undefined,
): Readonly<Record<string, Schema.Json>> => {
	const [head, ...rest] = parts
	if (head === undefined) {
		return held
	}
	const beside = Object.fromEntries(Object.entries(held).filter(([name]) => name !== head))
	if (rest.length === 0) {
		return value === undefined ? beside : { ...beside, [head]: value }
	}
	const below = held[head]
	const inner = isJsonObject(below) ? below : {}
	const made = withAt(inner, rest, value)
	return Object.keys(made).length === 0 ? beside : { ...beside, [head]: made }
}

/**
 * The input as JSON text with one field set to what a person typed. Nothing typed takes the field
 * out. Undefined when the input isn't an object of fields, which is then written as text.
 */
export const withToolInput = (
	input: string,
	field: ToolField,
	text: string,
): string | undefined => {
	const held = objectOf(input)
	if (held === undefined) {
		return undefined
	}
	return JSON.stringify(withAt(held, field.path.split("."), valueOf(field.kind, text)), null, 2)
}

/**
 * What a person typed for a step's try, as the JSON each field names by its path: only what was
 * typed, and what a field holds by its kind (a number a number, a list split on commas).
 */
export const samplesOf = (
	fields: ReadonlyArray<ToolField>,
	typed: Readonly<Record<string, string>>,
): Record<string, Schema.Json> =>
	Object.fromEntries(
		fields.flatMap((field) => {
			const value = valueOf(field.kind, typed[field.path] ?? "")
			return value === undefined ? [] : [[field.path, value] as const]
		}),
	)

/** The fields the input needs that hold nothing: the ones a person still has to fill in. */
export const unfilledOf = (
	input: string,
	fields: ReadonlyArray<ToolField>,
): ReadonlyArray<string> => {
	const held = objectOf(input)
	if (held === undefined) {
		return fields.flatMap((field) => (field.required ? [field.path] : []))
	}
	return fields.flatMap((field) => {
		if (!field.required) {
			return []
		}
		const value = atPath(held, field.path)
		return value === undefined || value === null || value === "" ? [field.path] : []
	})
}

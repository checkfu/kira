import { Option, Schema } from "effect"

// A form a connected server asks its person to fill in, while a call of one of its tools waits. The
// words are the server's: nothing in them is trusted, and a form is drawn only when all of it can be:
// a few flat fields of text, a number, a yes or no, or one of a list. One that asks for a password
// or a key is refused whole, and can only be declined. The answer is the protocol's own, for the
// server alone.

/** What a server's form is named by wherever a held call has a tool's name: no server can pick the name of a tool of kira's. */
export const FORM_TOOL = "server_form"

const Property = Schema.Struct({
	type: Schema.Literals(["string", "integer", "number", "boolean"]),
	title: Schema.optionalKey(Schema.String),
	description: Schema.optionalKey(Schema.String),
	format: Schema.optionalKey(Schema.String),
	writeOnly: Schema.optionalKey(Schema.Boolean),
	enum: Schema.optionalKey(Schema.Array(Schema.String)),
	enumNames: Schema.optionalKey(Schema.Array(Schema.String)),
	oneOf: Schema.optionalKey(
		Schema.Array(Schema.Struct({ const: Schema.String, title: Schema.optionalKey(Schema.String) })),
	),
	minimum: Schema.optionalKey(Schema.Finite),
	maximum: Schema.optionalKey(Schema.Finite),
	minLength: Schema.optionalKey(Schema.Int),
	maxLength: Schema.optionalKey(Schema.Int),
	default: Schema.optionalKey(Schema.Union([Schema.String, Schema.Finite, Schema.Boolean])),
})
type Property = typeof Property.Type

const Request = Schema.Struct({
	method: Schema.Literal("elicitation/create"),
	params: Schema.Struct({
		// a request to open a page of the server's own names another mode: it is no form
		mode: Schema.optionalKey(Schema.Literal("form")),
		message: Schema.String,
		requestedSchema: Schema.Struct({
			type: Schema.Literal("object"),
			properties: Schema.Record(Schema.String, Property),
			required: Schema.optionalKey(Schema.Array(Schema.String)),
		}),
	}),
})
type Request = typeof Request.Type

const readAsking = Schema.decodeUnknownOption(Schema.Struct({ input_requests: Schema.Unknown }))
const readRequests = Schema.decodeUnknownOption(Schema.Record(Schema.String, Request))

/** One field of a form, as its card draws it. */
export const AskedField = Schema.Struct({
	/** its place in the form: what its value is sent under */
	id: Schema.String,
	/** the server's own name for it */
	name: Schema.String,
	label: Schema.String,
	hint: Schema.optionalKey(Schema.String),
	required: Schema.Boolean,
	kind: Schema.Literals(["text", "number", "whole", "yes_no", "choice"]),
	/** what a text is, when the server says */
	of: Schema.optionalKey(Schema.Literals(["email", "url", "date"])),
	choices: Schema.optionalKey(
		Schema.Array(Schema.Struct({ value: Schema.String, label: Schema.String })),
	),
	/** the least and the most of a number, or of a text's length */
	least: Schema.optionalKey(Schema.Finite),
	most: Schema.optionalKey(Schema.Finite),
	/** what it holds before its person changes it */
	given: Schema.optionalKey(Schema.String),
})
export type AskedField = typeof AskedField.Type

export const ServerForm = Schema.Struct({
	/** the server's tool that waits on it */
	tool: Schema.String,
	/** one for each thing the server asked at once, under the server's own key */
	parts: Schema.Array(
		Schema.Struct({
			key: Schema.String,
			message: Schema.String,
			fields: Schema.Array(AskedField),
		}),
	),
	/** why it can't be filled in, in kira's words: it can only be declined */
	refused: Schema.optionalKey(Schema.String),
})
export type ServerForm = typeof ServerForm.Type

/** A form with who asks, from the connection kira holds: never from the server's own words. */
export const FormShown = Schema.Struct({
	...ServerForm.fields,
	/** the connection's name, as its person knows it */
	from: Schema.String,
	/** the address an answer goes to; none where kira holds no such connection */
	goesTo: Schema.NullOr(Schema.String),
})
export type FormShown = typeof FormShown.Type

/** The most fields of a form, choices of one field, and characters of each of its words. */
const FIELDS_MOST = 20
const CHOICES_MOST = 100
const MESSAGE_MOST = 2000
const HINT_MOST = 500
const LABEL_MOST = 200
/** The most characters of a value a person may send. */
const VALUE_MOST = 4000

const UNREADABLE = "It asks in a way kira can't show as a few fields, so it can only be declined."
const SECRET =
	"It asks for a password or a key, which is never given in a form. Decline it. If the service needs a new key, sign in to its connection again."

const SECRET_WORDS =
	/\bpass ?(?:word|code|phrase)s?\b|\bpasswd\b|\bpwd\b|\bpin\b|\bsecrets?\b|\bcredentials?\b|\btoken\b|\b(?:api|access|private|auth|signing|encryption|recovery|backup|security|verification) ?(?:key|code)s?\b|\bone ?time (?:password|code)\b|\botp\b|\b[2m]fa\b/iu

/** Words as they are read, whatever is hidden between their letters: "apiKey" and "api_key" are "api key". */
const plainly = (words: string): string =>
	words
		.normalize("NFKC")
		.replaceAll(/\p{Cf}/gu, "")
		.replaceAll(/([a-z0-9])([A-Z])/gu, "$1 $2")
		.replaceAll(/[\s_\-.]+/gu, " ")
		.trim()

const asksASecret = (name: string, property: Property): boolean =>
	property.format === "password" ||
	property.writeOnly === true ||
	[name, property.title ?? "", property.description ?? ""].some(
		(words) => SECRET_WORDS.test(plainly(words)) || /^key$/iu.test(plainly(words)),
	)

const cut = (text: string, most: number) =>
	text.length > most ? `${text.slice(0, most - 1)}…` : text

const YES_NO = [
	{ value: "true", label: "Yes" },
	{ value: "false", label: "No" },
]

/** The choices of a field that has any: under the words the server gives each, or as they are. */
const choicesOf = (property: Property) => {
	if (property.type === "boolean") {
		return YES_NO
	}
	if (property.type !== "string") {
		return undefined
	}
	if (property.oneOf !== undefined) {
		return property.oneOf.map((each) => ({
			value: each.const,
			label: cut(each.title ?? each.const, LABEL_MOST),
		}))
	}
	return property.enum?.map((value, at) => ({
		value,
		label: cut(property.enumNames?.[at] ?? value, LABEL_MOST),
	}))
}

const TEXTS = { email: "email", uri: "url", date: "date" } as const
const textOf = (format: string | undefined) =>
	format === "email" || format === "uri" || format === "date" ? { of: TEXTS[format] } : {}

const boundsOf = (least: number | undefined, most: number | undefined) => ({
	...(least === undefined ? {} : { least }),
	...(most === undefined ? {} : { most }),
})

const fieldOf = (id: string, name: string, property: Property, required: boolean): AskedField => {
	const choices = choicesOf(property)
	const given = property.default === undefined ? undefined : String(property.default)
	const hint = property.description?.trim() ?? ""
	const about = {
		id,
		name,
		label: cut(property.title?.trim() || name, LABEL_MOST),
		...(hint === "" ? {} : { hint: cut(hint, HINT_MOST) }),
		required,
	}
	if (choices !== undefined) {
		return {
			...about,
			kind: property.type === "boolean" ? "yes_no" : "choice",
			choices,
			...(given !== undefined && choices.some(({ value }) => value === given) ? { given } : {}),
		}
	}
	const filled = given === undefined ? {} : { given }
	return property.type === "string"
		? {
				...about,
				kind: "text",
				...textOf(property.format),
				...boundsOf(property.minLength, property.maxLength),
				...filled,
			}
		: {
				...about,
				kind: property.type === "integer" ? "whole" : "number",
				...boundsOf(property.minimum, property.maximum),
				...filled,
			}
}

/** Whether every field can be drawn whole: none too many, none left out, no choice cut short. */
const drawable = (requests: ReadonlyArray<Request>): boolean => {
	const properties = requests.flatMap(({ params }) =>
		Object.values(params.requestedSchema.properties),
	)
	return (
		requests.length > 0 &&
		properties.length <= FIELDS_MOST &&
		requests.every(({ params: { requestedSchema } }) =>
			(requestedSchema.required ?? []).every((name) =>
				Object.hasOwn(requestedSchema.properties, name),
			),
		) &&
		properties.every((property) => {
			const choices = choicesOf(property)
			return (
				choices === undefined ||
				(choices.length > 0 &&
					choices.length <= CHOICES_MOST &&
					choices.every(({ value }) => value.length <= VALUE_MOST))
			)
		})
	)
}

/**
 * The form a server's call stopped for, from what the agent service says the call was made with;
 * none where it asks nothing. One that can't be drawn, or that asks for a secret, is refused.
 */
export const serverFormOf = (tool: string, input: unknown): ServerForm | undefined => {
	const asking = readAsking(input)
	if (Option.isNone(asking)) {
		return undefined
	}
	const asked = Option.match(readRequests(asking.value.input_requests), {
		onNone: (): ReadonlyArray<readonly [string, Request]> => [],
		onSome: (requests) => Object.entries(requests),
	})
	if (!drawable(asked.map(([, request]) => request))) {
		return { tool, parts: [], refused: UNREADABLE }
	}
	const secret = asked.some(
		([, { params }]) =>
			SECRET_WORDS.test(plainly(params.message)) ||
			Object.entries(params.requestedSchema.properties).some(([name, property]) =>
				asksASecret(name, property),
			),
	)
	return {
		tool,
		parts: asked.map(([key, { params }], part) => ({
			key,
			message: cut(params.message.trim(), MESSAGE_MOST),
			fields: secret
				? []
				: Object.entries(params.requestedSchema.properties).map(([name, property], at) =>
						fieldOf(
							`${part}-${at}`,
							name,
							property,
							params.requestedSchema.required?.includes(name) === true,
						),
					),
		})),
		...(secret ? { refused: SECRET } : {}),
	}
}

/** Its person's answer: the fields filled in, by each one's place; a no; or closed without either. */
export const FormAnswer = Schema.Union([
	Schema.Struct({
		action: Schema.Literal("accept"),
		values: Schema.Record(Schema.String, Schema.String.check(Schema.isMaxLength(VALUE_MOST))),
	}),
	Schema.Struct({ action: Schema.Literals(["decline", "cancel"]) }),
])
export type FormAnswer = typeof FormAnswer.Type

const rangeOf = ({ least, most }: AskedField, unit: string): string =>
	least !== undefined && most !== undefined
		? ` from ${least} to ${most}${unit}`
		: least !== undefined
			? ` of ${least}${unit} or more`
			: most !== undefined
				? ` of ${most}${unit} or less`
				: ""

/** What a field takes, in words. */
export const wantedOf = (field: AskedField): string => {
	switch (field.kind) {
		case "text":
			return `a text${rangeOf(field, " characters")}`
		case "number":
			return `a number${rangeOf(field, "")}`
		case "whole":
			return `a whole number${rangeOf(field, "")}`
		case "yes_no":
			return "a yes or a no"
		case "choice":
			return "one of its choices"
	}
}

const within = (size: number, { least, most }: AskedField): boolean =>
	size >= (least ?? -Infinity) && size <= (most ?? Infinity)

/** A value as the server takes it, from the text its person gave; none where it is not one. */
const valueOf = (field: AskedField, text: string): string | number | boolean | undefined => {
	switch (field.kind) {
		case "text":
			return within(Array.from(text).length, field) ? text : undefined
		case "number":
		case "whole": {
			const value = Number(text)
			const taken = field.kind === "whole" ? Number.isSafeInteger(value) : Number.isFinite(value)
			return taken && within(value, field) ? value : undefined
		}
		case "yes_no":
			return text === "true" ? true : text === "false" ? false : undefined
		case "choice":
			return field.choices?.some(({ value }) => value === text) === true ? text : undefined
	}
}

/** What goes back to the server for an answer, or why it can't, in words. */
type FormReply =
	| { readonly _tag: "Reply"; readonly text: string }
	| { readonly _tag: "Wrong"; readonly why: string }

/** The service takes one answer alone for one thing asked, and answers by the server's keys for several. */
const replyWith = (answers: ReadonlyArray<readonly [string, Schema.JsonObject]>): string => {
	const [only] = answers
	return JSON.stringify(
		answers.length === 1 && only !== undefined ? only[1] : Object.fromEntries(answers),
	)
}

/** The reply that sends nothing of a form: a no, or closed without either. */
export const nothingSent = (form: ServerForm, action: "decline" | "cancel"): string =>
	// what could not be read has no keys to answer under: one no is a no to all of it
	form.parts.length === 0
		? JSON.stringify({ action })
		: replyWith(form.parts.map(({ key }) => [key, { action }]))

export const replyTo = (form: ServerForm, answer: FormAnswer): FormReply => {
	if (answer.action !== "accept") {
		return { _tag: "Reply", text: nothingSent(form, answer.action) }
	}
	if (form.refused !== undefined) {
		return { _tag: "Wrong", why: form.refused }
	}
	const answers: Array<readonly [string, Schema.JsonObject]> = []
	for (const { key, fields } of form.parts) {
		const content: Array<readonly [string, string | number | boolean]> = []
		for (const field of fields) {
			const text = answer.values[field.id] ?? ""
			if (text.trim() === "") {
				if (field.required) {
					return { _tag: "Wrong", why: `“${field.label}” needs an answer: ${wantedOf(field)}.` }
				}
				continue
			}
			const value = valueOf(field, text)
			if (value === undefined) {
				return { _tag: "Wrong", why: `“${field.label}” takes ${wantedOf(field)}.` }
			}
			content.push([field.name, value])
		}
		answers.push([key, { action: "accept", content: Object.fromEntries(content) }])
	}
	return { _tag: "Reply", text: replyWith(answers) }
}

const Went = Schema.Struct({ action: Schema.Literals(["accept", "decline", "cancel"]) })
const readWent = Schema.decodeUnknownOption(
	Schema.fromJsonString(Schema.Union([Went, Schema.Record(Schema.String, Went)])),
)
const WENT = {
	accept: "Sent to the server.",
	decline: "Declined.",
	cancel: "Closed without an answer.",
} as const

/**
 * How a form was answered, from the reply the agent service keeps: what a conversation shows in the
 * reply's place, since what was filled in is the server's alone. None for any other answer.
 */
export const saidOfReply = (reply: string): string | undefined => {
	const read = Option.getOrUndefined(readWent(reply))
	if (read === undefined) {
		return undefined
	}
	const went = Schema.is(Went)(read) ? read : Object.values(read)[0]
	return went === undefined ? undefined : WENT[went.action]
}

import { Option, Schema } from "effect"

// A project's saved prompts: words its people send to coding sessions again and again, each under a
// name. The project's one field holds them all, so a change of them is a line of its history like
// any other, and is undone like one.

/** The most a project keeps. */
export const PROMPTS_MOST = 50
export const PROMPT_TEXT_MOST = 4000
export const PROMPT_NAME_MOST = 80

export const SavedPrompt = Schema.Struct({
	/** what "/" finds it by */
	name: Schema.String.check(
		Schema.isTrimmed(),
		Schema.isMinLength(1),
		Schema.isMaxLength(PROMPT_NAME_MOST),
	),
	text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(PROMPT_TEXT_MOST)),
})
export type SavedPrompt = typeof SavedPrompt.Type

const isPrompts = Schema.Array(SavedPrompt).check(
	Schema.isMinLength(1),
	Schema.isMaxLength(PROMPTS_MOST),
	Schema.makeFilter(
		(prompts: ReadonlyArray<SavedPrompt>) =>
			new Set(prompts.map(({ name }) => name.toLowerCase())).size === prompts.length,
	),
)
const read = Schema.decodeUnknownOption(Schema.fromJsonString(isPrompts))

/** What the field takes: a list as JSON, no two of one name. None is null, never an empty list. */
export const PromptsText = Schema.String.check(
	Schema.makeFilter((text: string) => Option.isSome(read(text))),
)

/**
 * What a project's field holds. Unreadable: something is stored there that this build can't read.
 * It shows as none and is left as it is: nobody is offered to add to it, which would replace it.
 */
export type PromptsHeld =
	| { readonly _tag: "Held"; readonly prompts: ReadonlyArray<SavedPrompt> }
	| { readonly _tag: "Unreadable" }

export const promptsHeld = (stored: string | null | undefined): PromptsHeld =>
	stored === null || stored === undefined
		? { _tag: "Held", prompts: [] }
		: Option.match(read(stored), {
				onNone: () => ({ _tag: "Unreadable" }),
				onSome: (prompts) => ({ _tag: "Held", prompts }),
			})

/** The prompts as the field holds them, by name; null for none. */
export const promptsText = (prompts: ReadonlyArray<SavedPrompt>): string | null =>
	prompts.length === 0
		? null
		: JSON.stringify(prompts.toSorted((a, b) => a.name.localeCompare(b.name)))

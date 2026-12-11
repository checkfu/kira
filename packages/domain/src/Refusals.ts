import { refusals, wordsOver } from "@kira/kit/Refusal"
import { Kira } from "./Kira.model.ts"

const declared = (refusal: { readonly rejects?: ReadonlyArray<unknown> | undefined }) =>
	refusal.rejects ?? []

/**
 * The one sentence each refusal is shown with, by its tag: the kit's, then
 * every refusal a command or query of the model declares. The door and the
 * screens both read it here, so the same refusal reads the same everywhere.
 */
export const refusalWords = new Map([
	...wordsOver([
		...refusals,
		...Kira.commands.flatMap(declared),
		...Kira.queries.flatMap((query) => declared(query.definition)),
	]),
	["CommandIdReused", "This key was already used for a different command, so use a new one."],
])

/** The sentence for a refusal, by its tag. */
export const wordsFor = (tag: string) => refusalWords.get(tag) ?? `This was refused (${tag}).`

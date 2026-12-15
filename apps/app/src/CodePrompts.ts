import { promptsHeld } from "@kira/board/SavedPrompts"
import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { Loaded } from "./kira/Selectors.ts"
import type { ComposerCommand } from "./ui/uicontext/components/Composer.ts"

// What "/" offers at the start of a session's message: its project's saved prompts. One picked puts
// its words in the box, to change before they are sent.

/** The project to read for them; none for a session in no project. */
export const promptsOf = (project: string | null | undefined) =>
	project === null || project === undefined ? undefined : { id: project }

/** The first of a prompt's words, on one line, beside its name. */
const beginning = (text: string): string => text.trim().split("\n")[0] ?? ""

export const promptsNamed = (
	project: Loaded<{ readonly project: { readonly prompts?: string | null | undefined } }>,
): ReadonlyArray<ComposerCommand> => {
	const held = promptsHeld(Option.getOrUndefined(AsyncResult.value(project))?.project.prompts)
	return held._tag === "Unreadable"
		? []
		: held.prompts.map(({ name, text }) => ({ name, description: beginning(text), text }))
}

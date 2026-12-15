import { isRefName } from "@kira/board/SessionBase"
import type { StartFrom as StartPick } from "@kira/board/StartFrom"

// What a person types to say where a session starts: nothing (its project's base branch, or the
// repository's default), a branch's name, or `#12` for pull request 12. The board checks it again,
// and a machine once more before git sees it.

/** The most a pull request's number can be: the board's own limit. */
const PULL_MOST = 10_000_000

/** What was typed, as the start asks for it, or why it is no place to start from. */
export type StartFromRead =
	| { readonly _tag: "Nothing" }
	| { readonly _tag: "From"; readonly base: StartPick }
	| { readonly _tag: "Refused"; readonly why: string }

export const startFromOf = (typed: string): StartFromRead => {
	const text = typed.trim()
	if (text === "") {
		return { _tag: "Nothing" }
	}
	if (text.startsWith("#")) {
		const digits = text.slice(1)
		const number = /^[0-9]{1,8}$/u.test(digits) ? Number(digits) : 0
		return number >= 1 && number <= PULL_MOST
			? { _tag: "From", base: { kind: "pull", number } }
			: { _tag: "Refused", why: "A pull request is its number after a #, like #12." }
	}
	return isRefName(text)
		? { _tag: "From", base: { kind: "branch", name: text } }
		: { _tag: "Refused", why: `"${text}" is not a branch name.` }
}

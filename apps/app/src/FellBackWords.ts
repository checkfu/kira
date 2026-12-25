import type { SessionPlace } from "@kira/board/MachineWords"

// A worktree begins where its session was asked to: on a branch, or a pull request. When the
// machine could not, it began where its folder stands and says why, as a word; the person is told
// in these words.

type FellBack = Extract<SessionPlace, { readonly _tag: "Worktree" }>["fellBack"]

/** What a session that did not begin where it was asked to says of it, with the one fact that made it so. */
export const fellBackWords = (fellBack: NonNullable<FellBack>): string => {
	const named = fellBack.name ?? "the branch asked for"
	switch (fellBack.why) {
		case "not_found":
			return `Started from where its folder stands: ${named} is nowhere on origin or on that machine.`
		case "origin_unreachable":
			return `Started from ${named} as it stands on that machine: origin could not be reached for it.`
		case "bad_name":
			return "Started from where its folder stands: what was asked for is not a branch name."
		case "bad_number":
			return "Started from where its folder stands: what was asked for is not a pull request's number."
		case "folders_unset":
			return "The whole repository is checked out: git on that machine could not check out only the folders asked for."
		default:
			return "Started from where its folder stands, not where it was asked to."
	}
}

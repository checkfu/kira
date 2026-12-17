import { Schema } from "effect"

// Merging a session's pull request from kira: its owner's press, told to its agent, which runs the
// code host's own command for it. Nothing goes by what kira remembers: the pull request is read from
// the host as the question opens, and again at the press, and the commit its owner was shown goes
// with the command, so the host refuses one that moved. What protects the branch there always holds.

/** How a project merges; none picked is squash. */
export const MergeMethod = Schema.Literals(["squash", "merge", "rebase"])
export type MergeMethod = typeof MergeMethod.Type
export const STANDARD_MERGE: MergeMethod = "squash"

/** A commit's whole name. */
export const Commit = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/u))

/** A pull request as the code host says it stands at this moment. Its branch's name is outside text. */
export const PullNow = Schema.Struct({
	/** owner/name */
	repo: Schema.String,
	number: Schema.Int,
	/** open and ready; a draft, or one closed or merged, has nothing to merge */
	stands: Schema.Literals(["open", "draft", "closed", "merged"]),
	/** the branch it goes into */
	into: Schema.String,
	/** the commit at its head */
	head: Commit,
	/** the checks on that commit: `none` when the host ran none */
	checks: Schema.Literals(["passing", "failing", "running", "none"]),
})
export type PullNow = typeof PullNow.Type

/** How its checks stand, in a sentence. */
export const checksSentence = (checks: PullNow["checks"]): string => {
	switch (checks) {
		case "passing": {
			return "Its checks pass."
		}
		case "failing": {
			return "Its checks are failing."
		}
		case "running": {
			return "Its checks are still running."
		}
		case "none": {
			return "It has no checks."
		}
	}
}

/** Checks that have not passed: merging then takes its owner's second yes, to just that. */
export const Doubt = Schema.Literals(["failing", "running"])
export type Doubt = typeof Doubt.Type
export const doubtOf = ({ checks }: Pick<PullNow, "checks">): Doubt | null =>
	checks === "failing" || checks === "running" ? checks : null

/** Why there is nothing to merge, in a sentence; null for one that is open and ready. */
export const unmergeable = ({ stands }: Pick<PullNow, "stands">): string | null => {
	switch (stands) {
		case "open": {
			return null
		}
		case "draft": {
			return "It is still a draft."
		}
		case "closed": {
			return "It was closed."
		}
		case "merged": {
			return "It is merged already."
		}
	}
}

/** What the agent is told: one command, on that commit and no other, and to stop if it is refused. */
export const askToMerge = (
	{ repo, number, head }: Pick<PullNow, "repo" | "number" | "head">,
	method: MergeMethod,
): string =>
	[
		`Merge your pull request #${number} now, with this command and nothing before it:`,
		`\`gh pr merge ${number} --repo ${repo} --${method} --match-head-commit ${head}\``,
		"Don't add --admin or --auto, and don't push anything first. If it is refused, or `gh` is missing or not signed in, say exactly what it answered and stop.",
	].join("\n\n")

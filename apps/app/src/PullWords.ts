import type { PullListed } from "@kira/board/PullRequests"

/** What its reviewers say of a pull request, in words. */
export const REVIEWED = {
	approved: "Approved",
	changes_requested: "Changes requested",
} as const satisfies Record<NonNullable<PullListed["review"]>, string>

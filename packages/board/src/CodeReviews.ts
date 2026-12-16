import { Schema } from "effect"

// REVIEW_LOOKS_MOST: the longest a project's "What to look for in review" may be. The setting fed
// a review of a session's changes, a feature Kira has taken away; the column stays for the rows
// that have it, and so does the longest it may be.

export const REVIEW_LOOKS_MOST = 4000
export const ReviewLooks = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(REVIEW_LOOKS_MOST),
)

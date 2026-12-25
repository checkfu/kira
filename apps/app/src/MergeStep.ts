import { PullNow, unmergeable } from "@kira/board/PullMerge"
import { Schema } from "effect"

/** Where the question before merging a pull request stands, once its person pressed Merge. */
export const MergeStep = Schema.Union([
	/** it is being read from the code host */
	Schema.TaggedStruct("LookingToMerge", {}),
	/** it could not be read, or there is nothing to merge: said, with a link and no button that merges */
	Schema.TaggedStruct("CannotMerge", { reason: Schema.String }),
	/**
	 * asking whether to merge it as the host says it stands; `again`: once more, since its checks have
	 * not passed
	 */
	Schema.TaggedStruct("ConfirmingMerge", { now: PullNow, again: Schema.Boolean }),
])
export type MergeStep = typeof MergeStep.Type

/** The page is asking about merging, or getting ready to. */
export const isAboutMerge = Schema.is(MergeStep)

/** What is asked once it was read, or why nothing is. */
export const lookedToMerge = (now: PullNow | null, reason: string): MergeStep => {
	const not = now === null ? reason : unmergeable(now)
	return now === null || not !== null
		? { _tag: "CannotMerge", reason: not ?? reason }
		: { _tag: "ConfirmingMerge", now, again: false }
}

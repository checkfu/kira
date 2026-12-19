import { formatNumber } from "./domain/Format.ts"
import { countLabel, labels } from "./locale/labels.ts"
import type { LabelSource } from "./locale/labels.ts"
import { diffStatLabels } from "./locale/en/diffStat.ts"

const { t } = labels(diffStatLabels)

// Diff Stat's words, on any host: what a screen reader hears for "+297 −2".

/** "297 lines added, 2 removed": the stat in words; in the reader's language when given `h`. */
export const diffStatText = (
	additions: number,
	deletions: number,
	locale?: string,
	from: LabelSource = {},
) => {
	const lines = (n: number) => countLabel(from, n, "line", locale)
	if (additions === 0 && deletions === 0) {
		return t(from, "diffStat.noChanges")
	}
	if (deletions === 0) {
		return t(from, "diffStat.added", { lines: lines(additions) })
	}
	if (additions === 0) {
		return t(from, "diffStat.removed", { lines: lines(deletions) })
	}
	return t(from, "diffStat.addedRemoved", {
		lines: lines(additions),
		removed: formatNumber(deletions, locale),
	})
}

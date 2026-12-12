import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { IssueCounts } from "./Kira.ts"
import type { Status } from "./Issue.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { text } from "./text.stylex.ts"

const styles = stylex.create({
	count: { marginInlineStart: "auto", fontSize: text.base, color: color.muted },
})

const TRIAGE: Status = "triage"

/** How many issues wait in triage, beside its link; nothing when none do. */
export const TriageCount = Html.component({
	name: "TriageCount",
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ Noop: {} }),
	queries: {
		counts: { query: IssueCounts, args: () => ({ filter: { statuses: [TRIAGE] } }) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const waiting = Option.getOrUndefined(AsyncResult.value(h.queries.counts))?.["triage"] ?? 0
		return waiting === 0
			? h.span.attrs({ hidden: "" })
			: h.span
					.attrs({ "aria-label": `${waiting} waiting`, ...sx(styles.count) })
					.children(String(waiting))
	},
})

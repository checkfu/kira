import * as stylex from "@stylexjs/stylex"
import { cycleStands } from "@kira/board/Cycles"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { today } from "./fields.ts"
import { CyclesOf } from "./Kira.ts"
import { cyclesHref } from "./routes.ts"
import { sidebarLink } from "./Sidebar.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"

const styles = stylex.create({
	ended: { marginInlineStart: "auto", fontSize: font.base, color: color.muted },
})

/**
 * Cycles in the sidebar, once the workspace has one: a workspace that plans in none sees no link. It
 * says when one has ended and waits to be closed.
 */
export const CyclesLink = Html.component({
	name: "CyclesLink",
	props: Schema.Struct({ current: Schema.Boolean }),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: { cycles: { query: CyclesOf, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const cycles = Option.getOrElse(AsyncResult.value(h.queries.cycles), () => [])
		return cycles.length === 0
			? h.span.attrs({ hidden: "" })
			: sidebarLink(
					h,
					{ href: cyclesHref(), current: h.props.current, icon: "refresh", label: "Cycles" },
					cycles.some((cycle) => cycleStands(cycle, today()) === "over") &&
						h.span.attrs(sx(styles.ended)).children("Ended"),
				)
	},
})

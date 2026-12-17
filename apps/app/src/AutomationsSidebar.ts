import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { RunsWaitingOnMe } from "./Kira.ts"
import { RUNS_VIEWS, RunsView } from "./RunFilterBar.ts"
import {
	automationRunsHref,
	automationsArchivedHref,
	automationsFromBotsHref,
	automationsHref,
	automationsOnHref,
	builtInRulesHref,
} from "./routes.ts"
import { sidebarHeading, sidebarLink } from "./Sidebar.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"

// Automations' sidebar: its views, as the issues' sidebar has them. Every automation, the ones that
// are turned on, the rules kira comes with, the archived ones, and the runs: every one, those that
// failed and those waiting on the reader's yes. The automations themselves are the list beside it.

const styles = stylex.create({
	count: {
		marginInlineStart: "auto",
		fontSize: font.xs,
		fontVariantNumeric: "tabular-nums",
		color: color.muted,
	},
	root: { display: "flex", flexDirection: "column", gap: 2, minHeight: 0, overflow: "auto" },
})

export const AutomationsSidebar = Html.component({
	name: "AutomationsSidebar",
	props: Schema.Struct({
		/** which of the lists is open, as the address holds it; none, when a page beside them is */
		view: Schema.Union([
			Schema.TaggedStruct("Every", {}),
			Schema.TaggedStruct("On", {}),
			Schema.TaggedStruct("FromBots", {}),
			Schema.TaggedStruct("BuiltIn", {}),
			Schema.TaggedStruct("Archived", {}),
			Schema.TaggedStruct("None", {}),
		]),
		/** the runs list is open, and as which of its views */
		runs: Schema.NullOr(RunsView),
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: { waiting: { query: RunsWaitingOnMe, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const waiting = AsyncResult.isSuccess(h.queries.waiting) ? h.queries.waiting.value.count : 0
		return h.nav.attrs({ "aria-label": "Automations", ...sx(styles.root) }).children(
			sidebarHeading(h, "Automations"),
			sidebarLink(h, {
				href: automationsHref(),
				current: h.props.view._tag === "Every",
				icon: "flow",
				label: "All automations",
			}),
			sidebarLink(h, {
				href: automationsOnHref(),
				current: h.props.view._tag === "On",
				icon: "check",
				label: "On",
			}),
			sidebarLink(h, {
				href: automationsFromBotsHref(),
				current: h.props.view._tag === "FromBots",
				icon: "bot",
				label: "From bots",
			}),
			sidebarLink(h, {
				href: builtInRulesHref(),
				current: h.props.view._tag === "BuiltIn",
				icon: "branch",
				label: "Built in",
			}),
			sidebarLink(h, {
				href: automationsArchivedHref(),
				current: h.props.view._tag === "Archived",
				icon: "archive",
				label: "Archived",
			}),
			sidebarLink(h, {
				href: automationRunsHref(),
				current: h.props.runs === "all",
				icon: "activity",
				label: "Runs",
			}),
			sidebarLink(h, {
				href: automationRunsHref(RUNS_VIEWS.failed),
				current: h.props.runs === "failed",
				icon: "alert",
				label: "Failed",
			}),
			// the count is here, on the view it counts: on Runs it would read as how many runs there are
			sidebarLink(
				h,
				{
					href: automationRunsHref(RUNS_VIEWS.waiting),
					current: h.props.runs === "waiting",
					icon: "person",
					label: "Waiting on you",
					fresh: waiting > 0,
				},
				waiting > 0 && h.span.attrs(sx(styles.count)).children(String(waiting)),
			),
		)
	},
})

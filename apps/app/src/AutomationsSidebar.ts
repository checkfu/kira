import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import {
	automationRunsHref,
	automationsArchivedHref,
	automationsHref,
	automationsOnHref,
	builtInRulesHref,
} from "./routes.ts"
import { sidebarHeading, sidebarLink } from "./Sidebar.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

// Automations' sidebar: its views, as the issues' sidebar has them. Every automation, the ones that
// are turned on, the rules Kira comes with, the archived ones, and every run. The automations themselves are the list beside
// it.

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 2, minHeight: 0, overflow: "auto" },
})

export const AutomationsSidebar = Html.component({
	name: "AutomationsSidebar",
	props: Schema.Struct({
		/** the whole list is open */
		list: Schema.Boolean,
		/** the list of the turned-on ones is open */
		on: Schema.Boolean,
		/** the list of the archived ones is open */
		archived: Schema.Boolean,
		/** the rules Kira comes with are open */
		builtIn: Schema.Boolean,
		/** every automation's runs are open */
		runs: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ Noop: {} }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.nav.attrs({ "aria-label": "Automations", ...sx(styles.root) }).children(
			sidebarHeading(h, "Automations"),
			sidebarLink(h, {
				href: automationsHref(),
				current: h.props.list,
				icon: "flow",
				label: "All automations",
			}),
			sidebarLink(h, {
				href: automationsOnHref(),
				current: h.props.on,
				icon: "check",
				label: "On",
			}),
			sidebarLink(h, {
				href: builtInRulesHref(),
				current: h.props.builtIn,
				icon: "branch",
				label: "Built in",
			}),
			sidebarLink(h, {
				href: automationsArchivedHref(),
				current: h.props.archived,
				icon: "archive",
				label: "Archived",
			}),
			sidebarLink(h, {
				href: automationRunsHref(),
				current: h.props.runs,
				icon: "activity",
				label: "Runs",
			}),
		),
})

import type { Automation } from "@kira/board/Automations"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { AutomationsOf, liveProjectsOf, Projects } from "./Kira.ts"
import { automationHref, automationRunsHref, automationsHref } from "./routes.ts"
import { sidebar, sidebarHeading, sidebarLink } from "./Sidebar.ts"
import { text } from "./text.stylex.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// Automations' sidebar: the list, then each project's automations under its name, so a project's
// are found by it; those in no project come first.

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 2, minHeight: 0, overflow: "auto" },
	title: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	// on or off, as a dot before the name
	dot: { width: 7, height: 7, borderRadius: "50%", flexShrink: 0, marginInline: 4 },
	on: { backgroundColor: color.success },
	off: { backgroundColor: color.line },
	failing: { backgroundColor: color.danger },
	empty: { margin: 0, padding: 8, fontSize: text.base, color: color.muted, lineHeight: 1.5 },
})

/** On, off, or failing: what the dot before its name says. */
export const automationState = (automation: Automation): "on" | "off" | "failing" =>
	!automation.on ? "off" : automation.errorsInRow > 0 ? "failing" : "on"

export const AutomationsSidebar = Html.component({
	name: "AutomationsSidebar",
	props: Schema.Struct({
		/** the automation open, if one is */
		current: Schema.NullOr(Schema.String),
		/** the list is open */
		list: Schema.Boolean,
		/** every automation's runs are open */
		runs: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ Noop: {} }),
	queries: {
		automations: { query: AutomationsOf, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const props = h.props
		const automations = Option.getOrElse(AsyncResult.value(h.queries.automations), () => [])
		const row = (automation: Automation) => {
			const state = automationState(automation)
			return h.a
				.key(automation.id)
				.attrs({
					href: automationHref(automation.id),
					"aria-current": props.current === automation.id ? "page" : undefined,
					...sx(sidebar.link, props.current === automation.id && sidebar.current),
				})
				.children(
					h.span.attrs({
						role: "img",
						"aria-label": state,
						...sx(
							styles.dot,
							state === "on" ? styles.on : state === "failing" ? styles.failing : styles.off,
						),
					}),
					h.span.attrs(sx(styles.title)).children(automation.title),
				)
		}
		const loose = automations.filter((automation) => automation.project === null)
		const sections = liveProjectsOf(h.queries.projects)
			.map((project) => ({
				project,
				inside: automations.filter((automation) => automation.project === project.id),
			}))
			.filter((section) => section.inside.length > 0)
		return h.nav.attrs({ "aria-label": "Automations", ...sx(styles.root) }).children(
			sidebarHeading(h, "Automations"),
			sidebarLink(h, {
				href: automationsHref(),
				current: props.list,
				icon: "flow",
				label: "All automations",
			}),
			sidebarLink(h, {
				href: automationRunsHref(),
				current: props.runs,
				icon: "activity",
				label: "Runs",
			}),
			automations.length === 0 && AsyncResult.isSuccess(h.queries.automations)
				? h.p.attrs(sx(styles.empty)).children("No automations yet.")
				: loose.map(row),
			sections.map(({ project, inside }) =>
				h.section
					.key(project.id)
					.attrs({ "aria-label": project.title, ...sx(sidebar.group) })
					.children(h.h3.attrs(sx(sidebar.groupName)).children(project.title), inside.map(row)),
			),
		)
	},
})

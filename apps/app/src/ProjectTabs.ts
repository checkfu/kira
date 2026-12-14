import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "./ui/uicontext/components/Sx.ts"
import {
	color,
	corner,
	density,
	elevation,
	font,
	space,
	stroke,
	weight,
} from "./ui/uicontext/components/tokens.stylex.ts"
import { projectDocsHref, projectHref, projectIssuesHref, projectUpdatesHref } from "./routes.ts"

// SEEN across the apps: a set of scopes is one segmented track, as the issues list's views are.
// These are links, not a radio group, so they take SegmentedControl's look rather than the control.
const styles = stylex.create({
	tabs: {
		display: "flex",
		alignItems: "center",
		height: 40,
		paddingInline: 12,
		flexShrink: 0,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
	},
	// SegmentedControl's track: equal segments on a raised, hairlined ground
	track: {
		boxSizing: "border-box",
		display: "inline-grid",
		gridAutoFlow: "column",
		gridAutoColumns: "minmax(0, 1fr)",
		alignItems: "stretch",
		height: {
			default: `calc(${density.control} - 4px)`,
			"@media (pointer: coarse)": density.control,
		},
		maxInlineSize: "100%",
		padding: space.xxs,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.control,
		backgroundColor: color.raised,
	},
	// SegmentedControl's small segment
	tab: {
		boxSizing: "border-box",
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		minInlineSize: 0,
		paddingInline: space.md,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: "transparent",
		borderRadius: `calc(${corner.control} - 2px)`,
		color: {
			default: color.muted,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
		fontSize: font.xs,
		fontWeight: weight.medium,
		lineHeight: 1,
		whiteSpace: "nowrap",
		textDecoration: "none",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	// SegmentedControl's indicator, drawn on the current page's segment
	current: {
		color: color.fg,
		borderColor: color.lineStrong,
		backgroundColor: color.panel,
		boxShadow: elevation.control,
	},
	count: { marginInlineStart: space.sm, color: color.muted, fontVariantNumeric: "tabular-nums" },
})

/** The project's pages: what it is, its issues, its updates and its docs. */
export const ProjectTabs = <M>(
	h: Html.H<M>,
	projectId: string,
	current: "overview" | "issues" | "updates" | "docs",
	issues: number,
) =>
	h.nav.attrs({ "aria-label": "Project", ...sx(styles.tabs) }).children(
		h.div.attrs(sx(styles.track)).children(
			h.a
				.attrs({
					href: projectHref(projectId),
					"aria-current": current === "overview" ? "page" : undefined,
					...sx(styles.tab, current === "overview" && styles.current),
				})
				.children("Overview"),
			h.a
				.attrs({
					href: projectIssuesHref(projectId),
					"aria-current": current === "issues" ? "page" : undefined,
					...sx(styles.tab, current === "issues" && styles.current),
				})
				.children("Issues", h.span.attrs(sx(styles.count)).children(String(issues))),
			h.a
				.attrs({
					href: projectUpdatesHref(projectId),
					"aria-current": current === "updates" ? "page" : undefined,
					...sx(styles.tab, current === "updates" && styles.current),
				})
				.children("Updates"),
			h.a
				.attrs({
					href: projectDocsHref(projectId),
					"aria-current": current === "docs" ? "page" : undefined,
					...sx(styles.tab, current === "docs" && styles.current),
				})
				.children("Docs"),
		),
	)

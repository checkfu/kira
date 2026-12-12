import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { text } from "./text.stylex.ts"
import { projectDocsHref, projectHref, projectIssuesHref, projectUpdatesHref } from "./routes.ts"

const styles = stylex.create({
	tabs: {
		display: "flex",
		alignItems: "center",
		gap: 4,
		height: 40,
		paddingInline: 12,
		flexShrink: 0,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
	},
	tab: {
		display: "flex",
		alignItems: "center",
		height: 28,
		paddingInline: 10,
		borderRadius: 6,
		color: { default: color.muted, ":hover": color.fg },
		backgroundColor: { default: "transparent", ":hover": color.hover },
		fontSize: text.base,
		fontWeight: 500,
		textDecoration: "none",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	current: { color: color.fg, backgroundColor: color.hover },
	count: { marginInlineStart: 6, color: color.muted, fontWeight: 400 },
})

/** The project's pages: what it is, its issues, its updates and its docs. */
export const ProjectTabs = <M>(
	h: Html.H<M>,
	projectId: string,
	current: "overview" | "issues" | "updates" | "docs",
	issues: number,
) =>
	h.nav.attrs({ "aria-label": "Project", ...sx(styles.tabs) }).children(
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
	)

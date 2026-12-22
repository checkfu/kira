import type { AsyncResult } from "effect/reactivity"
import { readFailed, refusedAs } from "./Kira.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { SkeletonList } from "./ui/uicontext/components/Skeleton.ts"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { pillStyle } from "./ui/uicontext/components/PillRow.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, density } from "./ui/uicontext/components/tokens.stylex.ts"
import { projectDocsHref, projectHref, projectIssuesHref } from "./routes.ts"
import type { ProjectTab } from "./routes.ts"

// SEEN across the apps: a set of scopes is a row of separate round pills, as the issues list's views
// are. These are links, not a radio group, so they take the pills' look rather than the control.
const styles = stylex.create({
	tabs: {
		display: "flex",
		alignItems: "center",
		minHeight: density.header,
		paddingInline: 12,
		flexShrink: 0,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
	},
	link: { textDecoration: "none" },
})

/**
 * The project's pages: what it is, its issues and its docs. A page may put its own
 * round buttons at the end of the same row (the issues' Filter and Display), so it has one row; the
 * buttons bring their own auto margin.
 */
export const ProjectTabs = <M, R = never>(
	h: Html.H<M>,
	projectId: string,
	current: ProjectTab,
	issues: number,
	end: View.Content<M, R> | null = null,
) =>
	h.nav.attrs({ "aria-label": "Project", ...sx(styles.tabs) }).children(
		// on a phone the pills give way first: they scroll sideways in their own box, and the buttons stay
		h.div.attrs(sx(pillStyle.row, pillStyle.scroll)).children(
			h.a
				.attrs({
					href: projectHref(projectId),
					"aria-current": current === "overview" ? "page" : undefined,
					...sx(pillStyle.pill, styles.link, current === "overview" && pillStyle.on),
				})
				.children("Overview"),
			h.a
				.attrs({
					href: projectIssuesHref(projectId),
					"aria-current": current === "issues" ? "page" : undefined,
					...sx(pillStyle.pill, styles.link, current === "issues" && pillStyle.on),
				})
				.children("Issues", h.span.attrs(sx(pillStyle.count)).children(String(issues))),
			h.a
				.attrs({
					href: projectDocsHref(projectId),
					"aria-current": current === "docs" ? "page" : undefined,
					...sx(pillStyle.pill, styles.link, current === "docs" && pillStyle.on),
				})
				.children("Docs"),
		),
		end,
	)

export const projectUnavailable = <M>(
	h: Html.H<M>,
	detail: AsyncResult.AsyncResult<unknown, unknown>,
) => {
	if (refusedAs(detail, "NotFound")) {
		return NoSuchPage(h, { key: "no-such-project", props: { what: "project" } })
	}
	return readFailed(detail)
		? NotLoaded(h, { key: "not-loaded", props: { what: "this project", page: true } })
		: SkeletonList(h, { label: "Loading this project", count: 4 })
}

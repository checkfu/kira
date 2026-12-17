import type { Html } from "effect/ui/html"
import { Menu } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import type { LinkShown, NewLink } from "@kira/board/Links"
import type { IssueRef } from "@kira/board/Issues"
import { Button } from "./ui/uicontext/components/Button.ts"
import {
	ChoicePicker,
	choicePickerStyle,
	digitPick,
} from "./ui/uicontext/components/ChoicePicker.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { QuietAction, quiet } from "./QuietRow.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import type { Project } from "./Project.ts"
import { projectHref, issueHref } from "./routes.ts"
import { issueKey } from "./Issue.ts"
import type { PickerMessages, PickerState } from "./IssuePickers.ts"

/** What a link is, read from this issue: the three ways to add one. */
type LinkWay = "blocks" | "blocked_by" | "relates"

const WAYS: ReadonlyArray<{ readonly way: LinkWay; readonly label: string }> = [
	{ way: "blocked_by", label: "Blocked by" },
	{ way: "blocks", label: "Blocks" },
	{ way: "relates", label: "Related" },
]

const wayOf = (link: LinkShown): LinkWay =>
	link.kind === "refs" ? "relates" : link.direction === "out" ? "blocks" : "blocked_by"

/**
 * Whether a pick is the press that opened a way's search arriving again: a mouse picks a menu item on
 * release, and the click that follows picks it again, by then among the issues. Said of the picker's
 * key and the value picked.
 */
export const repeatsWay = (key: string | undefined, value: string): boolean =>
	(key === "blocks" || key === "blocked_by" || key === "relates") &&
	(value === "blocks" || value === "blocked_by" || value === "relates")

/**
 * The link a choice makes from this issue. A choice is "issue:<id>" or
 * "project:<id>"; only Related takes a project.
 */
export const linkFrom = (issue: string, way: LinkWay, choice: string): NewLink | undefined => {
	const [type, ...rest] = choice.split(":")
	const id = rest.join(":")
	if (
		(type !== "issue" && type !== "project") ||
		id === "" ||
		(type === "project" && way !== "relates")
	) {
		return undefined
	}
	const here = { type: "issue" as const, id: issue }
	const other = { type: type === "project" ? ("project" as const) : ("issue" as const), id }
	const [source, target] = way === "blocked_by" ? [other, here] : [here, other]
	return {
		sourceType: source.type,
		source: source.id,
		kind: way === "relates" ? "refs" : "blocks",
		targetType: target.type,
		target: target.id,
	}
}

/** The link as stored, from the link this issue shows. */
export const linkOf = (issue: string, link: LinkShown): NewLink =>
	link.direction === "out"
		? {
				sourceType: "issue",
				source: issue,
				kind: link.kind,
				targetType: link.other.type,
				target: link.other.id,
			}
		: {
				sourceType: link.other.type,
				source: link.other.id,
				kind: link.kind,
				targetType: "issue",
				target: issue,
			}

const styles = stylex.create({
	section: { display: "flex", flexDirection: "column", gap: 6, fontSize: font.base },
	head: { margin: 0, fontSize: font.base, fontWeight: 500 },
	group: { display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" },
	way: { color: color.muted, minWidth: 80 },
	row: { display: "inline-flex", alignItems: "center", gap: 2 },
	link: { color: color.fg, textDecoration: { default: "none", ":hover": "underline" } },
	gone: { color: color.muted, textDecoration: "line-through" },
	add: { display: "flex", gap: 4 },
	positioner: { zIndex: 50 },
})

/**
 * An issue's links: what blocks it, what it blocks, and what it relates to,
 * each taken off with ×, and the three ways to add one through a search.
 */
export const LinksPanel = <M>(
	h: Html.H<M>,
	options: {
		readonly prefix: string
		readonly issue: { readonly id: string; readonly archived: boolean }
		readonly links: ReadonlyArray<LinkShown>
		/** Issues the search found, and the projects Related may point at. */
		readonly candidates: ReadonlyArray<IssueRef>
		readonly projects: ReadonlyArray<Project>
		readonly state: PickerState
		readonly messages: PickerMessages<M>
		readonly unlink: (link: LinkShown) => M
		/** in a row of small controls until it holds a link: one control, and a menu of the ways */
		readonly quiet?: boolean
	},
) => {
	const { prefix, issue, state, messages } = options
	const on = options.links.filter((link) => link.on)
	const adding = WAYS.find((each) => each.way === state?.key)
	// the menu of ways, before one is chosen
	const choosing = state?.key === "link"
	const small = options.quiet === true && on.length === 0
	const query = (state?.query ?? "").trim().toLowerCase()
	const linked = new Set(on.map((link) => `${link.other.type}:${link.other.id}`))
	const items = choosing
		? WAYS.flatMap((each) =>
				each.label.toLowerCase().includes(query)
					? [{ value: each.way, label: `${each.label}…` }]
					: [],
			)
		: adding === undefined
			? []
			: [
					...options.candidates.map((other) => ({
						value: `issue:${other.id}`,
						label: `${issueKey(prefix, other)} ${other.title}`,
					})),
					...(adding.way === "relates"
						? options.projects
								.filter(
									(project) => !project.archived && project.title.toLowerCase().includes(query),
								)
								.map((project) => ({ value: `project:${project.id}`, label: project.title }))
						: []),
				].filter((item) => !linked.has(item.value))
	const triggerId = h.id("link-picker")
	const otherView = (link: LinkShown) =>
		h.a
			.attrs({
				href:
					link.other.number === null
						? projectHref(link.other.id)
						: issueHref(prefix, { number: link.other.number, title: link.other.title }),
				...sx(styles.link, link.other.archived && styles.gone),
			})
			.children(
				link.other.number === null
					? link.other.title
					: `${issueKey(prefix, { number: link.other.number })} ${link.other.title}`,
			)
	return Menu(h, {
		// the menu of ways and each way's search are menus of their own: a mouse picks a way on release
		// and the menu dismisses itself, which would leave the search that takes its place shut
		key: `links-menu-${state?.key ?? "none"}`,
		props: {
			open: adding !== undefined || choosing,
			triggerId: adding === undefined && !choosing ? null : triggerId,
			items,
			query: state?.query ?? "",
			autoHighlight: "always",
			side: "bottom",
			align: "start",
			sideOffset: 4,
		},
		onEmit: only({
			// a pick closes the menu itself, when it ends the picking: the way picked from the menu of ways
			// goes on to a search of issues, which a close from the press would shut before it showed
			RequestedClose: ({ reason }) => (reason === "item-press" ? undefined : messages.closed),
			// in the menu of ways a digit picks the way it is drawn beside; among issues it is searched for
			RequestedQuery: ({ query: typed }) => {
				const way = choosing ? digitPick(items, ":none", state?.query ?? "", typed) : undefined
				return way === undefined ? messages.typed(typed) : messages.picked(way)
			},
			Picked: ({ value }) => messages.picked(value),
		}),
		view: (menu) =>
			h.section
				.attrs({
					"aria-label": "Links",
					...sx(styles.section, options.quiet === true && (small ? quiet.small : quiet.full)),
				})
				.children(
					!small && h.h2.attrs(sx(styles.head)).children("Links"),
					...WAYS.flatMap(({ way, label }) => {
						const these = on.filter((link) => wayOf(link) === way)
						return these.length === 0
							? []
							: [
									h.div.attrs(sx(styles.group)).children(
										h.span.attrs(sx(styles.way)).children(label),
										...these.map((link) =>
											h.span
												.key(link.id)
												.attrs(sx(styles.row))
												.children(
													otherView(link),
													!issue.archived &&
														Button(h, { size: "sm", emphasis: "ghost" })
															.attrs({
																"aria-label": `Take off: ${label.toLowerCase()} ${link.other.title}`,
															})
															.on("click", options.unlink(link))
															.children("×"),
												),
										),
									),
								]
					}),
					!issue.archived &&
						small &&
						(() => {
							const button = QuietAction(h, {
								label: "Add a link to another issue",
								icon: "flow",
							}).attrs({ "aria-haspopup": "menu", id: triggerId })
							return adding !== undefined || choosing
								? menu.trigger({ element: button })
								: button.on("click", messages.opened("link"))
						})(),
					!issue.archived &&
						!small &&
						h.div.attrs(sx(styles.add)).children(
							...WAYS.map(({ way, label }) => {
								const button = Button(h, { size: "sm", emphasis: "ghost" }).attrs({
									"aria-haspopup": "menu",
									id: state?.key === way ? triggerId : undefined,
								})
								return (
									state?.key === way
										? menu.trigger({ element: button })
										: button.on("click", messages.opened(way))
								).children(`${label}…`)
							}),
						),
					menu
						.positioner(h.div)
						.attrs(sx(styles.positioner))
						.children(
							menu
								.popup(h.div)
								.attrs(sx(choicePickerStyle.popup))
								.children(
									...ChoicePicker(h, menu, {
										label: adding?.label ?? "Link to another issue",
										placeholder: choosing
											? "Blocked by, blocks or related…"
											: adding?.way === "relates"
												? "Find an issue or project…"
												: "Find an issue…",
										items,
										none: ":none",
										empty: "No matches",
									}),
								),
						),
				),
	})
}

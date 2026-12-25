import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { botActivityHref, botSettingsHref, hostedBotHref } from "../routes.ts"
import { pillStyle } from "../ui/uicontext/components/PillRow.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, density } from "../ui/uicontext/components/tokens.stylex.ts"

// The row a project's pages have (ProjectTabs.ts), for a bot's three: links, drawn as the pills are.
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
 * A bot's pages: what it is told and its chats, everything it did, and how it is set up. What it did
 * is its person's alone to read (`own`).
 */
export const BotTabs = <M>(
	h: Html.H<M>,
	bot: string,
	current: "overview" | "activity" | "settings",
	own: boolean,
) => {
	const tab = (label: string, href: string, here: boolean) =>
		h.a
			.attrs({
				href,
				"aria-current": here ? "page" : undefined,
				...sx(pillStyle.pill, styles.link, here && pillStyle.on),
			})
			.children(label)
	return h.nav
		.attrs({ "aria-label": "Bot", ...sx(styles.tabs) })
		.children(
			h.div
				.attrs(sx(pillStyle.row, pillStyle.scroll))
				.children(
					tab("Overview", hostedBotHref(bot), current === "overview"),
					own && tab("Activity", botActivityHref(bot), current === "activity"),
					tab("Settings", botSettingsHref(bot), current === "settings"),
				),
		)
}

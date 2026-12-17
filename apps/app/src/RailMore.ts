import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { GetMe } from "./Kira.ts"
import { AppRoute } from "./routes.ts"
import { ON_THE_BAR, SECTIONS } from "./Sections.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import type { FrameIconName } from "./ui/uicontext/components/AppFrame.ts"
import { Avatar } from "./ui/uicontext/components/Glyph.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { Sheet } from "./ui/uicontext/components/Sheet.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { touchArea } from "./ui/uicontext/components/touch.stylex.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// A phone's bottom bar holds a few sections; More opens a sheet from the bottom listing the rest,
// Settings and the account, so none is hidden off the edge of the screen with no sign it is there.

/** Below AppShell's NARROW (640px), where the rail is a bar along the bottom. */
const NARROW_SHELL = "@container shell (max-width: 639px)"

const styles = stylex.create({
	// only on the bottom bar: a wide shell's rail has room for every section
	more: {
		display: { default: "none", [NARROW_SHELL]: "grid" },
		placeItems: "center",
		flexShrink: 0,
		width: 32,
		height: 32,
		padding: 0,
		borderRadius: 8,
		borderWidth: 0,
		color: { default: color.muted, ":hover": color.fg },
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		cursor: "pointer",
		// drawn 32px like the bar's other buttons; a finger gets 44px around its middle
		position: "relative",
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
	},
	current: { backgroundColor: color.hover, color: color.fg },
	list: { display: "grid", gap: space.xxs, margin: 0, padding: 0, listStyle: "none" },
	link: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		minBlockSize: 44,
		paddingInline: space.sm,
		borderRadius: 8,
		color: color.fg,
		fontSize: font.base,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	linkCurrent: { backgroundColor: color.hover },
	icon: { display: "grid", placeItems: "center", inlineSize: 20, color: color.muted },
})

const RailMoreMessage = UiSchema.TaggedEnum({ ChangedOpen: { open: Schema.Boolean } })

export const RailMore = Html.component({
	name: "RailMore",
	reads: { locale: localeSource },
	/** the section the page is in, as the rail marks it */
	props: Schema.Struct({ current: Schema.String }),
	model: Schema.Struct({ open: Schema.Boolean }),
	message: RailMoreMessage,
	queries: { me: { query: GetMe, args: () => ({}) } },
}).make({
	init: () => ({ open: false }),
	update: ($, message) =>
		RailMoreMessage.match(message, { ChangedOpen: ({ open }) => $.evolve({ open }) }),
	view: (h, model) => {
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const rest = SECTIONS.filter((section) => !ON_THE_BAR.has(section.id))
		// the page is in one of these: More stands for it on the bar
		const inHere = rest.some((section) => section.id === h.props.current)
		// going somewhere closes the sheet; the link itself takes the reader there
		const close = RailMoreMessage.ChangedOpen({ open: false })
		const row = (
			key: string,
			href: string,
			label: string,
			/** the frame's icon, or the account's avatar */
			icon: FrameIconName | "account",
			current: boolean,
		) =>
			h.li.key(key).children(
				h.a
					.attrs({
						href,
						"aria-current": current ? "page" : undefined,
						...sx(styles.link, current && styles.linkCurrent),
					})
					.on("click", close)
					.children(
						h.span
							.attrs(sx(styles.icon))
							.children(
								icon !== "account"
									? FrameIcon(h, icon, 16)
									: me !== undefined && Avatar(h, { id: me.email, name: me.name ?? me.email }, 20),
							),
						label,
					),
			)
		return Sheet(h, {
			key: "more",
			open: model.open,
			side: "bottom",
			title: "More places",
			onOpenChange: (open) => RailMoreMessage.ChangedOpen({ open }),
			trigger: (sheet) =>
				sheet
					.trigger(
						h.button.attrs({
							type: "button",
							"aria-label": "More places",
							title: "More places",
							"aria-current": inHere ? "page" : undefined,
							...sx(styles.more, inHere && styles.current),
						}),
					)
					.children(FrameIcon(h, "more", 16)),
			children: [
				h.nav.attrs({ "aria-label": "More places" }).children(
					h.ul.attrs(sx(styles.list)).children(
						rest.map((section) =>
							row(
								section.id,
								section.href,
								section.label,
								// Home stays on the bar; were it ever listed here, the issues icon stands for it
								section.icon === "home" ? "issues" : section.icon,
								section.id === h.props.current,
							),
						),
						row("settings", AppRoute.Settings.href(), "Settings", "settings", false),
						me !== undefined &&
							row(
								"account",
								AppRoute.SettingsSection.href({ params: { section: "profile" } }),
								me.name ?? me.email,
								"account",
								false,
							),
					),
				),
			],
		})
	},
})

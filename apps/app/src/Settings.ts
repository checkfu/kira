import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import { Command, Component, Mount, Router, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema, Stream } from "effect"
import { GetMe } from "./Kira.ts"
import { arrivingInside, lazyPage } from "./LazyPage.ts"
import { AppRoute } from "./routes.ts"
import { Appearance } from "./settings/Appearance.ts"
import { Import } from "./settings/Import.ts"
import { menuLabels } from "./settings/locale/en/menu.ts"
import { ownPresses } from "./ui/uicontext/components/OwnKeys.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import type { FrameIconName } from "./ui/uicontext/components/AppFrame.ts"
import { Dialog } from "./ui/uicontext/components/Dialog.ts"
import { Avatar } from "./ui/uicontext/components/Glyph.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { part } from "./settings/parts.ts"
import { localeSource } from "./ui/uicontext/components/locale/key.ts"
import { labels as wordsOf } from "./ui/uicontext/components/locale/labels.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, density, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

const { t: say } = wordsOf(menuLabels)

// Each section but the first is fetched when it is opened
const Backup = lazyPage("Backup", () =>
	import("./settings/Backup.ts").then((module) => module.Backup),
)
const GitHub = lazyPage("GitHub", () => import("./settings/GitHub.ts").then((m) => m.GitHub))
const Mcp = lazyPage("Mcp", () => import("./settings/Mcp.ts").then((module) => module.Mcp))
const Models = lazyPage("Models", () => import("./settings/Models.ts").then((m) => m.Models))
const PictureKey = lazyPage("PictureKey", () =>
	import("./settings/PictureKey.ts").then((module) => module.PictureKey),
)
const Labels = lazyPage("Labels", () =>
	import("./settings/Labels.ts").then((module) => module.Labels),
)
const Members = lazyPage("Members", () =>
	import("./settings/Members.ts").then((module) => module.Members),
)
const Notifications = lazyPage("Notifications", () =>
	import("./settings/Notifications.ts").then((module) => module.Notifications),
)
const Profile = lazyPage("Profile", () =>
	import("./settings/Profile.ts").then((module) => module.Profile),
)
const Workspace = lazyPage("Workspace", () =>
	import("./settings/Workspace.ts").then((module) => module.Workspace),
)

// Settings: one dialog, a list of sections at its side, and the open section beside it. Each
// section is its own file under settings/, with its own state and its own reads; this file
// is the dialog, the list, and which section is open.

const Section = Schema.Literals([
	"appearance",
	"profile",
	"notifications",
	"workspace",
	"members",
	"labels",
	"github",
	"import",
	"backup",
	"mcp",
	"models",
])
type Section = typeof Section.Type
const decodeSection = Schema.decodeUnknownOption(Section)

const groups: ReadonlyArray<{
	readonly label: keyof typeof menuLabels
	readonly items: ReadonlyArray<{
		readonly id: Section
		readonly label: keyof typeof menuLabels
		readonly icon: FrameIconName
	}>
}> = [
	{
		label: "settings.menu.groupAccount",
		items: [
			{ id: "appearance", label: "settings.menu.appearance", icon: "sun" },
			{ id: "profile", label: "settings.menu.profile", icon: "person" },
			{ id: "notifications", label: "settings.menu.notifications", icon: "bell" },
		],
	},
	{
		label: "settings.menu.groupWorkspace",
		items: [
			{ id: "workspace", label: "settings.menu.workspace", icon: "building" },
			{ id: "members", label: "settings.menu.members", icon: "people" },
			{ id: "labels", label: "settings.menu.labels", icon: "tag" },
			{ id: "github", label: "settings.menu.github", icon: "branch" },
			{ id: "import", label: "settings.menu.import", icon: "upload" },
			{ id: "backup", label: "settings.menu.backup", icon: "archive" },
		],
	},
	{
		label: "settings.menu.groupBots",
		items: [
			{ id: "mcp", label: "settings.menu.mcp", icon: "plug" },
			{ id: "models", label: "settings.menu.models", icon: "key" },
		],
	},
]

/**
 * The tab's title while Settings is open by its address (/settings/members): the section's name,
 * then Settings. The page behind the dialog says it, since two places naming one tab name none.
 * English, as every page's title is.
 */
export const settingsTitle = (at: string | null): string => {
	const section = Option.getOrElse(decodeSection(at), () => "appearance" as const)
	const label = groups.flatMap((group) => group.items).find((item) => item.id === section)?.label
	const settings = menuLabels["settings.menu.title"]
	return label === undefined ? settings : `${menuLabels[label]} · ${settings}`
}

/**
 * How Settings was opened, which says where closing it goes. `Rail`: from the rail or the account,
 * over the page the person is on: it closes and they are there. `Linked`: by its address, from a
 * link in the app: closing goes back to the page that linked to it. `Landed`: its address was the
 * page the person came in on: there is no page of the app behind it, and closing goes home.
 */
const Came = Schema.Literals(["Rail", "Linked", "Landed"])

/**
 * The key that opens Settings from any page, ⌘, (Ctrl+, off a Mac), as the apps people know
 * have it: bound below, and listed in the keys sheet with what works anywhere. A text field has
 * no use for it, so it works there too.
 */
export const SETTINGS_KEYS = {
	id: "app.settings",
	keys: ["mod+,"],
	does: "Open Settings",
} as const

const SettingsMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	/** ⌘, from any page: Settings, open where it was last */
	PressedKey: {},
	Picked: { section: Section },
	/** the account at the rail's foot: Settings, open at Profile */
	ClickedAccount: {},
	/** its address came while it was already there: a link to /settings, as a phone's More has */
	Addressed: { at: Schema.String },
	/** the page behind moved to one that is not Settings, as a link in a section does */
	Left: {},
})
type SettingsMessage = typeof SettingsMessage.Type

/** A phone's width: the dialog sits in the top layer, so this asks the viewport. */
const NARROW = "@media (max-width: 639px)"

const styles = stylex.create({
	// its parts sit in the rail as its own items do
	foot: { display: "contents" },
	railButton: {
		// on a phone's bottom bar these are in More's sheet, which links to Settings by its address
		display: { default: "grid", "@container shell (max-width: 639px)": "none" },
		placeItems: "center",
		width: 32,
		height: 32,
		padding: 0,
		borderRadius: 8,
		borderWidth: 0,
		color: { default: color.muted, ":hover": color.fg },
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		cursor: "pointer",
	},
	dialog: {
		width: "min(100%, 900px)",
		height: "min(85vh, 620px)",
		maxBlockSize: "min(85vh, 620px)",
		overflow: "hidden",
	},
	// a phone: the sections become one row that scrolls above the page, so the page keeps the width
	layout: {
		display: "grid",
		gridTemplateColumns: { default: "210px minmax(0, 1fr)", [NARROW]: "minmax(0, 1fr)" },
		gridTemplateRows: { default: null, [NARROW]: "auto minmax(0, 1fr)" },
		height: "100%",
	},
	nav: {
		display: "flex",
		flexDirection: { default: "column", [NARROW]: "row" },
		gap: { default: 1, [NARROW]: 4 },
		padding: { default: 12, [NARROW]: 8 },
		paddingBlockStart: { default: 16, [NARROW]: 8 },
		borderInlineEndWidth: { default: 1, [NARROW]: 0 },
		borderInlineEndStyle: "solid",
		borderColor: color.line,
		overflow: "auto",
		// on a phone the row stops short of the close button (12 from the edge, 44 wide), so no
		// section slides under it; the line under the row is the content's, across the full width
		marginInlineEnd: { default: 0, [NARROW]: 56 },
		// and it fades out at its end, so a section cut off there reads as more to swipe to. The room
		// after the last one is as wide as the fade: swiped all the way, nothing is faded
		paddingInlineEnd: { default: null, [NARROW]: 32 },
		maskImage: {
			default: null,
			[NARROW]: "linear-gradient(to right, black calc(100% - 32px), transparent)",
		},
	},
	group: {
		display: { default: null, [NARROW]: "none" },
		margin: 0,
		paddingInline: 8,
		paddingBlock: "14px 6px",
		fontSize: font.base,
		fontWeight: 500,
		color: color.muted,
	},
	firstGroup: { paddingBlockStart: 0 },
	item: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		height: density.navRow,
		paddingInline: 8,
		borderRadius: 6,
		borderWidth: 0,
		textAlign: "start",
		fontFamily: "inherit",
		fontSize: font.base,
		fontWeight: 500,
		color: color.fg,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		cursor: "pointer",
		flexShrink: 0,
		whiteSpace: "nowrap",
	},
	itemCurrent: { backgroundColor: color.hover },
	itemIcon: { display: "grid", color: color.muted },
	// the way out, at the dialog's top end, over the section's own padding
	close: { position: "absolute", insetBlockStart: 12, insetInlineEnd: 12 },
	frame: { position: "relative", height: "100%" },
	content: {
		overflow: "auto",
		borderBlockStartWidth: { default: 0, [NARROW]: 1 },
		borderBlockStartStyle: "solid",
		borderBlockStartColor: color.line,
		paddingBlock: { default: "56px 48px", [NARROW]: "20px 32px" },
		paddingInline: { default: 64, [NARROW]: 16 },
	},
	column: { maxWidth: 560, marginInline: "auto", display: "flex", flexDirection: "column" },
})

/** The open section. A link in one changes the page behind, and Settings closes (`Left`). */
const sectionOf = (h: Html.H<SettingsMessage>, section: Section) => {
	const fallback = arrivingInside(h)
	switch (section) {
		case "appearance":
			return Appearance(h, { key: "appearance" })
		case "profile":
			return Profile(h, { key: "profile", fallback })
		case "notifications":
			return Notifications(h, { key: "notifications", fallback })
		case "workspace":
			return Workspace(h, { key: "workspace", fallback })
		case "members":
			return Members(h, { key: "members", fallback })
		case "labels":
			return Labels(h, { key: "labels", fallback })
		case "github":
			return GitHub(h, { key: "github", fallback })
		case "import":
			return Import(h)
		case "backup":
			return Backup(h, { key: "backup", fallback })
		case "mcp":
			return Mcp(h, { key: "mcp", fallback })
		case "models":
			return h.div
				.attrs(sx(part.section))
				.children(
					Models(h, { key: "models", fallback }),
					PictureKey(h, { key: "picture-key", fallback: () => h.span.attrs({ hidden: "" }) }),
				)
	}
}

export const Settings = Html.component({
	name: "Settings",
	// the pieces' words: kira's, from the shell
	reads: { locale: localeSource },
	/** the section its address names (/settings/members), when it was opened by an address */
	props: Schema.Struct({
		at: Schema.NullOr(Schema.String),
		/** the path of the page behind: when it moves away from Settings, Settings closes */
		page: Schema.optional(Schema.String),
	}),
	model: Schema.Struct({
		open: Schema.Boolean,
		section: Section,
		// a page kept from before this was added has none: it closes as one opened from the rail
		came: Came.pipe(Schema.withDecodingDefaultKey(Effect.succeed("Rail" as const))),
	}),
	message: SettingsMessage,
	queries: { me: { query: GetMe, args: () => ({}) }, preferences: ownKeysQuery },
}).make({
	// opened by its address: open at once, at the section named, or the first for an unknown one
	init: ($) => ({
		open: $.props.at !== null,
		section: Option.getOrElse(decodeSection($.props.at), () => "appearance" as const),
		came: $.props.at === null ? ("Rail" as const) : ("Landed" as const),
	}),
	// opened by an address that came after it was drawn, as a link does: open there as well
	onPropsChange: (props, previous) => {
		if (props.at !== null) {
			return props.at === previous.at ? undefined : SettingsMessage.Addressed({ at: props.at })
		}
		return props.page === previous.page ? undefined : SettingsMessage.Left()
	},
	subscriptions: ($) => [
		HtmlSubscription.keySequences(
			ownPresses(ownKeysOf($), [
				{
					id: SETTINGS_KEYS.id,
					key: ",",
					mod: true,
					whileTyping: true,
					message: SettingsMessage.PressedKey(),
				},
			]),
		),
	],
	update: ($, message) =>
		SettingsMessage.match(message, {
			PressedKey: () => ($.model.open ? $.model : $.evolve({ open: true, came: "Rail" })),
			// closed (the close button, Escape, a press beside it) while its address is in the bar: the
			// address goes back where the person came from, or home
			ChangedOpen: ({ open }) => {
				if (open) {
					return $.evolve({ open, came: "Rail" })
				}
				const next = $.evolve({ open })
				if ($.props.at === null) {
					return next
				}
				switch ($.model.came) {
					case "Linked": {
						return next.run(Router.Back.make({}).pipe(Command.asNoop))
					}
					case "Rail":
					case "Landed": {
						return next.run(Router.push(AppRoute, AppRoute.Issues()).pipe(Command.asNoop))
					}
				}
			},
			Picked: ({ section }) => {
				const next = $.evolve({ section })
				// opened by its address: the address follows the section, so a copied link is right
				return $.props.at === null
					? next
					: next.run(
							Router.replace(AppRoute, AppRoute.SettingsSection({ params: { section } })).pipe(
								Command.asNoop,
							),
						)
			},
			Left: () => ($.model.open ? $.evolve({ open: false }) : $.model),
			ClickedAccount: () => $.evolve({ open: true, section: "profile", came: "Rail" }),
			Addressed: ({ at }) =>
				$.evolve({
					open: true,
					section: Option.getOrElse(decodeSection(at), () => "appearance" as const),
					came: "Linked",
				}),
		}),
	view: (h, model) => {
		const me = Option.getOrUndefined(stillOpen(h.queries.me))
		const settings = Dialog(h, {
			key: "settings",
			open: model.open,
			onOpenChange: (open) => SettingsMessage.ChangedOpen({ open }),
			title: say(h, "settings.menu.title"),
			hideTitle: true,
			size: "lg",
			style: styles.dialog,
			trigger: (dialog) =>
				dialog
					.trigger(
						h.button.attrs({
							type: "button",
							"aria-label": say(h, "settings.menu.title"),
							title: say(h, "settings.menu.title"),
							...sx(styles.railButton),
						}),
					)
					.children(FrameIcon(h, "settings", 16)),
			children: [
				h.div.attrs(sx(styles.frame)).children(
					h.div.attrs(sx(styles.layout)).children(
						h.nav
							.attrs({ "aria-label": say(h, "settings.menu.title"), ...sx(styles.nav) })
							.onMount(InView({ section: model.section }))
							.children(
								groups.flatMap((group, index) => [
									h.h3
										.attrs(sx(styles.group, index === 0 && styles.firstGroup))
										.children(say(h, group.label)),
									...group.items.map((item) =>
										h.button
											.attrs({
												type: "button",
												id: `settings-section-${item.id}`,
												"aria-current": item.id === model.section ? "page" : undefined,
												// the dialog's first focus is the section it opened on, not the list's first
												autofocus: item.id === model.section ? "" : undefined,
												...sx(styles.item, item.id === model.section && styles.itemCurrent),
											})
											.on("click", SettingsMessage.Picked({ section: item.id }))
											.children(
												h.span.attrs(sx(styles.itemIcon)).children(FrameIcon(h, item.icon, 15)),
												say(h, item.label),
											),
									),
								]),
							),
						h.section
							.key(model.section)
							.attrs({
								tabindex: "0",
								"aria-labelledby": `settings-section-${model.section}`,
								...sx(styles.content),
							})
							.children(
								h.div
									.attrs(sx(styles.column))
									// drawn only while open: a section reads, and starts over, each time it is opened
									.children(model.open ? sectionOf(h, model.section) : null),
							),
					),
					Button(h, { size: "sm", emphasis: "ghost", iconOnly: true, style: styles.close })
						.attrs({
							"aria-label": say(h, "settings.menu.close"),
							title: say(h, "settings.menu.closeKey"),
						})
						.on("click", SettingsMessage.ChangedOpen({ open: false }))
						.children(FrameIcon(h, "close", 15)),
				),
			],
		})
		// Settings, then the account: both open this one dialog
		return h.div.attrs(sx(styles.foot)).children(
			settings,
			me !== undefined &&
				h.button
					.attrs({
						type: "button",
						"aria-label": say(h, "settings.menu.account", { name: me.name ?? me.email }),
						title: me.name ?? me.email,
						...sx(styles.railButton),
					})
					.on("click", SettingsMessage.ClickedAccount())
					.children(Avatar(h, { id: me.email, name: me.name ?? me.email }, 20)),
		)
	},
})

/**
 * The section someone is on is in sight. On a phone the sections are one row that scrolls
 * sideways, and the one opened may be off its edge.
 */
export const InView = Mount.make(
	"Settings.InView",
	{ args: { section: Schema.String } },
	(node: HTMLElement, _args, changes) => {
		const show = () => {
			// a page drawn where nothing scrolls (a test's) has no such method
			node
				.querySelector("[aria-current=page]")
				?.scrollIntoView?.({ block: "nearest", inline: "center" })
		}
		show()
		// after the section named is drawn as the current one
		return Stream.runForEach(changes, () => Effect.sync(() => queueMicrotask(show))).pipe(
			Effect.as(Component.noop),
		)
	},
)

import { Schema } from "effect"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { frameHost } from "./frameAlone.stylex.ts"
import { AppShell, ShowSidebarButton, SidebarButton } from "./AppShell.ts"
import { sx } from "./Sx.ts"
import { shellTones } from "./appShell.stylex.ts"
import {
	color,
	corner,
	density,
	elevation,
	font,
	motion,
	space,
	stroke,
	weight,
	typography,
} from "./tokens.stylex.ts"
import { formatNumber } from "./domain/Format.ts"
import { countLabel, labels } from "./Locale.ts"
import { appFrameLabels } from "./locale/en/appFrame.ts"
import { iconPaths } from "./icons/paths.ts"
import type { IconName } from "./icons/paths.ts"
import type { FrameAccount, FrameCreate, FrameLink, FrameSection } from "./frame.ts"
import { ColorDot } from "./ColorDot.ts"
import { NavigationLinks } from "effect/ui/kit"
import { AccountMenu } from "./AccountMenu.ts"
import { besideSource } from "./Beside.ts"
import { Button, ButtonLink } from "./Button.ts"
import { Kbd } from "./Kbd.ts"

const { t } = labels(appFrameLabels)

// AppFrame: the frame every app shares. The app shell (rail, a resizable sidebar that turns into a drawer
// on narrow frames, tabs, the page, a side panel and a status bar; every region but the page is
// optional), the sidebar's brand, route links and account, and the header row each page draws above
// its content. Pages own their header, so a page decides its own breadcrumb and actions.
//
//   AppFrame(h, {
//     app: { name: "Northstar", mark: "N" },
//     agentId: "issue-tracker-shell",
//     sections: [{ label: "Views", items: [{ id: "all", label: "All issues", href, icon: "issues", count: 13 }] }],
//     current: "all",
//     main: IssuesPage(h, { ... }),
//   })
//
// A full frame adds `rail` (a WorkspaceRail, which carries the account instead of the sidebar),
// `tabs` (a TabStrip), `status` (a StatusBar), and `panel` with `toggled` for ⌘.
//
// A section with `end: true` sits at the foot of the sidebar, above the account. `sidebar: false`
// leaves the sidebar out for a page that draws its own navigation, such as an app mounted inside
// another app's frame: no brand, links, account or sidebar button. The page is a region, not a main
// landmark, ⌘B passes to it, and ⌘., ⌘/ and F6 answer only while focus is inside the frame.

// a compact page, below 640px: the size classes of layout/key.ts, as a container query
const compact = "@container (max-width: 639px)"

/** Style atoms the templates' pages share: a page's content column, toolbars, pills, dialogs. */
export const frame = stylex.create({
	// the app's box: sheets and dialogs cover it, not the whole screen, when the app sits inside a page.
	// The name is scoped to the frame, so overlays outside it (a page's search) and in other frames on
	// the same page never find it.
	root: {
		height: "100%",
		minHeight: 0,
		color: color.fg,
		backgroundColor: color.app,
		isolation: "isolate",
		anchorName: "--app-frame",
		anchorScope: "--app-frame",
	},
	page: {
		containerType: "inline-size",
		display: "flex",
		flexDirection: "column",
		flexGrow: 1,
		minWidth: 0,
		minHeight: 0,
	},
	// a root whose page fills it, so a page-sized message can sit in the middle
	column: { display: "flex", flexDirection: "column" },
	middle: { justifyContent: "center" },
	scroll: { flexGrow: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain" },
	bar: {
		// what a page lays over the row, as a name being typed on a phone, is placed by it
		position: "relative",
		// gone while something in the page has the frame to itself (frameAlone.stylex.ts)
		display: {
			default: "flex",
			[stylex.when.ancestor(":has([data-frame-alone])", frameHost)]: "none",
		},
		flexWrap: "nowrap",
		justifyContent: "space-between",
		alignItems: "center",
		gap: space.md,
		flexShrink: 0,
		minHeight: density.header,
		paddingBlock: space.sm,
		paddingInline: { default: space.xl, [compact]: space.lg },
		borderBottomWidth: stroke.hairline,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
	},
	// Reserve a crumb and its buttons before fitting the list controls on the same line.
	wrappingBar: { flexWrap: { default: "nowrap", [compact]: "wrap" }, rowGap: 0 },
	wrappingStart: {
		flexBasis: { default: "auto", [compact]: "9rem" },
		flexGrow: { default: 0, [compact]: 1 },
	},
	wrappingEnd: { marginInlineStart: { default: 0, [compact]: "auto" } },
	// the trail keeps room for the current page's name; the actions give way first, as far as they can
	trail: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		// on a phone the actions keep what their words need: the name gives way, down to a few letters
		minWidth: { default: "min(7rem, 40%)", [compact]: "min(3rem, 25%)" },
		color: color.fg,
		fontWeight: weight.medium,
		fontSize: font.sm,
		whiteSpace: "nowrap",
		overflow: "hidden",
	},
	trailLink: {
		color: {
			default: color.muted,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
		textDecoration: "none",
		overflow: "hidden",
		textOverflow: "ellipsis",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		borderRadius: `calc(${corner.control} - 2px)`,
		// a finger gets the bar's height to tap
		display: { default: null, "@media (pointer: coarse)": "inline-block" },
		lineHeight: { default: null, "@media (pointer: coarse)": density.control },
		// and as much to the side: padded out and drawn back by the same, so nothing moves
		paddingInline: { default: null, "@media (pointer: coarse)": 10 },
		marginInline: { default: null, "@media (pointer: coarse)": -10 },
	},
	// one crumb and its separator, on one line; only the current page's label shrinks
	crumb: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		minWidth: 0,
		flexShrink: 0,
		whiteSpace: "nowrap",
	},
	crumbLast: { flexShrink: 1 },
	// where the page's title is under the bar, the crumb before it is the last one seen on a phone
	crumbLastSeen: { flexShrink: { default: 0, [compact]: 1 } },
	// the sidebar's button and the trail, at the start of a page's header row on a phone
	lead: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		minWidth: "min(9rem, 50%)",
		flexShrink: 1,
	},
	// the hidden sidebar's button and the trail on a wide frame: sized as the trail alone is, so the
	// row does not move while the button is away
	start: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		// on a phone the actions keep what their words need: the name gives way, down to a few letters
		minWidth: { default: "min(7rem, 40%)", [compact]: "min(3rem, 25%)" },
		flexShrink: 1,
	},
	// a phone's way back to the list a page came from: only while the sidebar is a drawer
	back: {
		display: { default: "none", "@container shell (max-width: 639px)": "inline-grid" },
		placeItems: "center",
		flexShrink: 0,
		inlineSize: density.control,
		blockSize: density.control,
		marginInlineStart: `calc(-1 * ${space.xs})`,
		borderRadius: corner.control,
		color: color.muted,
		backgroundColor: {
			default: "transparent",
			":active": color.pressed,
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
				":active": color.pressed,
			},
		},
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	// beside a list, the page's link to its own address: as quiet as the bar's other icons
	own: { color: { default: color.muted, ":hover": color.fg } },
	backIcon: { display: "grid", transform: { default: null, ":dir(rtl)": "scaleX(-1)" } },
	trailHide: { display: { default: "flex", [compact]: "none" } },
	trailCurrent: {
		color: color.fg,
		fontWeight: weight.medium,
		overflow: "hidden",
		textOverflow: "ellipsis",
	},
	// the page's heading, read as one but drawn as the trail's last crumb
	// said here, not left to the trail: the page's base styles balance a heading's lines, and that
	// lets it wrap again, so a long name broke mid-word on a phone instead of ending in an ellipsis
	trailHeading: { margin: 0, fontSize: "inherit", lineHeight: "inherit", whiteSpace: "nowrap" },
	trailSep: { color: color.faint, paddingInline: 4 },
	// the page's own drawing of its name cuts itself short, and its ring and hover are not clipped
	trailOwn: { overflow: "visible", minWidth: 0 },
	// the actions give way only as far as what is in them can: below that their buttons slid over the
	// page's name, so the trail's last crumb ends in an ellipsis instead
	actions: {
		display: "flex",
		alignItems: "center",
		justifyContent: "flex-end",
		gap: space.sm,
		flexShrink: 1,
		minWidth: "min-content",
	},
	heading: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "end",
		justifyContent: "space-between",
		gap: space.md,
		paddingTop: space.xl,
		paddingBottom: space.md,
		paddingInline: { default: space.xl, [compact]: space.lg },
	},
	// the page title role's face, weight and tracking, at the frame's own size
	title: {
		fontSize: font.xl,
		lineHeight: 1.2,
		fontFamily: typography.pageTitleFamily,
		fontWeight: typography.pageTitleWeight,
		letterSpacing: typography.pageTitleTracking,
		margin: 0,
	},
	hint: { color: color.muted, fontSize: font.sm, margin: 0, lineHeight: 1.55 },
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm, minWidth: 0 },
	tools: {
		display: "flex",
		flexWrap: "wrap",
		justifyContent: "space-between",
		alignItems: "center",
		gap: space.md,
		paddingBlock: space.sm,
		paddingInline: { default: space.xl, [compact]: space.lg },
		borderBottomWidth: stroke.hairline,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
	},
	pill: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		height: 20,
		borderRadius: corner.pill,
		paddingInline: space.md,
		fontSize: font.xs,
		fontWeight: weight.medium,
		whiteSpace: "nowrap",
		color: color.muted,
		backgroundColor: color.selected,
	},
	// toolbar controls sit at the 32px control height
	control: {
		minBlockSize: density.control,
		blockSize: density.control,
		paddingBlock: 0,
		fontSize: { default: font.sm, "@media (pointer: coarse)": "1rem" },
	},
	search: { width: "min(100%, 13rem)", minWidth: 0 },
	select: { width: "9.5rem", maxWidth: "100%" },
	modal: { display: "grid", gap: space.xl },
	// a page's content inside the frame: a centered column, padded. A page that pads itself (SettingsBody) skips it
	content: {
		display: "grid",
		gap: space.lg,
		alignContent: "start",
		width: "100%",
		maxWidth: 1120,
		marginInline: "auto",
		boxSizing: "border-box",
		paddingBlock: { default: space.xl, [compact]: space.lg },
		paddingInline: { default: space.xl, [compact]: space.lg },
	},
	hideNarrow: { display: { default: "inline-flex", [compact]: "none" } },
})

const side = stylex.create({
	brand: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		minWidth: 0,
		minHeight: 32,
		paddingInline: space.xs,
		fontSize: font.base,
		fontWeight: weight.semibold,
		letterSpacing: "-0.01em",
		color: color.fg,
		textDecoration: "none",
		borderRadius: corner.control,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	brandName: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	// the brand with the sidebar's own buttons at its end: organize, display options
	brandRow: { display: "flex", alignItems: "center", gap: space.xxs, minWidth: 0 },
	brandGrow: { flexGrow: 1 },
	brandActions: { display: "flex", alignItems: "center", gap: space.xxs, flexShrink: 0 },
	// a list of records in place of the links scrolls on its own, so the end group stays in view
	records: {
		flexGrow: 1,
		minHeight: 0,
		overflowY: "auto",
		overscrollBehavior: "contain",
		marginInline: `calc(-1 * ${space.md})`,
		paddingInline: space.md,
	},
	mark: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: 24,
		height: 24,
		borderRadius: corner.tag,
		color: color.accentFg,
		backgroundColor: color.accent,
		fontSize: font.xs,
		fontWeight: weight.semibold,
		boxShadow: elevation.card,
	},
	body: {
		display: "flex",
		flexDirection: "column",
		gap: space.lg,
		flexGrow: 1,
		minHeight: 0,
		paddingInline: space.md,
		paddingBlock: space.md,
	},
	top: { display: "flex", flexDirection: "column", gap: space.xxs },
	section: { display: "flex", flexDirection: "column", gap: space.xxs },
	list: { margin: 0, padding: 0, listStyle: "none" },
	item: { display: "flex", flexDirection: "column" },
	// the links fill the sidebar's height, so a group pinned to its end sits above the account
	fill: { flexGrow: 1 },
	end: { marginTop: "auto" },
	create: {
		display: "flex",
		alignItems: "center",
		justifyContent: "flex-start",
		gap: space.md,
		width: "100%",
		paddingInline: space.md,
		textAlign: "start",
	},
	createKey: { marginInlineStart: "auto" },
	label: {
		color: color.faint,
		fontSize: font.xs,
		fontWeight: weight.medium,
		paddingInline: space.md,
		paddingBlock: space.xs,
	},
	link: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		minWidth: 0,
		minHeight: density.navRow,
		paddingInline: space.md,
		borderRadius: corner.control,
		// its label reads as text, a step under the page's own; its icon stays dim (linkIcon)
		color: {
			default: shellTones.navLabel,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		fontSize: font.sm,
		fontWeight: weight.medium,
		textDecoration: "none",
		transitionProperty: "background-color, color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	// the open row: a faint fill, not a pill
	current: {
		color: color.fg,
		backgroundColor: {
			default: shellTones.navCurrent,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
	},
	linkIcon: { display: "grid", placeItems: "center", flexShrink: 0, color: color.muted },
	linkLabel: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	count: {
		marginInlineStart: "auto",
		fontSize: font.xs,
		fontVariantNumeric: "tabular-nums",
		color: color.faint,
	},
	// a count drawn as a dot: something's there, without the number
	countDot: {
		flexShrink: 0,
		marginInlineStart: "auto",
		inlineSize: 6,
		blockSize: 6,
		borderRadius: corner.pill,
		backgroundColor: color.accent,
	},
	// a loading row: the link's box, with a bar where its icon and its words will be
	holding: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		minHeight: density.navRow,
		paddingInline: space.md,
	},
	bar: {
		blockSize: "0.75em",
		borderRadius: corner.tag,
		backgroundColor: color.hover,
		fontSize: font.sm,
	},
	barIcon: { inlineSize: 16, blockSize: 16 },
	barWide: { inlineSize: "60%" },
	barShort: { inlineSize: "42%" },
	footer: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		marginTop: "auto",
		paddingInline: space.md,
		paddingBlock: space.sm,
		color: color.muted,
		fontSize: font.sm,
	},
	// the account menu's row, as wide as the links above it
	menuFooter: { marginTop: "auto" },
	avatar: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: 24,
		height: 24,
		borderRadius: corner.pill,
		backgroundColor: color.selected,
		color: color.fg,
		fontSize: font.xs,
		fontWeight: weight.semibold,
	},
	who: { display: "grid", minWidth: 0, lineHeight: 1.3 },
	whoName: {
		color: color.fg,
		fontWeight: weight.medium,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	whoMeta: {
		color: color.faint,
		fontSize: font.xs,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
})

export type FrameIconName = IconName

/** A stroked 24px icon, drawn at `size`, hidden from assistive tech. */
export const FrameIcon = <M>(
	h: Html.H<M>,
	name: FrameIconName,
	size = 15,
	fill: "none" | "currentColor" = "none",
) =>
	h.svg
		.attrs({
			width: String(size),
			height: String(size),
			viewBox: "0 0 24 24",
			fill,
			stroke: "currentColor",
			"stroke-width": "1.65",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
		})
		.children(h.path.attr("d", iconPaths[name]))

export type { FrameAccount, FrameCreate, FrameLink, FrameSection }

/** The sidebar's one create action, for a sidebar the app draws itself: what `AppFrame`'s `create` draws. */
export const SidebarCreate = <M>(h: Html.H<M>, create: FrameCreate<M>) =>
	Button(h, { emphasis: "outline", size: "sm", style: side.create })
		.attrs({ "aria-keyshortcuts": create.key?.toUpperCase() })
		.on("click", create.pressed)
		.children(
			FrameIcon(h, "plus"),
			h.span.attrs(sx(side.linkLabel)).children(create.label),
			create.key !== undefined &&
				h.span.attrs(sx(side.createKey)).children(Kbd(h, create.key, { size: "sm" })),
		)

export interface AppFrameOptions<
	M,
	Main,
	Panel,
	Top,
	Rail = never,
	Tabs = never,
	Status = never,
	Head = never,
	Side = never,
	Acts = never,
> {
	/** the brand at the top of the sidebar: its name, its mark and the link home */
	readonly app: { readonly name: string; readonly mark: string; readonly href: string }
	/** the shell's agent id, unique on the page */
	readonly agentId: string
	/** the sidebar's route links, in groups */
	readonly sections: ReadonlyArray<FrameSection>
	/** the id of the link for the current route */
	readonly current: string | undefined
	/** who's signed in, at the foot of the sidebar; leave it out when the rail shows them */
	readonly account?: FrameAccount<M> | undefined
	/**
	 * the app's one create action, at the top of the sidebar: an outlined, full-width button with a
	 * plus, its label and its key. The app listens for the key itself.
	 */
	readonly create?: FrameCreate<M> | undefined
	/** how links' counts show: the number (the default), or a dot */
	readonly badge?: "count" | "dot" | undefined
	/** a control above the links: a search, a filter */

	readonly sidebarTop?: Top
	/** in place of the brand at the top of the sidebar: a workspace switcher */
	readonly sidebarHeader?: Head
	/** small buttons at the end of the brand's row: organize, display options */
	readonly sidebarActions?: Acts
	/**
	 * in place of the route links: a list of records, which scrolls on its own; groups with `end`
	 * still sit under it. false: no sidebar at all (no brand, links,
	 * account or button for it), for a page that draws its own navigation, such as a mounted app; the
	 * rail, tabs, panel and status bar stay
	 */
	readonly sidebar?: Side | false
	/** the page */
	readonly main: Main
	/** the main region's accessible name: the page or tab it shows */
	readonly mainLabel?: string | undefined
	/** an end panel: an assistant, a detail rail; `toggled` answers ⌘. */
	readonly panel?:
		| {
				readonly open: boolean
				readonly label: string
				readonly content: Panel
				readonly closed: M
				readonly toggled?: M | undefined
				/** false: the panel draws its own header and close button */
				readonly header?: boolean | undefined
		  }
		| undefined
	/** the far-start rail: a WorkspaceRail */
	readonly rail?: Rail
	/** document tabs over the page: a TabStrip */
	readonly tabs?: Tabs
	/** the bottom strip: a StatusBar */
	readonly status?: Status
	/** keeps the frame's widths and the sidebar's state in this browser, under this key */
	readonly storageKey?: string | undefined
	/**
	 * the sidebar's id, when every page draws its button in its own header (PageBar's `sidebarId`): a
	 * phone then gets no row of its own for the button
	 */
	readonly sidebarId?: string | undefined
}

const initials = (name: string) =>
	name
		.split(/\s+/u)
		.map((part) => part[0] ?? "")
		.join("")
		.slice(0, 2)
		.toUpperCase()

/** The app frame: the shell with the app's sidebar, and the page in its main area. */
export const AppFrame = <
	M,
	const Main extends View.Input<M, unknown>,
	const Panel extends View.Input<M, unknown> = never,
	const Top extends View.Input<M, unknown> = never,
	const Rail extends View.Input<M, unknown> = never,
	const Tabs extends View.Input<M, unknown> = never,
	const Status extends View.Input<M, unknown> = never,
	const Head extends View.Input<M, unknown> = never,
	const Side extends View.Input<M, unknown> = never,
	const Acts extends View.Input<M, unknown> = never,
>(
	h: Html.H<M>,
	options: AppFrameOptions<M, Main, Panel, Top, Rail, Tabs, Status, Head, Side, Acts>,
) => {
	const { app, sections, current, account, panel } = options
	const bare = options.sidebar === false
	const list = options.sidebar === undefined || options.sidebar === false ? null : options.sidebar
	const records = list !== null
	// beside a list of records only the end groups show: the records take the links' place
	const shownSections = records ? sections.filter((section) => section.end === true) : sections
	const brand = h.a
		.attrs({
			href: app.href,
			...sx(side.brand, options.sidebarActions !== undefined && side.brandGrow),
		})
		.children(
			h.span.attrs({ "aria-hidden": "true", ...sx(side.mark) }).children(app.mark),
			h.span.attrs(sx(side.brandName)).children(app.name),
		)
	/** the account menu: at the foot of the sidebar, or its first row as the workspace menu */
	const accountMenu = (at: "top" | "bottom") =>
		account === undefined
			? null
			: AccountMenu(h, {
					key: "account",
					props: {
						person: {
							id: account.id ?? account.name,
							name: account.name,
							kind: "person",
							...(account.email === undefined ? {} : { email: account.email }),
						},
						meta: account.meta,
						side: at,
						signOut: account.signOut !== undefined,
						...(account.items === undefined ? {} : { items: account.items }),
						...(account.workspace === undefined ? {} : { workspace: account.workspace }),
						...(account.workspaces === undefined ? {} : { workspaces: account.workspaces }),
						agentId: `${options.agentId}-account`,
					},
					onEmit: (event) =>
						event._tag === "RequestedSignOut"
							? account.signOut
							: event._tag === "RequestedItem"
								? account.picked?.(event.id)
								: account.switched?.(event.id),
				})

	return AppShell(h, {
		props: {
			ownKeys: undefined,
			label: t(h, "appFrame.nameNavigation", { name: app.name }),
			title: app.name,
			agentId: options.agentId,
			panelOpen: panel?.open === true,
			panelLabel: panel?.label ?? "Panel",
			...(options.mainLabel === undefined ? {} : { mainLabel: options.mainLabel }),
			...(options.storageKey === undefined ? {} : { storageKey: options.storageKey }),
			...(panel?.header === false ? { panelHeader: false } : {}),
			...(options.sidebarId === undefined
				? {}
				: { sidebarId: options.sidebarId, headerToggle: true }),
		},
		onEmit: (event) =>
			event._tag === "RequestedClosePanel"
				? panel?.closed
				: event._tag === "RequestedTogglePanel"
					? panel?.toggled
					: undefined,
		slots: {
			rail: options.rail,
			sidebarHeader: bare
				? undefined
				: options.sidebarHeader !== undefined
					? options.sidebarHeader
					: account?.workspace !== undefined
						? accountMenu("bottom")
						: options.sidebarActions === undefined
							? brand
							: h.div
									.attrs(sx(side.brandRow))
									.children(
										brand,
										h.div.attrs(sx(side.brandActions)).children(options.sidebarActions),
									),
			sidebar: bare
				? undefined
				: h.div.attrs(sx(side.body)).children(
						(options.create !== undefined || options.sidebarTop !== undefined) &&
							h.div
								.attrs(sx(side.top))
								.children(
									options.create !== undefined && SidebarCreate(h, options.create),
									options.sidebarTop,
								),
						list !== null && h.div.attrs(sx(side.records)).children(list),
						shownSections.length > 0 &&
							h.nav
								.attrs({
									"aria-label": app.name,
									...sx(
										side.top,
										!records && shownSections.some((section) => section.end === true) && side.fill,
									),
								})
								.children(
									shownSections.map((section, index) => {
										const id = h.id(`nav-${index}`)
										return h.div
											.key(section.label ?? `section-${index}`)
											.attrs(sx(side.section, section.end === true && side.end))
											.children(
												section.label !== undefined &&
													h.span.attrs({ id, ...sx(side.label) }).children(section.label),
												// a list per section: Up and Down move between its links
												section.items.length === 0 && (section.loading ?? 0) > 0
													? h.div.attrs({ "aria-hidden": "true", ...sx(side.section) }).children(
															Array.from({ length: section.loading ?? 0 }, (_, i) =>
																h.div
																	.key(String(i))
																	.attrs(sx(side.holding))
																	.children(
																		h.span.attrs(sx(side.bar, side.barIcon)),
																		h.span.attrs(
																			sx(side.bar, i % 2 === 0 ? side.barWide : side.barShort),
																		),
																	),
															),
														)
													: NavigationLinks(h, {
															key: `links-${index}`,
															props: { orientation: "vertical" },
															view: (links) =>
																links
																	.list(
																		h.ul.attrs({
																			"aria-labelledby":
																				section.label === undefined ? undefined : id,
																			...sx(side.section, side.list),
																		}),
																	)
																	.children(
																		section.items.map((item) =>
																			links.item(h.li.key(item.id).attrs(sx(side.item))).children(
																				links
																					.link({
																						element: h.a.attrs({
																							href: item.href,
																							...sx(side.link, item.id === current && side.current),
																						}),
																						active: item.id === current,
																					})
																					.children(
																						item.dot !== undefined
																							? ColorDot(h, { color: item.dot })
																							: item.icon !== undefined &&
																									h.span
																										.attrs(sx(side.linkIcon))
																										.children(FrameIcon(h, item.icon)),
																						h.span.attrs(sx(side.linkLabel)).children(item.label),
																						item.count !== undefined &&
																							(options.badge === "dot"
																								? item.count > 0 &&
																									h.span.attrs({
																										role: "img",
																										"aria-label": `${countLabel(h, item.count, "item")}`,
																										...sx(side.countDot),
																									})
																								: h.span
																										.attrs({
																											"aria-label": `${countLabel(h, item.count, "item")}`,
																											...sx(side.count),
																										})
																										.children(formatNumber(item.count))),
																						item.count === undefined &&
																							item.value !== undefined &&
																							h.span.attrs(sx(side.count)).children(item.value),
																					),
																			),
																		),
																	),
														}),
											)
									}),
								),
						account !== undefined &&
							account.workspace === undefined &&
							(account.items !== undefined || account.signOut !== undefined) &&
							h.div.attrs(sx(side.menuFooter)).children(accountMenu("top")),
						account !== undefined &&
							account.workspace === undefined &&
							account.items === undefined &&
							account.signOut === undefined &&
							h.div
								.attrs(sx(side.footer))
								.children(
									h.span
										.attrs({ "aria-hidden": "true", ...sx(side.avatar) })
										.children(initials(account.name)),
									h.span
										.attrs(sx(side.who))
										.children(
											h.span.attrs(sx(side.whoName)).children(account.name),
											h.span.attrs(sx(side.whoMeta)).children(account.meta),
										),
								),
					),
			tabs: options.tabs,
			main: options.main,
			panel: panel?.open === true ? panel.content : undefined,
			status: options.status,
		},
	})
}

export interface Crumb {
	readonly label: string
	/** a printed route; the last crumb is the current page and has none */
	readonly href?: string | undefined
}

/** What a page's header row shows. */
export interface PageBarOptions<A, N = never, B = never> {
	/** the breadcrumbs, ending at this page */
	readonly trail: ReadonlyArray<Crumb>
	/** buttons at the end of the row */
	readonly actions?: A
	/** buttons right after the breadcrumb, on the start side: a record's star and its "…" */
	readonly beside?: B
	/** the frame's sidebar, when it is a drawer on a phone: its button leads this row instead of a row of its own */
	readonly sidebarId?: string | undefined
	/** where this page goes back to on a phone: a link that leads the row in place of the sidebar's button */
	readonly back?: { readonly href: string; readonly label: string } | undefined
	/** the last crumb is the page's h1; false when the page draws its own, such as Detail's title */
	readonly heading?: boolean | undefined
	/** the page's own title stands right under the bar: on a phone the bar leaves its last crumb out, so the name shows once */
	readonly titleBelow?: boolean | undefined
	/** drawn in place of the last crumb's label, such as the page's name as a field to rename it in */
	readonly current?: N | undefined
}

const BesideBack = /* @__PURE__ */ Html.component({
	name: "BesideBack",
	model: Schema.Struct({}),
	message: Schema.Never,
	reads: { beside: besideSource },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const back = h.reads.beside?.back
		return back === undefined
			? h.span.attrs({ hidden: "" })
			: h.a
					.attrs({
						href: back.href,
						"aria-label": back.label,
						title: back.label,
						...sx(frame.back),
					})
					.children(h.span.attrs(sx(frame.backIcon)).children(FrameIcon(h, "back", 18)))
	},
})

const BesideOwn = /* @__PURE__ */ Html.component({
	name: "BesideOwn",
	model: Schema.Struct({}),
	message: Schema.Never,
	reads: { beside: besideSource },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const own = h.reads.beside?.own ?? null
		return own === null
			? h.span.attrs({ hidden: "" })
			: ButtonLink(h, own, { size: "sm", emphasis: "ghost", iconOnly: true, style: frame.own })
					.attrs({ "aria-label": "Open on its own", title: "Open on its own" })
					.children(FrameIcon(h, "expand", 15))
	},
})

/** A page's header row: where you are on the start side, the page's actions on the end side. */
export const PageBar = <
	M,
	const A extends View.Input<M, unknown> = never,
	const N extends View.Input<M, unknown> = never,
	const B extends View.Input<M, unknown> = never,
>(
	h: Html.H<M>,
	options: PageBarOptions<A, N, B>,
) => {
	const trail = h.nav
		.attrs({ "aria-label": t(h, "appFrame.breadcrumb"), ...sx(frame.trail) })
		.children(
			options.trail.map((crumb, index) => {
				const last = index === options.trail.length - 1
				// on narrow frames the early crumbs hide, and so does a section name that links nowhere, so
				// the current page's name has the room; each separator hides with what it follows. Beside
				// the sidebar's button every crumb but the page's own hides: the drawer has the way back
				const keep = options.sidebarId === undefined && options.back === undefined ? 2 : 1
				const hides = (at: number) =>
					at < options.trail.length - keep ||
					(at < options.trail.length - 1 && options.trail[at]?.href === undefined)
				const early = hides(index)
				const leads = index > 0 && !early && hides(index - 1)
				const own = last && options.current !== undefined
				return h.span
					.key(`${index}`)
					.attrs(
						sx(
							frame.crumb,
							last && frame.crumbLast,
							options.titleBelow === true &&
								index === options.trail.length - 2 &&
								frame.crumbLastSeen,
							(early || (last && options.titleBelow === true)) && frame.trailHide,
						),
					)
					.children(
						index > 0 &&
							h.span
								.attrs({ "aria-hidden": "true", ...sx(frame.trailSep, leads && frame.trailHide) })
								.children("›"),
						last && options.heading !== false
							? h.h1
									.attrs({
										"aria-current": "page",
										...sx(frame.trailCurrent, frame.trailHeading, own && frame.trailOwn),
									})
									.children(own ? options.current : crumb.label)
							: last || crumb.href === undefined
								? h.span
										.attrs({
											"aria-current": last ? "page" : undefined,
											...sx(last ? frame.trailCurrent : null, own && frame.trailOwn),
										})
										.children(own ? options.current : crumb.label)
								: h.a.attrs({ href: crumb.href, ...sx(frame.trailLink) }).children(crumb.label),
					)
			}),
		)
	// the shell's hidden sidebar comes back from the row's start, when the shell puts its button here
	return h.header.attrs(sx(frame.bar, options.titleBelow === true && frame.wrappingBar)).children(
		options.back !== undefined
			? h.div.attrs(sx(frame.lead)).children(
					ShowSidebarButton(h),
					h.a
						.attrs({
							href: options.back.href,
							"aria-label": options.back.label,
							title: options.back.label,
							...sx(frame.back),
						})
						.children(h.span.attrs(sx(frame.backIcon)).children(FrameIcon(h, "back", 18))),
					trail,
					options.beside,
				)
			: options.sidebarId === undefined
				? h.div
						.attrs(sx(frame.start, options.titleBelow === true && frame.wrappingStart))
						.children(
							ShowSidebarButton(h),
							BesideBack(h, { key: "beside-back" }),
							trail,
							options.beside,
						)
				: h.div.attrs(sx(frame.lead)).children(
						ShowSidebarButton(h),
						SidebarButton(h, {
							sidebarId: options.sidebarId,
							label: t(h, "appFrame.showNavigation"),
						}),
						trail,
						options.beside,
					),
		h.div
			.attrs(sx(frame.actions, options.titleBelow === true && frame.wrappingEnd))
			.children(BesideOwn(h, { key: "beside-own" }), options.actions),
	)
}

const page = stylex.create({
	root: { display: "flex", flexDirection: "column", minHeight: 0, height: "100%" },
	// the page is the container its narrow layout answers to, whatever the frame around it
	contained: { containerType: "inline-size", containerName: "page" },
	column: { width: "100%", marginInline: "auto", boxSizing: "border-box" },
	reading: { maxWidth: 820 },
	narrow: { maxWidth: 720 },
	// the whole width scrolls, not the column alone: a wheel beside the column moves the page too
	scroller: {
		// what is placed in it, such as words for a screen reader alone, scrolls with it
		position: "relative",
		display: "flex",
		flexDirection: "column",
		flexGrow: 1,
		minHeight: 0,
		overflow: "auto",
	},
	scrolled: { flexShrink: 0 },
	fills: { display: "flex", flexDirection: "column", flexGrow: 1, minHeight: 0 },
})

/**
 * A page: its bar, then the page's own main pane, which has the height that is left.
 * A new page writes only that pane.
 *
 * @example
 *   Page(h, { trail: [{ label: "Inbox" }] }, PageColumn(h, {}, rows))
 */
export const Page = <
	M,
	const C extends ReadonlyArray<View.Input<M, unknown>>,
	const A extends View.Input<M, unknown> = never,
	const N extends View.Input<M, unknown> = never,
	const B extends View.Input<M, unknown> = never,
>(
	h: Html.H<M>,
	bar: PageBarOptions<A, N, B> & {
		/** the page is a container named "page", for a layout that answers to the page's own width */
		readonly contained?: boolean | undefined
		/** the row is away, for a page that gives its whole height to a canvas and says its own name there */
		readonly barless?: boolean | undefined
	},
	...main: C
) =>
	h.div
		.attrs(sx(page.root, bar.contained === true && page.contained))
		.children(bar.barless !== true && PageBar(h, bar), ...main)

/**
 * A page's main pane as one centred column: reading width (820) or narrow (720). It scrolls
 * on its own, or with `fills` it is a column whose parts share the height and scroll themselves.
 */
export const PageColumn = <M, const C extends ReadonlyArray<View.Input<M, unknown>>>(
	h: Html.H<M>,
	options: {
		readonly width?: "reading" | "narrow" | undefined
		readonly fills?: boolean | undefined
		/** the page's own padding and gaps */
		readonly style?: stylex.StyleXStyles | undefined
	},
	...children: C
) => {
	const column = h.div
		.attrs(
			sx(
				page.column,
				options.width === "narrow" ? page.narrow : page.reading,
				options.fills === true ? page.fills : page.scrolled,
				options.style,
			),
		)
		.children(...children)
	return options.fills === true ? column : h.div.attrs(sx(page.scroller)).children(column)
}

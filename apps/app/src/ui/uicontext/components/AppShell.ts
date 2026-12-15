import { Command, Component, Mount, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html, HtmlCommand, HtmlKeyboard } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { frameHost } from "./frameAlone.stylex.ts"
import { Effect, Layer, Option, Queue, Schema, Stream } from "effect"
import * as Agent from "./agent/Agent.ts"
import { sx, varName } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import {
	color,
	corner,
	density,
	elevation,
	font,
	icon,
	motion,
	space,
	stroke,
	weight,
	typography,
} from "./tokens.stylex.ts"
import { shellTones, shellVars } from "./appShell.stylex.ts"
import { safeArea } from "./safeArea.stylex.ts"
import { iconPaths } from "./icons/paths.ts"
import { direction, inlineKey } from "./Direction.ts"
import { labels, localeSource } from "./Locale.ts"
import { pageKeys } from "./PageKeys.ts"
import { appShellLabels } from "./locale/en/appShell.ts"

const english = appShellLabels
const { t } = labels(english)
export type ShellLabel = keyof typeof english

// App Shell: the app frame, the anatomy most apps share. Six regions, each optional and each a named
// landmark, so a chat app fills rail, sidebar and main while an editor fills all six:
//
//   ┌──────┬──────────┬────────────────────────┬────────────┐
//   │ rail │ sidebar  │ tabs                   │ side panel │
//   │      │          ├────────────────────────┤            │
//   │      │          │ main                   │            │
//   ├──────┴──────────┴────────────────────────┴────────────┤
//   │ status bar                                            │
//   └───────────────────────────────────────────────────────┘
//
// The shell owns the frame: the sidebar's width (drag its edge, or focus the edge and use the arrow
// keys), whether it's collapsed (its button, ⌘B or ⌘\), the side panel's width and F6 between
// regions, all bound from `SHELL_KEYS`, which the app's own list of keys reads. The app owns what goes inside, in slots (`rail`, `sidebarHeader`,
// `sidebar`, `tabs`, `main`, `panel`, `status`, `banner`), and whether the side panel shows: ⌘.
// asks it to toggle with `RequestedTogglePanel`.
//
//   AppShell(h, {
//     props: { label: "Workspace", panelOpen: model.details, panelLabel: "Details", storageKey: "acme" },
//     onEmit: { RequestedClosePanel: () => Msg.ClosedDetails(), RequestedTogglePanel: () => Msg.ToggledDetails() },
//     slots: { rail: WorkspaceRail(...), sidebar: [...], tabs: TabStrip(...), main: Page(...), panel: Details(...), status: StatusBar(...) },
//   })
//
// Sizes follow the frame's own width (container queries and a ResizeObserver), not the window's, so
// the shell works inside any box. Below 1024px the side panel floats over the page. Below 640px the
// sidebar is a drawer, the side panel a sheet from the bottom, the rail a tab bar along the bottom,
// and the status bar moves to the drawer's foot. A kept width gives way when the frame narrows, so the
// page keeps its room. Widths and the sidebar's state are kept per `storageKey` in this browser; put `layoutScript(storageKey)` in the page's <head> and a server-rendered page paints at
// the kept widths from the start.

/** Below this frame width the sidebar is a drawer, the panel a sheet, and the rail a bottom bar. */
export const NARROW = 640

/** Below this frame width an open end panel floats over the page instead of squeezing it. */
export const MEDIUM = 1024

/**
 * For the element around a shell that isn't at the screen's edges, such as a preview in a page or a
 * dashboard tile: the shell and its sheets then leave no room for a phone's notch or home indicator.
 */
export const insetFree = stylex.createTheme(safeArea, {
	top: "0px",
	right: "0px",
	bottom: "0px",
	left: "0px",
})

/** The regions F6 moves between, in order. */
export const REGIONS = ["rail", "sidebar", "tabs", "main", "panel", "status"] as const
export type ShellRegion = (typeof REGIONS)[number]

export const AppShellProps = /* @__PURE__ */ Schema.Struct({
	/** the sidebar's accessible name: "Workspace" */
	label: Schema.optional(Schema.String),
	/** the app's name, beside the sidebar button in a phone's top bar; a page that draws the button in its own header (`headerToggle`) has no such bar */
	title: Schema.optional(Schema.String),
	/** whether the end panel shows; the app owns it and hears RequestedClosePanel and RequestedTogglePanel */
	panelOpen: Schema.optional(Schema.Boolean),
	/** the panel's name: "Agent"; read out, and shown as the sheet's title on a phone */
	panelLabel: Schema.optional(Schema.String),
	/**
	 * false: no built-in header row with its close button, for a panel that draws its own header (and
	 * its own close, which the app handles; agents still have ClickedClosePanel)
	 */
	panelHeader: Schema.optional(Schema.Boolean),
	/** the main region's accessible name: the page or tab it shows */
	mainLabel: Schema.optional(Schema.String),
	/** the tab strip region's accessible name; "Tabs" by default */
	tabsLabel: Schema.optional(Schema.String),
	/** the status bar's accessible name; "Status" by default */
	statusLabel: Schema.optional(Schema.String),
	/** widths to start from, in px: a person's saved ones */
	sidebarWidth: Schema.optional(Schema.Number),
	/** the end panel's width to start from, in px; 380 by default */
	panelWidth: Schema.optional(Schema.Number),
	/** start with the sidebar collapsed */
	collapsed: Schema.optional(Schema.Boolean),
	/**
	 * The page is a workspace of its own, a canvas, named by this: the sidebar steps aside while it
	 * shows, so the page has the width. Its button and ⌘B bring it back for this page only; another
	 * wide page starts with it aside again, and what the person keeps for other pages does not change.
	 */
	wide: Schema.optional(Schema.String),
	/** keeps the widths and whether the sidebar is collapsed in this browser, under this key */
	storageKey: Schema.optional(Schema.String),
	/** this shell's id for agents */
	agentId: Schema.optional(Schema.String),
	/**
	 * The page draws the narrow frame's sidebar button in its own header, with `SidebarButton`, so
	 * a phone gets one header row instead of the shell's bar above the page's. Give `sidebarId` too.
	 */
	headerToggle: Schema.optional(Schema.Boolean),
	/**
	 * false: no collapse button above the sidebar, so its first line sits level with the rail's
	 * first item and the page's title. ⌘B still collapses it, and the rail's button (or the page's, with
	 * `showSidebarAt: "page"`) shows while it is.
	 */
	sidebarToggle: Schema.optional(Schema.Boolean),
	/**
	 * Where the button that brings a hidden sidebar back sits on a frame wide enough to have it beside
	 * the page: "rail" (the default), on top of the rail; "page", at the start of the page's header
	 * row, where `PageBar` draws it (`ShowSidebarButton`), so the rail's own items never move. A
	 * phone's button stays where it was.
	 */
	showSidebarAt: Schema.optional(Schema.Literals(["rail", "page"])),
	/** the sidebar's element id, for a `SidebarButton` the page draws; made from the frame's when left out */
	sidebarId: Schema.optional(Schema.String),
	/**
	 * Which optional regions the app filled. `AppShell` sets it from the slots it's given; a scene of
	 * `AppShellComponent` passes it. `sidebar` false (neither `sidebar` nor `sidebarHeader` given): no
	 * sidebar, no button for it, and ⌘B passes to whatever the page holds. Such a shell is mounted in
	 * a host's frame: the page is a named region, not a second main landmark, and ⌘., ⌘/ and F6 work
	 * only while focus is inside it, so the host keeps them.
	 */
	filled: Schema.optional(
		Schema.Struct({
			rail: Schema.Boolean,
			tabs: Schema.Boolean,
			status: Schema.Boolean,
			sidebar: Schema.optional(Schema.Boolean),
		}),
	),
})
export type AppShellProps = typeof AppShellProps.Type

const Size = /* @__PURE__ */ Schema.Literals(["narrow", "medium", "wide"])
type Size = typeof Size.Type

const ShellModel = /* @__PURE__ */ Schema.Struct({
	sidebar: Schema.Number,
	panel: Schema.Number,
	collapsed: Schema.Boolean,
	/** the narrow drawer is open */
	drawer: Schema.Boolean,
	narrow: Schema.Boolean,
	/** the panel floats over the page: a medium or narrow frame */
	overlay: Schema.Boolean,
	/** what this browser kept is read: until then the frame shows the page's widths (layoutScript's, or the defaults) */
	heard: Schema.Boolean,
	/** the wide page the sidebar was brought back on */
	summoned: Schema.optional(Schema.NullOr(Schema.String)),
})
type ShellModel = typeof ShellModel.Type

const Shortcut = /* @__PURE__ */ Schema.Literals([
	"sidebar",
	"panel",
	"next-region",
	"previous-region",
])

const Kept = /* @__PURE__ */ Schema.Struct({
	sidebar: Schema.Number,
	panel: Schema.Number,
	collapsed: Schema.Boolean,
})
type Kept = typeof Kept.Type

const ShellMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** its buttons, ⌘B, ⌘\, or an agent */
	RequestedToggleSidebar: {},
	/** a toggle button: the one on the rail, the one in the sidebar's header, or a page's `ShowSidebarButton` */
	ClickedSidebarToggle: { place: Schema.Literals(["rail", "sidebar", "page"]) },
	ToggledDrawer: { open: Schema.Boolean },
	ClickedSidebarLink: {},
	MeasuredFrame: { size: Size },
	DraggedResizer: {
		side: Schema.Literals(["sidebar", "panel"]),
		width: Schema.Number,
		done: Schema.Boolean,
	},
	PressedResizerKey: { side: Schema.Literals(["sidebar", "panel"]), key: Schema.String },
	ClickedClosePanel: {},
	/** the dimmed page behind the phone's sheet */
	ClickedPanelBackdrop: {},
	/** Escape inside a panel that floats over the page */
	PressedPanelEscape: {},
	PressedShortcut: { shortcut: Shortcut },
	/** an agent */
	RequestedTogglePanel: {},
	/** what this browser kept for `storageKey` (null: nothing), read once the frame is on the page */
	RestoredLayout: { kept: Schema.NullOr(Kept) },
})
type ShellMessage = typeof ShellMessage.Type

/** What the shell tells the pages inside it about its sidebar, for a `ShowSidebarButton` in a page's header. */
const ShellSidebar = /* @__PURE__ */ Schema.Struct({
	/** the sidebar's element id */
	id: Schema.String,
	/** the sidebar's name: "Designs" */
	name: Schema.String,
	/** the page draws the button now: the sidebar is hidden on a wide frame, and `showSidebarAt` is "page" */
	offered: Schema.Boolean,
})

type ShellSidebar = typeof ShellSidebar.Type

/** The identity a page's `ShowSidebarButton` reads the shell's sidebar by. */
const ShellSidebarKey = /* @__PURE__ */ Component.sharedKey({
	name: "ShellSidebar",
	schema: ShellSidebar,
})

export const AppShellEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** the sidebar was collapsed or expanded: save it to start from next time */
	RequestedToggleSidebar: { collapsed: Schema.Boolean },
	/** a drag or the arrow keys on its edge finished resizing the sidebar: save the width */
	RequestedResizeSidebar: { width: Schema.Number },
	/** the end panel was resized: save the width */
	RequestedResizePanel: { width: Schema.Number },
	/** the panel's close button, Escape over the page, or the sheet's backdrop asked to close it */
	RequestedClosePanel: {},
	/** ⌘. asked to show or hide the panel: flip `panelOpen` */
	RequestedTogglePanel: {},
})

const LIMITS = { sidebar: { min: 200, max: 420 }, panel: { min: 300, max: 720 } } as const
const STEP = 16
/** the sidebar's width until someone sets one: the theme's, 244px in the default */
const THEMED_SIDEBAR = 244

const clamp = (side: "sidebar" | "panel", width: number) =>
	Math.round(Math.min(LIMITS[side].max, Math.max(LIMITS[side].min, width)))

const propertyOf = varName

const keyOf = (storageKey: string) => `uicontext:shell:${storageKey}`
const decodeKept = Schema.decodeUnknownOption(Schema.fromJsonString(Kept))

/**
 * A script for the page's <head>: it puts the kept widths, and a collapsed sidebar, on the page before
 * the first paint, so a server-rendered frame never jumps from the defaults. Inline it: `<script>${layoutScript("acme")}</script>`.
 */
export const layoutScript = (storageKey: string) =>
	`try{var k=JSON.parse(localStorage.getItem(${JSON.stringify(keyOf(storageKey))}));var s=document.documentElement.style;` +
	`if(k&&k.sidebar>0)s.setProperty(${JSON.stringify(propertyOf(shellVars.sidebar))},k.sidebar+"px");` +
	`if(k&&k.panel>0)s.setProperty(${JSON.stringify(propertyOf(shellVars.panel))},k.panel+"px");` +
	`if(k&&k.collapsed){s.setProperty(${JSON.stringify(propertyOf(shellVars.sidebarDisplay))},"none");s.setProperty(${JSON.stringify(propertyOf(shellVars.toggleDisplay))},"flex")}}catch(e){}`

/**
 * What `layoutScript` does, for an app that renders in the browser: call it before the app mounts
 * (`applyKeptLayout("acme"); app.run()`), and the frame's first paint is at the kept widths, with the
 * sidebar collapsed if it was left that way.
 */
export const applyKeptLayout = (storageKey: string): void => {
	try {
		const stored = localStorage.getItem(keyOf(storageKey))
		const kept = stored === null ? undefined : Option.getOrUndefined(decodeKept(stored))
		if (kept === undefined) {
			return
		}
		const style = document.documentElement.style
		style.setProperty(propertyOf(shellVars.sidebar), `${clamp("sidebar", kept.sidebar)}px`)
		style.setProperty(propertyOf(shellVars.panel), `${clamp("panel", kept.panel)}px`)
		if (kept.collapsed) {
			style.setProperty(propertyOf(shellVars.sidebarDisplay), "none")
			style.setProperty(propertyOf(shellVars.toggleDisplay), "flex")
		}
	} catch {
		// no storage: the defaults show
	}
}

// The layout this browser kept, read when the shell starts and written as it changes. A browser that
// refuses storage (private mode, quota) just doesn't remember. Both are Commands, so a story or a
// test can answer them, and init asks for the kept layout once the shell runs in a browser.
const readKept = (key: string): Kept | null => {
	try {
		const stored = localStorage.getItem(keyOf(key))
		return stored === null ? null : Option.getOrNull(decodeKept(stored))
	} catch {
		return null
	}
}

class ReadLayout extends Command.Service<ReadLayout>()("uicontext/AppShell/ReadLayout", {
	args: { key: Schema.String },
	success: ShellMessage,
}) {
	static readonly layer = this.toLayer(({ key }) =>
		Effect.sync(() => ShellMessage.RestoredLayout({ kept: readKept(key) })),
	)
}

class SaveLayout extends Command.Service<SaveLayout>()("uicontext/AppShell/SaveLayout", {
	args: { key: Schema.String, kept: Kept },
}) {
	static readonly layer = this.toLayer(({ key, kept }) =>
		Effect.sync(() => {
			try {
				localStorage.setItem(keyOf(key), JSON.stringify(kept))
			} catch {
				// nothing to keep it in
			}
		}),
	)
}

const saved = (props: AppShellProps, model: Pick<ShellModel, "sidebar" | "panel" | "collapsed">) =>
	props.storageKey === undefined
		? []
		: [
				SaveLayout.make({
					key: props.storageKey,
					kept: { sidebar: model.sidebar, panel: model.panel, collapsed: model.collapsed },
				}),
			]

const visible = (node: Element) => node instanceof HTMLElement && node.getClientRects().length > 0

const tabbable =
	'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'

/**
 * F6: focus the next region that shows, in reading order, or the previous one with Shift. In a
 * region, focus lands on what's current there (the page's link, the open tab), or its first control,
 * or the region itself.
 */
const focusRegion = (root: HTMLElement, back: boolean) => {
	const regions = REGIONS.flatMap((name) => {
		const node = root.querySelector(`[data-shell-region="${name}"]`)
		return node !== null && visible(node) ? [node as HTMLElement] : []
	})
	if (regions.length === 0) {
		return
	}
	const active = document.activeElement
	const at = regions.findIndex((region) => active !== null && region.contains(active))
	const next =
		regions[
			at === -1
				? back
					? regions.length - 1
					: 0
				: (at + (back ? -1 : 1) + regions.length) % regions.length
		]!
	const focusable = (node: HTMLElement) =>
		visible(node) && node.matches(`${tabbable}, [tabindex="-1"][role="tab"]`)
	const current = [
		...next.querySelectorAll<HTMLElement>(
			'[aria-current]:not([aria-current="false"]), [role="tab"][aria-selected="true"]',
		),
	].find(focusable)
	const first = [...next.querySelectorAll<HTMLElement>(tabbable)].find(visible)
	const target = current ?? first ?? next
	if (target === next && !next.hasAttribute("tabindex")) {
		next.setAttribute("tabindex", "-1")
	}
	target.focus()
}

/**
 * F6 and Shift+F6: every frame on the page hears them, so only the one focus is in moves it, or the
 * first one; a frame inside a host's frame hears its keys on its own element, with focus in it.
 */
const FocusRegion = /* @__PURE__ */ Command.make(
	"AppShell.FocusRegion",
	{ args: { frame: Schema.String, back: Schema.Boolean } },
	({ frame, back }) =>
		Effect.sync(() => {
			const root = document.getElementById(frame)
			const owner =
				document.activeElement?.closest("[data-shell-frame]") ??
				document.querySelector("[data-shell-frame]")
			if (root !== null && owner === root) {
				focusRegion(root, back)
			}
		}).pipe(Effect.as(Component.noop)),
)

/**
 * Restores what this browser kept, and reports when the frame turns narrow, medium or wide. The view
 * draws the widths, so a server render has them.
 */
const MeasureFrame = /* @__PURE__ */ Mount.makeStream(
	"AppShell.MeasureFrame",
	{},
	(node: HTMLElement) =>
		Stream.callback<Size>((queue) =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const measure = () => {
						const width = node.getBoundingClientRect().width
						Queue.offerUnsafe(queue, width < NARROW ? "narrow" : width < MEDIUM ? "medium" : "wide")
					}
					const observer = new ResizeObserver(measure)
					observer.observe(node)
					return observer
				}),
				(observer) => Effect.sync(() => observer.disconnect()),
			),
		).pipe(
			Stream.changes,
			Stream.map((size) => ShellMessage.MeasuredFrame({ size })),
		),
)

/** Dragging a resizer: the width it asks for, from the frame's edge on that side. */
const Drag = /* @__PURE__ */ Mount.makeStream(
	"AppShell.Drag",
	{ args: { side: Schema.Literals(["sidebar", "panel"]) } },
	(node: HTMLElement, args) =>
		Stream.callback<{ readonly width: number; readonly done: boolean }>((queue) =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const widthAt = (x: number) => {
						const frame = node.closest<HTMLElement>("[data-shell-frame]")?.getBoundingClientRect()
						if (frame === undefined) {
							return 0
						}
						const rtl = getComputedStyle(node).direction === "rtl"
						const fromStart = args.side === "sidebar" ? !rtl : rtl
						// the sidebar's width starts where the sidebar does, after the rail
						const sidebar = node
							.closest<HTMLElement>("[data-shell-region]")
							?.getBoundingClientRect()
						const start =
							args.side === "sidebar" && sidebar !== undefined
								? rtl
									? sidebar.right
									: sidebar.left
								: rtl
									? frame.right
									: frame.left
						return args.side === "sidebar"
							? fromStart
								? x - start
								: start - x
							: fromStart
								? x - frame.left
								: frame.right - x
					}
					const move = (event: PointerEvent) => {
						Queue.offerUnsafe(queue, { width: widthAt(event.clientX), done: false })
					}
					const up = (event: PointerEvent) => {
						node.removeEventListener("pointermove", move)
						node.removeEventListener("pointerup", up)
						node.removeEventListener("pointercancel", up)
						Queue.offerUnsafe(queue, { width: widthAt(event.clientX), done: true })
					}
					const down = (event: PointerEvent) => {
						if (event.button !== 0) {
							return
						}
						event.preventDefault()
						node.setPointerCapture(event.pointerId)
						node.addEventListener("pointermove", move)
						node.addEventListener("pointerup", up)
						node.addEventListener("pointercancel", up)
					}
					node.addEventListener("pointerdown", down)
					return () => {
						node.removeEventListener("pointerdown", down)
						node.removeEventListener("pointermove", move)
						node.removeEventListener("pointerup", up)
						node.removeEventListener("pointercancel", up)
					}
				}),
				(cleanup) => Effect.sync(cleanup),
			),
		).pipe(
			Stream.map(({ width, done }) =>
				ShellMessage.DraggedResizer({ side: args.side, width, done }),
			),
		),
)

/**
 * A click on a link inside the drawer closes it: the person is going somewhere. So does a click on
 * anything that says it opens a page of its own (`data-opens-page`): a new table is
 * made and gone to, and its page's name field only takes the caret once it has read its rows.
 */
const CloseOnLink = /* @__PURE__ */ Mount.makeStream(
	"AppShell.CloseOnLink",
	{},
	(node: HTMLElement) =>
		Stream.callback<null>((queue) =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const click = (event: MouseEvent) => {
						if (
							event
								.composedPath()
								.some(
									(node) =>
										(node as Partial<HTMLAnchorElement>).tagName === "A" ||
										(node as Partial<HTMLElement>).dataset?.["opensPage"] !== undefined,
								)
						) {
							Queue.offerUnsafe(queue, null)
						}
					}
					// the app put the caret in a field on the page (a page made from the sidebar, named first): the
					// drawer gets out of the way, as it does for a link. Heard as the page's field taking focus,
					// not as the drawer losing it: a field in the drawer that is taken away as the page opens (a
					// new channel's name) leaves focus on nothing first, and the drawer then loses none.
					const focusin = (event: FocusEvent) => {
						const to = event.target
						if (
							!(to instanceof HTMLElement) ||
							node.contains(to) ||
							!node.matches(":popover-open")
						) {
							return
						}
						if (to.isContentEditable || to.matches("input, textarea")) {
							Queue.offerUnsafe(queue, null)
						}
					}
					node.addEventListener("click", click)
					node.ownerDocument.addEventListener("focusin", focusin)
					return () => {
						node.removeEventListener("click", click)
						node.ownerDocument.removeEventListener("focusin", focusin)
					}
				}),
				(cleanup) => Effect.sync(cleanup),
			),
		).pipe(Stream.map(() => ShellMessage.ClickedSidebarLink())),
)

/**
 * A panel that opens takes focus, so the keyboard is where the eyes are; one beside the page only
 * when someone opened it, not when the page loads with it open. Focus already inside (a composer's
 * `autoFocus`) stays. Over the page on a phone, it closes the sidebar's drawer, which would cover it.
 */
const FocusPanel = /* @__PURE__ */ Mount.make("AppShell.FocusPanel", {}, (node: HTMLElement) =>
	Effect.sync(() => {
		const beside = getComputedStyle(node).position === "relative"
		if (!beside) {
			const drawer = node
				.closest("[data-shell-frame]")
				?.querySelector<HTMLElement>("[data-shell-region=sidebar][popover]")
			if (drawer?.matches(":popover-open") === true) {
				drawer.hidePopover()
			}
		}
		const active = node.ownerDocument.activeElement
		if (beside && (active === null || active === node.ownerDocument.body)) {
			return
		}
		if (active !== null && node.contains(active)) {
			return
		}
		node.focus({ preventScroll: true })
	}).pipe(Effect.as(Component.noop)),
)

/**
 * A press on a page's `ShowSidebarButton` brings the sidebar back. A page is the app's, not the shell's, so the shell
 * hears its buttons where the press passes through the frame.
 */
export const HearFrameButtons = /* @__PURE__ */ Mount.makeStream(
	"AppShell.HearFrameButtons",
	{},
	(node: HTMLElement) =>
		Stream.callback<ShellMessage>((queue) =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const click = (event: MouseEvent) => {
						if (!(event.target instanceof Element)) {
							return
						}
						if (event.target.closest("[data-shell-sidebar]") !== null) {
							Queue.offerUnsafe(queue, ShellMessage.ClickedSidebarToggle({ place: "page" }))
						}
					}
					node.addEventListener("click", click)
					return () => node.removeEventListener("click", click)
				}),
				(cleanup) => Effect.sync(cleanup),
			),
		),
)

const ShellAgent = Agent.contract({
	component: "AppShell",
	message: ShellMessage,
	id: (props: AppShellProps) => props.agentId ?? "shell",
	label: (_model: ShellModel, props) => props.label ?? "App",
	snapshot: {
		schema: Schema.Struct({
			sidebar: Schema.Literals(["shown", "collapsed", "drawer open", "drawer closed"]),
			sidebarWidth: Schema.Number,
			panel: Schema.Boolean,
			panelWidth: Schema.Number,
		}),
		from: (model, props) => ({
			sidebar: model.narrow
				? model.drawer
					? ("drawer open" as const)
					: ("drawer closed" as const)
				: collapsedOf(props, model)
					? ("collapsed" as const)
					: ("shown" as const),
			sidebarWidth: model.sidebar,
			panel: props.panelOpen === true,
			panelWidth: model.panel,
		}),
	},
	actions: {
		RequestedToggleSidebar: { description: "Show or hide the sidebar" },
		RequestedTogglePanel: { description: "Show or hide the side panel" },
		ClickedClosePanel: {
			description: "Close the side panel",
			enabled: (_model, props) => props.panelOpen === true,
		},
	},
})

const RailToggle = /* @__PURE__ */ Html.ref("AppShell.railToggle", "button")
const SidebarToggle = /* @__PURE__ */ Html.ref("AppShell.sidebarToggle", "button")

const narrowQuery = `@container shell (max-width: ${NARROW - 1}px)`
const mediumQuery = `@container shell (min-width: ${NARROW}px) and (max-width: ${MEDIUM - 1}px)`
const overlayQuery = `@container shell (max-width: ${MEDIUM - 1}px)`

// the theme's width, worked out on the frame so a theme set on the frame or around it applies
const themedSidebar = `calc(${density.sidebar} + 4px)`

// the widths and the collapsed sidebar, from the Model
const layout = stylex.create({
	frame: (sidebar: string, panel: string, sidebarDisplay: string, toggleDisplay: string) => ({
		[shellVars.sidebar]: sidebar,
		[shellVars.panel]: panel,
		[shellVars.sidebarDisplay]: sidebarDisplay,
		[shellVars.toggleDisplay]: toggleDisplay,
	}),
})

const styles = stylex.create({
	frame: {
		containerType: "size",
		containerName: "shell",
		// the frame holds its fixed layers (the phone's sheet and its backdrop), so they cover the
		// frame, not the window, inside a docs page or a dashboard tile
		contain: "layout",
		height: "100%",
		minHeight: 0,
		backgroundColor: shellTones.ground,
		color: color.fg,
		fontFamily: typography.bodyFamily,
		fontSize: font.base,
	},
	inner: {
		position: "relative",
		display: "grid",
		gridTemplateColumns: {
			default: "auto auto auto minmax(0, 1fr) auto",
			[narrowQuery]: "minmax(0, 1fr)",
		},
		gridTemplateRows: { default: "minmax(0, 1fr) auto", [narrowQuery]: "auto minmax(0, 1fr) auto" },
		gridTemplateAreas: {
			default: '"rail toggle sidebar center panel" "status status status status status"',
			[narrowQuery]: '"toggle" "center" "rail"',
		},
		height: "100%",
		// the frame paints to the screen's edges; its content stays clear of the notch (the bottom
		// bar and sheets keep clear of the home indicator themselves)
		boxSizing: "border-box",
		paddingTop: safeArea.top,
		paddingInlineStart: { default: safeArea.left, ":dir(rtl)": safeArea.right },
		paddingInlineEnd: { default: safeArea.right, ":dir(rtl)": safeArea.left },
	},
	// the toggle column: a slim column while the sidebar is collapsed; on narrow frames, a bar on top
	toggleBar: {
		gridArea: "toggle",
		// shown while collapsed: by the Model, or before it hears what this browser kept. Each of its
		// shapes steps aside, as the rail does, for what has the frame to itself
		display: {
			default: shellVars.toggleDisplay as "none",
			[stylex.when.ancestor(":has([data-frame-alone])", frameHost)]: "none",
			[narrowQuery]: {
				default: "flex",
				[stylex.when.ancestor(":has([data-frame-alone])", frameHost)]: "none",
			},
		},
		flexShrink: 0,
		flexDirection: { default: "column", [narrowQuery]: "row" },
		alignItems: "center",
		gap: space.xs,
		paddingBlock: space.md,
		paddingInline: { default: space.xs, [narrowQuery]: space.md },
		borderBottomWidth: { default: 0, [narrowQuery]: 1 },
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
	},
	toggleBarShown: {
		display: {
			default: "flex",
			[stylex.when.ancestor(":has([data-frame-alone])", frameHost)]: "none",
			[narrowQuery]: {
				default: "flex",
				[stylex.when.ancestor(":has([data-frame-alone])", frameHost)]: "none",
			},
		},
	},
	// the app's name beside the button, on a phone only: the collapsed column on a wide frame has no room
	toggleTitle: {
		display: { default: "none", [narrowQuery]: "block" },
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: font.base,
		fontWeight: weight.semibold,
		color: color.fg,
	},
	// with a rail, the bar on top is only the phone's
	toggleBarRail: {
		display: {
			default: "none",
			[narrowQuery]: {
				default: "flex",
				[stylex.when.ancestor(":has([data-frame-alone])", frameHost)]: "none",
			},
		},
	},
	// the page's header, or the tab strip, holds the narrow button: no bar on top
	toggleBarNoBar: {
		display: {
			default: shellVars.toggleDisplay as "none",
			[stylex.when.ancestor(":has([data-frame-alone])", frameHost)]: "none",
			[narrowQuery]: "none",
		},
	},
	toggleBarCollapsedNoBar: {
		display: {
			default: "flex",
			[stylex.when.ancestor(":has([data-frame-alone])", frameHost)]: "none",
			[narrowQuery]: "none",
		},
	},
	// a page header's sidebar button: shown only while the sidebar is a drawer
	headerToggle: { display: { default: "none", [narrowQuery]: "inline-flex" }, flexShrink: 0 },
	// the hidden sidebar's button in a page's header: never on a phone, which keeps its own
	pageToggle: { display: { default: "inline-flex", [narrowQuery]: "none" } },
	// the rail: a column at the far start; a tab bar along the bottom of a narrow frame
	rail: {
		gridArea: "rail",
		boxSizing: "border-box",
		// something in the page has the frame to itself (frameAlone.stylex.ts): the rail takes no room, but is still there, as
		// its dialogs and keys are in it, and comes back while a key has the focus in it
		width: {
			default: null,
			[stylex.when.ancestor(":has([data-frame-alone])", frameHost)]: {
				default: 0,
				":focus-within": "auto",
			},
		},
		height: {
			default: null,
			[stylex.when.ancestor(":has([data-frame-alone])", frameHost)]: {
				default: 0,
				":focus-within": "auto",
			},
		},
		overflow: {
			default: null,
			[stylex.when.ancestor(":has([data-frame-alone])", frameHost)]: {
				default: "hidden",
				":focus-within": "visible",
			},
		},
		display: "flex",
		flexDirection: { default: "column", [narrowQuery]: "row" },
		alignItems: "stretch",
		minWidth: 0,
		minHeight: 0,
		position: "relative",
		zIndex: 2,
		outline: "none",
	},
	railToggle: {
		display: { default: shellVars.toggleDisplay as "none", [narrowQuery]: "none" },
		justifyContent: "center",
		paddingBlockStart: space.md,
	},
	railToggleShown: { display: { default: "flex", [narrowQuery]: "none" } },
	railBody: { display: "flex", flexGrow: 1, minHeight: 0, minWidth: 0 },
	sidebar: {
		gridArea: { default: "sidebar", [narrowQuery]: "auto" },
		boxSizing: "border-box",
		display: {
			default: shellVars.sidebarDisplay as "flex",
			[stylex.when.ancestor(":has([data-frame-alone])", frameHost)]: "none",
			[narrowQuery]: { default: "none", ":popover-open": "flex" },
		},
		flexDirection: "column",
		flexShrink: 0,
		position: { default: "relative", [narrowQuery]: "fixed" },
		// above the page beside it, so the resize edge, which overhangs the page, takes the pointer
		zIndex: { default: 1, [narrowQuery]: "auto" },
		insetBlock: { default: "auto", [narrowQuery]: 0 },
		insetInlineStart: { default: "auto", [narrowQuery]: 0 },
		insetInlineEnd: "auto",
		// a kept width gives way on a smaller frame, so the page keeps its room, and comes back on a wider one
		width: {
			default: `min(${shellVars.sidebar}, max(200px, 40cqi))`,
			[narrowQuery]: "min(320px, 86vw)",
		},
		height: "100%",
		maxHeight: "none",
		margin: 0,
		padding: 0,
		overflow: "visible",
		borderWidth: 0,
		borderInlineEndWidth: { default: 0, [narrowQuery]: 1 },
		borderInlineEndStyle: "solid",
		borderInlineEndColor: color.line,
		backgroundColor: { default: "transparent", [narrowQuery]: color.panel },
		color: "inherit",
		outline: "none",
		boxShadow: { default: "none", [narrowQuery]: elevation.menu },
		// none on wide frames: a translate makes a stacking context, and the page would cover the edge
		// off the start edge: the left, or the right in a right-to-left app
		"--drawer-out": { default: "-100%", ":dir(rtl)": "100%" },
		translate: {
			default: "none",
			[narrowQuery]: {
				default: "var(--drawer-out) 0",
				":popover-open": { default: "0 0", "@starting-style": "var(--drawer-out) 0" },
			},
		},
		// slides in like a drawer, out a little faster; with reduced motion it fades in where it is
		opacity: {
			default: 1,
			"@media (prefers-reduced-motion: reduce)": {
				default: 1,
				":popover-open": { default: 1, "@starting-style": 0 },
			},
		},
		transitionProperty: {
			default: "translate, display, overlay",
			"@media (prefers-reduced-motion: reduce)": "opacity, display, overlay",
		},
		transitionDuration: {
			default: motion.slow,
			":popover-open": {
				default: motion.drawer,
				"@media (prefers-reduced-motion: reduce)": motion.enter,
			},
			"@media (prefers-reduced-motion: reduce)": "0s",
		},
		transitionTimingFunction: {
			default: motion.easeDrawer,
			"@media (prefers-reduced-motion: reduce)": motion.easeOut,
		},
		transitionBehavior: "allow-discrete",
		"::backdrop": { backgroundColor: color.scrim },
	},
	sidebarCollapsed: {
		display: { default: "none", [narrowQuery]: { default: "none", ":popover-open": "flex" } },
	},
	sidebarHeader: {
		display: "flex",
		flexShrink: 0,
		alignItems: "center",
		gap: space.xs,
		paddingInline: space.md,
		paddingBlockStart: space.md,
		paddingBlockEnd: space.xs,
	},
	sidebarHeaderContent: { flexGrow: 1, minWidth: 0 },
	sidebarBody: {
		display: "flex",
		flexDirection: "column",
		flexGrow: 1,
		minHeight: 0,
		overflowY: "auto",
		overscrollBehavior: "contain",
	},
	toggle: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		flexShrink: 0,
		// an icon button: square at the control height
		width: density.control,
		height: density.control,
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		color: {
			default: color.muted,
			"@media (hover: hover) and (pointer: fine)": { default: color.muted, ":hover": color.fg },
		},
		fontSize: font.base,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		transform: { default: "none", ":active": `scale(${motion.press})` },
		transitionProperty: "transform",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
	},
	resizer: {
		position: "absolute",
		top: 0,
		bottom: 0,
		width: 9,
		zIndex: 1,
		display: { default: "block", [narrowQuery]: "none" },
		cursor: "col-resize",
		touchAction: "none",
		outline: { default: "none", ":focus": "2px solid transparent" },
		backgroundImage: {
			default: "none",
			":hover": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": `linear-gradient(${color.lineStrong}, ${color.lineStrong})`,
			},
			":focus-visible": `linear-gradient(${color.focusRing}, ${color.focusRing})`,
		},
		backgroundSize: "2px 100%",
		backgroundPosition: "center",
		backgroundRepeat: "no-repeat",
	},
	resizerEnd: { insetInlineEnd: -5 },
	resizerStart: { insetInlineStart: -5 },
	// tabs and main share one inset card
	center: {
		gridArea: "center",
		position: "relative",
		display: "flex",
		flexDirection: "column",
		minWidth: 0,
		minHeight: 0,
		marginBlock: { default: space.md, [narrowQuery]: 0 },
		marginInlineEnd: { default: space.md, [narrowQuery]: 0 },
		overflow: "hidden",
		borderRadius: { default: `calc(${corner.card} + 4px)`, [narrowQuery]: 0 },
		borderWidth: { default: 1, [narrowQuery]: 0 },
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
		boxShadow: { default: elevation.card, [narrowQuery]: "none" },
	},
	// the status bar sits right under the card
	centerAboveStatus: { marginBlockEnd: { default: space.sm, [narrowQuery]: 0 } },
	// no sidebar: the page draws its own navigation and its own card, so the shell draws none around it
	centerBare: {
		marginBlock: 0,
		marginInlineEnd: 0,
		borderRadius: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		boxShadow: "none",
	},
	tabs: {
		display: "flex",
		alignItems: "center",
		gap: space.xs,
		flexShrink: 0,
		minWidth: 0,
		paddingInlineStart: { default: 0, [narrowQuery]: space.sm },
		borderBottomWidth: stroke.hairline,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
		backgroundColor: color.raised,
		outline: "none",
	},
	tabsBody: { display: "flex", flexGrow: 1, minWidth: 0 },
	main: {
		position: "relative",
		display: "flex",
		flexDirection: "column",
		flexGrow: 1,
		minWidth: 0,
		minHeight: 0,
		outline: "none",
	},
	mainBody: { display: "flex", flexDirection: "column", flexGrow: 1, minHeight: 0 },
	// beside the page on a wide frame; floating over it on a medium one, so the page keeps its width;
	// a sheet from the bottom on a narrow one
	panel: {
		gridArea: { default: "panel", [overlayQuery]: "auto" },
		boxSizing: "border-box",
		position: { default: "relative", [mediumQuery]: "absolute", [narrowQuery]: "fixed" },
		insetBlockStart: { default: "auto", [mediumQuery]: 0, [narrowQuery]: "auto" },
		insetBlockEnd: { default: "auto", [mediumQuery]: 0, [narrowQuery]: 0 },
		insetInlineEnd: { default: "auto", [overlayQuery]: 0 },
		insetInlineStart: { default: "auto", [narrowQuery]: 0 },
		zIndex: { default: "auto", [overlayQuery]: 4 },
		display: "flex",
		flexDirection: "column",
		flexShrink: 0,
		width: {
			default: `min(${shellVars.panel}, max(300px, 34cqi))`,
			[mediumQuery]: `min(${shellVars.panel}, calc(100% - 48px))`,
			[narrowQuery]: "auto",
		},
		// a set height on a phone, so a chat inside can keep its composer at the bottom
		height: { default: "auto", [narrowQuery]: "88%" },
		marginBlock: { default: space.md, [narrowQuery]: 0 },
		marginInlineEnd: { default: space.md, [narrowQuery]: 0 },
		borderRadius: {
			default: `calc(${corner.modal} + 4px)`,
			[narrowQuery]: `calc(${corner.modal} + 4px) calc(${corner.modal} + 4px) 0 0`,
		},
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
		outline: "none",
		boxShadow: { default: elevation.card, [overlayQuery]: elevation.menu },
		// the sheet rises from the bottom, the overlay slides in from its edge
		translate: {
			default: "0 0",
			"@starting-style": { default: "0 0", [mediumQuery]: "24px 0", [narrowQuery]: "0 100%" },
		},
		opacity: { default: 1, "@starting-style": { default: 1, [mediumQuery]: 0 } },
		transitionProperty: "translate, opacity",
		transitionDuration: { default: motion.slow, "@media (prefers-reduced-motion: reduce)": "0s" },
		transitionTimingFunction: motion.easeDrawer,
	},
	panelAboveStatus: { marginBlockEnd: { default: space.sm, [overlayQuery]: 0 } },
	backdrop: {
		display: { default: "none", [narrowQuery]: "block" },
		position: "fixed",
		inset: 0,
		zIndex: 3,
		backgroundColor: color.scrim,
		opacity: { default: 1, "@starting-style": 0 },
		transitionProperty: "opacity",
		transitionDuration: motion.enter,
		transitionTimingFunction: motion.easeOut,
	},
	grabber: {
		display: { default: "none", [narrowQuery]: "block" },
		alignSelf: "center",
		flexShrink: 0,
		width: 36,
		height: 4,
		marginBlockStart: space.sm,
		borderRadius: corner.pill,
		backgroundColor: color.lineStrong,
	},
	panelHeader: {
		display: "flex",
		alignItems: "center",
		justifyContent: "flex-end",
		gap: space.sm,
		paddingInline: space.md,
		paddingTop: space.md,
	},
	// the sheet's name, shown on a phone where nothing else says what slid up
	panelTitle: {
		display: { default: "none", [narrowQuery]: "block" },
		flexGrow: 1,
		minWidth: 0,
		margin: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		color: color.fg,
		fontSize: font.base,
		fontWeight: weight.semibold,
	},
	panelBody: {
		display: "flex",
		flexDirection: "column",
		flexGrow: 1,
		minHeight: 0,
		overflowY: "auto",
		overscrollBehavior: "contain",
	},
	statusDrawer: {
		display: "flex",
		flexShrink: 0,
		alignItems: "center",
		minWidth: 0,
		paddingInline: space.md,
		paddingBlockStart: space.sm,
		paddingBlockEnd: `max(${space.sm}, ${safeArea.bottom})`,
		borderTopWidth: stroke.hairline,
		borderTopStyle: "solid",
		borderTopColor: color.line,
		color: color.muted,
		fontSize: font.xs,
		outline: "none",
	},
	status: {
		gridArea: "status",
		display: { default: "flex", [narrowQuery]: "none" },
		alignItems: "center",
		minWidth: 0,
		minHeight: 28,
		paddingInline: space.md,
		paddingBlockEnd: space.xs,
		color: color.muted,
		fontSize: font.xs,
		outline: "none",
	},
	icon: { width: 16, height: 16, fill: "none", stroke: "currentColor", strokeWidth: icon.stroke },
	// the sidebar's button draws the panel beside the page on a wide frame, and on a phone, where the
	// sidebar is a drawer over the page, the menu it opens
	wideGlyph: { display: { default: "block", [narrowQuery]: "none" } },
	// drawn on the icon set's 24 grid at 16px: its stroke scaled to read as the 16 grid's
	narrowGlyph: {
		display: { default: "none", [narrowQuery]: "block" },
		strokeWidth: `calc(${icon.stroke} * 1.5)`,
		strokeLinecap: "round",
	},
})

const SidebarIcon = <M>(h: Html.H<M>) => [
	h.svg
		.attrs({
			viewBox: "0 0 16 16",
			"aria-hidden": "true",
			"data-glyph": "panel",
			...sx(styles.icon, styles.wideGlyph),
		})
		.children(
			h.rect.attrs({ x: "1.75", y: "2.75", width: "12.5", height: "10.5", rx: "2" }),
			h.path.attrs({ d: "M6 3v10" }),
		),
	h.svg
		.attrs({
			viewBox: "0 0 24 24",
			"aria-hidden": "true",
			"data-glyph": "menu",
			...sx(styles.icon, styles.narrowGlyph),
		})
		.children(h.path.attrs({ d: iconPaths.menu })),
]

/**
 * The narrow frame's sidebar button, for a page that draws it in its own header (`headerToggle` on
 * the shell). It opens the drawer the browser's way, through `popovertarget`, so the shell hears it
 * like its own button. Hidden while the sidebar sits beside the page.
 *
 *   SidebarButton(h, { sidebarId: "chats-sidebar", label: "Show chats" })
 */
export const SidebarButton = <M>(
	h: Html.H<M>,
	options: { readonly sidebarId: string; readonly label: string },
) =>
	h.button
		.attrs({
			type: "button",
			popovertarget: options.sidebarId,
			"aria-label": options.label,
			title: options.label,
			...sx(styles.toggle, styles.headerToggle),
		})
		.children(SidebarIcon(h))

const ShowSidebarOwner = /* @__PURE__ */ Html.component({
	name: "ShowSidebarButton",
	model: Schema.Struct({}),
	message: Schema.Never,
	reads: { shell: { provider: ShellSidebarKey, optional: true } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const shell = h.reads.shell
		if (shell === undefined || !shell.offered) {
			return h.span.attrs({ hidden: "" })
		}
		const label = toggleLabelOf(shell.name, false)
		return h.button
			.attrs({
				type: "button",
				"aria-label": label,
				title: `${label} (⌘B)`,
				"aria-controls": shell.id,
				"aria-expanded": "false",
				// the frame hears the press (`HearFrameButtons`), as it does a `HelpButton`'s
				"data-shell-sidebar": "",
				...sx(styles.toggle, styles.pageToggle),
			})
			.children(SidebarIcon(h))
	},
})

/**
 * The hidden sidebar's button, for the start of a page's header row (`PageBar` draws it), in a
 * shell with `showSidebarAt: "page"`. It shows only while the sidebar is hidden on a wide frame,
 * and the shell around it brings it back when it is pressed, as it does for the rail's button.
 */
export const ShowSidebarButton = <M>(h: Html.H<M>) => ShowSidebarOwner(h, { key: "show-sidebar" })

const CloseIcon = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({ viewBox: "0 0 16 16", "aria-hidden": "true", ...sx(styles.icon) })
		.children(h.path.attrs({ d: "M4 4l8 8M12 4l-8 8" }))

const resize = (side: "sidebar" | "panel", width: number) =>
	side === "sidebar" ? { sidebar: clamp(side, width) } : { panel: clamp(side, width) }

/** A key the frame binds: Mod is Cmd on a Mac and Ctrl elsewhere; `whileTyping`, it answers in a text field too. */
export interface ShellPress {
	readonly key: string
	readonly mod?: boolean
	readonly shift: boolean
	readonly whileTyping?: boolean
}

/**
 * The frame's keys, as one table: each row's presses are what the frame binds, and its `keys` and
 * `label` are what an app's list of keys shows for them, so a key is not bound without being
 * listed. The sidebar's rows need a sidebar. ⌘B is not heard in a text field, where it is the
 * field's own (bold in an editor); ⌘\ is, so the sidebar has a key wherever focus is.
 */
export const SHELL_KEYS: ReadonlyArray<{
	readonly shortcut: typeof Shortcut.Type
	readonly label: ShellLabel
	/** as a list of keys writes them: "mod+b" */
	readonly keys: ReadonlyArray<string>
	readonly needsSidebar: boolean
	readonly presses: ReadonlyArray<ShellPress>
}> = [
	{
		shortcut: "sidebar",
		label: "appShell.showOrHideTheSidebar",
		keys: ["mod+b"],
		needsSidebar: true,
		presses: [
			{ key: "b", mod: true, shift: false },
			{ key: "B", mod: true, shift: false },
		],
	},
	{
		shortcut: "sidebar",
		label: "appShell.showOrHideTheSidebarFromAField",
		keys: ["mod+\\"],
		needsSidebar: true,
		presses: [{ key: "\\", mod: true, shift: false, whileTyping: true }],
	},
	{
		shortcut: "panel",
		label: "appShell.showOrHideTheSidePanel",
		keys: ["mod+."],
		needsSidebar: false,
		presses: [{ key: ".", mod: true, shift: false, whileTyping: true }],
	},
	{
		shortcut: "next-region",
		label: "appShell.moveToTheNextRegion",
		keys: ["F6"],
		needsSidebar: false,
		presses: [{ key: "F6", shift: false, whileTyping: true }],
	},
	{
		shortcut: "previous-region",
		label: "appShell.moveToThePreviousRegion",
		keys: ["shift+F6"],
		needsSidebar: false,
		presses: [{ key: "F6", shift: true, whileTyping: true }],
	},
]

/** The frame's bindings, read from `SHELL_KEYS`: with a sidebar, or without one. */
export const shellKeys = (sidebar: boolean) =>
	SHELL_KEYS.filter((row) => sidebar || !row.needsSidebar).flatMap((row) =>
		row.presses.map((press) => ({
			...press,
			message: ShellMessage.PressedShortcut({ shortcut: row.shortcut }),
		})),
	)

const frameId = (props: AppShellProps) =>
	`shell-frame-${(props.agentId ?? props.label ?? "shell").replaceAll(/\s+/gu, "-")}`
/** The sidebar's element id: the one given, or the frame's with "-sidebar", which a page's button can know too. */
const sidebarIdOf = (props: AppShellProps) => props.sidebarId ?? `${frameId(props)}-sidebar`
/** The sidebar's name, which its buttons say: "Show designs". */
const sidebarNameOf = (props: AppShellProps) => props.label ?? "Sidebar"
const toggleLabelOf = (name: string, shown: boolean) =>
	`${shown ? "Hide" : "Show"} ${name.toLowerCase()}`

/** Whether the sidebar is out of the way: a wide page's unless brought back, otherwise as kept. */
const collapsedOf = (props: AppShellProps, model: ShellModel) =>
	props.wide === undefined ? model.collapsed : model.summoned !== props.wide
/** The sidebar brought back on the wide page, or put aside again. */
const summon = (props: AppShellProps, model: ShellModel) => ({
	summoned: model.summoned === props.wide ? null : (props.wide ?? null),
})

const toggledSidebar = (
	$: { readonly model: ShellModel; readonly props: AppShellProps },
	collapsed: boolean,
) => saved($.props, { ...$.model, collapsed })

/** The shell without its layout storage; `AppShellComponent` provides it. */
const AppShellNoDeps = /* @__PURE__ */ Html.component({
	name: "AppShell",
	props: AppShellProps,
	model: ShellModel,
	message: ShellMessage,
	reads: { locale: localeSource, direction },
	events: AppShellEvents,
	slots: ["rail", "sidebar", "sidebarHeader", "tabs", "main", "panel", "status", "banner"],
}).make({
	init: ($) => {
		const model = {
			sidebar: clamp("sidebar", $.props.sidebarWidth ?? THEMED_SIDEBAR),
			panel: clamp("panel", $.props.panelWidth ?? 380),
			collapsed: $.props.collapsed === true,
			drawer: false,
			narrow: false,
			overlay: false,
			heard: $.props.storageKey === undefined,
		}
		// a server runs no Command, so the kept layout is read once the shell runs in a browser
		return $.props.storageKey === undefined
			? model
			: $.set(model).run(ReadLayout.make({ key: $.props.storageKey }))
	},
	subscriptions: ($) => [
		ShellAgent($),
		// a shell inside a host's frame hears its keys on its own element, so the host keeps them
		$.props.filled?.sidebar !== false && pageKeys(shellKeys(true)),
	],
	update: {
		RequestedToggleSidebar: ($) => {
			if ($.props.filled?.sidebar === false) {
				return $.model
			}
			if ($.model.narrow) {
				return $.evolve({ drawer: !$.model.drawer })
			}
			if ($.props.wide !== undefined) {
				return $.evolve(summon($.props, $.model))
			}
			const collapsed = !$.model.collapsed
			return $.evolve({ collapsed })
				.emit(AppShellEvents.RequestedToggleSidebar({ collapsed }))
				.run(...toggledSidebar($, collapsed))
		},
		// the button pressed disappears with what it hid, so focus moves to the one that brings it back
		ClickedSidebarToggle: ($, { place }) => {
			if ($.model.narrow) {
				return $.evolve({ drawer: !$.model.drawer })
			}
			const focusOther = HtmlCommand.focus(
				place === "sidebar" ? RailToggle : SidebarToggle,
				() => Component.noop,
			)
			if ($.props.wide !== undefined) {
				return $.evolve(summon($.props, $.model)).run(focusOther)
			}
			const collapsed = !$.model.collapsed
			return $.evolve({ collapsed })
				.emit(AppShellEvents.RequestedToggleSidebar({ collapsed }))
				.run(focusOther, ...toggledSidebar($, collapsed))
		},
		ToggledDrawer: ($, { open }) => $.evolve({ drawer: open && $.model.narrow }),
		ClickedSidebarLink: ($) => ($.model.drawer ? $.evolve({ drawer: false }) : $.model),
		MeasuredFrame: ($, { size }) => {
			const narrow = size === "narrow"
			return $.evolve({ narrow, overlay: size !== "wide", drawer: narrow && $.model.drawer })
		},
		DraggedResizer: ($, { side, width, done }) => {
			const next = $.evolve(resize(side, width))
			if (!done) {
				return next
			}
			const settled = clamp(side, width)
			return next
				.emit(
					side === "sidebar"
						? AppShellEvents.RequestedResizeSidebar({ width: settled })
						: AppShellEvents.RequestedResizePanel({ width: settled }),
				)
				.run(...saved($.props, { ...$.model, ...resize(side, width) }))
		},
		PressedResizerKey: ($, { side, key: pressed }) => {
			const key = inlineKey(pressed, $.reads.direction)
			const current = side === "sidebar" ? $.model.sidebar : $.model.panel
			// the panel sits on the end side: ArrowLeft widens it
			const grow = side === "sidebar" ? key === "ArrowRight" : key === "ArrowLeft"
			const shrink = side === "sidebar" ? key === "ArrowLeft" : key === "ArrowRight"
			const width = grow
				? current + STEP
				: shrink
					? current - STEP
					: key === "Home"
						? LIMITS[side].min
						: key === "End"
							? LIMITS[side].max
							: null
			if (width === null) {
				if (key === "Enter" && side === "sidebar" && !$.model.narrow) {
					// the edge goes with the sidebar, so focus moves to the button that brings it back
					return $.evolve({ collapsed: true })
						.emit(AppShellEvents.RequestedToggleSidebar({ collapsed: true }))
						.run(
							HtmlCommand.focus(RailToggle, () => Component.noop),
							...toggledSidebar($, true),
						)
				}
				return $.model
			}
			const settled = clamp(side, width)
			return $.evolve(resize(side, settled))
				.emit(
					side === "sidebar"
						? AppShellEvents.RequestedResizeSidebar({ width: settled })
						: AppShellEvents.RequestedResizePanel({ width: settled }),
				)
				.run(...saved($.props, { ...$.model, ...resize(side, settled) }))
		},
		ClickedClosePanel: ($) => $.emit(AppShellEvents.RequestedClosePanel()),
		ClickedPanelBackdrop: ($) => $.emit(AppShellEvents.RequestedClosePanel()),
		PressedPanelEscape: ($) =>
			$.model.overlay && $.props.panelOpen === true
				? $.emit(AppShellEvents.RequestedClosePanel())
				: $.model,
		PressedShortcut: ($, { shortcut }) => {
			switch (shortcut) {
				case "sidebar": {
					if ($.model.narrow) {
						return $.evolve({ drawer: !$.model.drawer })
					}
					if ($.props.wide !== undefined) {
						return $.evolve(summon($.props, $.model))
					}
					const collapsed = !$.model.collapsed
					return $.evolve({ collapsed })
						.emit(AppShellEvents.RequestedToggleSidebar({ collapsed }))
						.run(...toggledSidebar($, collapsed))
				}
				case "panel":
					return $.emit(AppShellEvents.RequestedTogglePanel())
				case "next-region":
				case "previous-region":
					return $.run(
						FocusRegion.make({ frame: frameId($.props), back: shortcut === "previous-region" }),
					)
			}
		},
		RequestedTogglePanel: ($) => $.emit(AppShellEvents.RequestedTogglePanel()),
		RestoredLayout: ($, { kept }) => {
			if (kept === null) {
				return $.evolve({ heard: true })
			}
			const collapsed = kept.collapsed
			const next = $.evolve({
				sidebar: clamp("sidebar", kept.sidebar),
				panel: clamp("panel", kept.panel),
				collapsed,
				heard: true,
			})
			return collapsed === $.model.collapsed
				? next
				: next.emit(AppShellEvents.RequestedToggleSidebar({ collapsed }))
		},
	},
	view: (h, model) => {
		const props = h.props
		const filled = props.filled ?? { rail: false, tabs: false, status: false }
		const hasSidebar = filled.sidebar !== false
		const page = [h.slots.banner, h.div.attrs(sx(styles.mainBody)).children(h.slots.main)]
		const label = sidebarNameOf(props)
		const sidebarId = sidebarIdOf(props)
		const collapsed = collapsedOf(props, model)
		const shown = model.narrow ? model.drawer : !collapsed
		const toggleLabel = toggleLabelOf(label, shown)
		// the page's header holds the hidden sidebar's button: nothing goes on top of the rail
		const onRail = props.showSidebarAt !== "page"
		const resizer = (side: "sidebar" | "panel", value: number, name: string, controls: string) =>
			h.div
				.attrs({
					role: "separator",
					tabindex: "0",
					"aria-orientation": "vertical",
					"aria-label": t(h, "appShell.resizeName", { name }),
					"aria-controls": controls,
					"aria-valuenow": String(value),
					"aria-valuemin": String(LIMITS[side].min),
					"aria-valuemax": String(LIMITS[side].max),
					...sx(styles.resizer, side === "sidebar" ? styles.resizerEnd : styles.resizerStart),
				})
				.on(
					"keydown",
					({ key }) =>
						["ArrowLeft", "ArrowRight", "Home", "End", "Enter"].includes(key)
							? ShellMessage.PressedResizerKey({ side, key })
							: undefined,
					{ preventDefault: true },
				)
				.onMount(Drag({ side }))
		const toggle = (place: "rail" | "sidebar") =>
			h.button
				.ref(place === "rail" ? RailToggle : SidebarToggle)
				.attrs({
					type: "button",
					"aria-label": toggleLabel,
					title: `${toggleLabel} (⌘B)`,
					"aria-controls": sidebarId,
					"aria-expanded": `${shown}`,
					...sx(styles.toggle),
				})
				.on("click", ShellMessage.ClickedSidebarToggle({ place }))
				.children(SidebarIcon(h))
		// a button that opens the narrow drawer from the tab strip, when the frame has one
		const tabsToggle = h.button
			.attrs({
				type: "button",
				popovertarget: sidebarId,
				"aria-label": t(h, "appShell.showLabel", { label: label.toLowerCase() }),
				title: t(h, "appShell.showLabel", { label: label.toLowerCase() }),
				...sx(styles.toggle, styles.headerToggle),
			})
			.children(SidebarIcon(h))
		const barTitle =
			props.title === undefined ? null : h.span.attrs(sx(styles.toggleTitle)).children(props.title)
		const panelId = h.id("panel")
		const statusInDrawer = model.narrow && hasSidebar && filled.status
		const statusRegion = (style: Style) =>
			h.section
				.attrs({
					"aria-label": props.statusLabel ?? t(h, "appShell.status"),
					"data-shell-region": "status",
					...sx(style),
				})
				.children(h.slots.status)
		const panelLabel = props.panelLabel ?? "Panel"
		const panelOpen = props.panelOpen === true
		// the collapsed sidebar's button goes on the rail when there is one, or in the page's header; a
		// phone's goes in the tab strip
		const ownBar = props.headerToggle === true || filled.tabs
		const toggleBarStyle = ownBar
			? collapsed
				? styles.toggleBarCollapsedNoBar
				: styles.toggleBarNoBar
			: onRail
				? collapsed && styles.toggleBarShown
				: styles.toggleBarRail
		return h.div
			.attrs({
				id: frameId(props),
				"data-shell-frame": "true",
				...sx(
					styles.frame,
					frameHost,
					model.heard &&
						layout.frame(
							// until someone sets a width, the theme's density says how wide the sidebar is
							props.sidebarWidth === undefined && model.sidebar === THEMED_SIDEBAR
								? themedSidebar
								: `${model.sidebar}px`,
							`${model.panel}px`,
							collapsed ? "none" : "flex",
							collapsed ? "flex" : "none",
						),
				),
			})
			.on("keydown", hasSidebar ? () => undefined : HtmlKeyboard.shortcuts(shellKeys(false)), {
				preventDefault: true,
			})
			.onMount(MeasureFrame({}))
			.children(
				h.div
					.attrs(sx(styles.inner))
					.onMount(HearFrameButtons({}))
					.children(
						!hasSidebar
							? null
							: filled.rail
								? !ownBar &&
									h.div
										.attrs(sx(styles.toggleBar, styles.toggleBarRail))
										.children(tabsToggle, barTitle)
								: h.div
										.attrs(sx(styles.toggleBar, toggleBarStyle))
										.children(toggle("rail"), barTitle),
						filled.rail &&
							h.div
								.attrs({ "data-shell-region": "rail", ...sx(styles.rail) })
								.children(
									hasSidebar &&
										onRail &&
										h.div
											.attrs(sx(styles.railToggle, collapsed && styles.railToggleShown))
											.children(toggle("rail")),
									h.div.attrs(sx(styles.railBody)).children(h.slots.rail),
								),
						hasSidebar &&
							h.aside
								.attrs({
									id: sidebarId,
									"aria-label": label,
									"data-shell-region": "sidebar",
									...sx(
										styles.sidebar,
										collapsed && styles.sidebarCollapsed,
										stylex.defaultMarker(),
									),
								})
								.popover("auto", model.narrow && model.drawer)
								.on("toggle", ({ open }) => ShellMessage.ToggledDrawer({ open }))
								.onMount(CloseOnLink({}))
								.children(
									props.sidebarToggle !== false &&
										h.div
											.attrs(sx(styles.sidebarHeader))
											.children(
												h.div
													.attrs(sx(styles.sidebarHeaderContent))
													.children(h.slots.sidebarHeader),
												toggle("sidebar"),
											),
									h.div.attrs(sx(styles.sidebarBody)).children(h.slots.sidebar),
									// a phone has no room for the status bar under the page: it sits at the drawer's foot
									statusInDrawer && statusRegion(styles.statusDrawer),
									!collapsed && resizer("sidebar", model.sidebar, label.toLowerCase(), sidebarId),
								),
						h.div
							.attrs(
								sx(
									styles.center,
									filled.status && styles.centerAboveStatus,
									!hasSidebar && styles.centerBare,
								),
							)
							.children(
								filled.tabs &&
									h.section
										.attrs({
											"aria-label": props.tabsLabel ?? t(h, "appShell.tabs"),
											"data-shell-region": "tabs",
											...sx(styles.tabs),
										})
										.children(
											props.headerToggle === true || !hasSidebar ? null : tabsToggle,
											h.div.attrs(sx(styles.tabsBody)).children(h.slots.tabs),
										),
								hasSidebar
									? h.main
											.attrs({
												"aria-label": props.mainLabel,
												"data-shell-region": "main",
												...sx(styles.main),
											})
											.children(...page)
									: // inside a host's frame the host has the main landmark, so the page is a named region
										h.div
											.attrs({
												role: "region",
												"aria-label": props.mainLabel ?? t(h, "appShell.page"),
												"data-shell-region": "main",
												...sx(styles.main),
											})
											.children(...page),
							),
						panelOpen &&
							h.div
								.key("backdrop")
								.attrs({ "aria-hidden": "true", ...sx(styles.backdrop) })
								.on("click", ShellMessage.ClickedPanelBackdrop()),
						panelOpen &&
							h.aside
								.key("panel")
								.attrs({
									id: panelId,
									"aria-label": panelLabel,
									tabindex: "-1",
									"data-shell-region": "panel",
									...sx(styles.panel, filled.status && styles.panelAboveStatus),
								})
								.on(
									"keydown",
									({ key }) =>
										key === "Escape" && model.overlay
											? ShellMessage.PressedPanelEscape()
											: undefined,
									{ preventDefault: true },
								)
								.onMount(FocusPanel({}))
								.children(
									h.span.attrs({ "aria-hidden": "true", ...sx(styles.grabber) }),
									resizer("panel", model.panel, panelLabel.toLowerCase(), panelId),
									props.panelHeader !== false &&
										h.div.attrs(sx(styles.panelHeader)).children(
											h.h2.attrs(sx(styles.panelTitle)).children(panelLabel),
											h.button
												.attrs({
													type: "button",
													"aria-label": t(h, "appShell.closePanellabel", {
														panelLabel: panelLabel.toLowerCase(),
													}),
													...sx(styles.toggle),
												})
												.on("click", ShellMessage.ClickedClosePanel())
												.children(CloseIcon(h)),
										),
									h.div.attrs(sx(styles.panelBody)).children(h.slots.panel),
								),
						filled.status && !statusInDrawer && statusRegion(styles.status),
					),
			)
	},
})

type AppShellEvent = typeof AppShellEvents.Type

/** What the shell tells its parent: a handler for the events it cares about, or one function for all of them. */
export type AppShellOnEmit<M> =
	| {
			readonly [T in AppShellEvent["_tag"]]?: (
				event: Extract<AppShellEvent, { readonly _tag: T }>,
			) => M | undefined
	  }
	| ((event: AppShellEvent) => M | undefined)

/** What a slot takes: anything `h.div.children` takes, components that need services included. */
export type AppShellSlot<M> = View.Input<M, unknown>

/** What a parent passes the shell. */
export interface AppShellOptions<M, S extends AppShellSlots<M> = AppShellSlots<M>> {
	/** Names the shell among others in the same view; needed only for more than one. */
	readonly key?: string
	/** The shell's props: its names, widths and whether the panel shows. */
	readonly props: Omit<AppShellProps, "filled">
	/** The parent's message for each event, by name or from one function. */
	readonly onEmit: AppShellOnEmit<M>
	/** What goes in each region. */
	readonly slots: S
}

export interface AppShellSlots<M> {
	/** The far-start column of places and the account: usually `WorkspaceRail`. A tab bar on phones. */
	readonly rail?: AppShellSlot<M>
	/** Content beside the built-in sidebar visibility button: a brand, a switcher. */
	readonly sidebarHeader?: AppShellSlot<M>
	/** Navigation and lists. */
	readonly sidebar?: AppShellSlot<M>
	/** Document tabs over the main area: usually `TabStrip`. */
	readonly tabs?: AppShellSlot<M>
	readonly main?: AppShellSlot<M>
	/** Details, an inspector, an assistant: shown while `panelOpen`. */
	readonly panel?: AppShellSlot<M>
	/** The bottom strip: sync state, counts, quick actions. Usually `StatusBar`. */
	readonly status?: AppShellSlot<M>
	/** A notice above the page, inside the main region. */
	readonly banner?: AppShellSlot<M>
}

const isFilled = (slot: unknown) => slot !== undefined && slot !== null && slot !== false

/** Shares the shell's sidebar with the pages inside it: what the shell's props and Model say, each update. */
const ShellSidebarOwner = /* @__PURE__ */ Component.define({
	name: "ShellSidebar",
	props: ShellSidebar,
	model: Schema.Struct({}),
	message: Schema.Never,
	shares: { key: ShellSidebarKey, value: ({ props }) => props, schema: ShellSidebar },
}).make({ init: () => ({}), update: ($) => $.model })

const sidebarOf = (props: AppShellProps, model: ShellModel): ShellSidebar => ({
	id: sidebarIdOf(props),
	name: sidebarNameOf(props),
	offered:
		props.showSidebarAt === "page" &&
		props.filled?.sidebar !== false &&
		!model.narrow &&
		collapsedOf(props, model),
})

/**
 * The component itself. Apps call `AppShell` below, which types the slots as `h.div.children` does;
 * this is for tests and scenes that name the component. It brings its own layout storage, and
 * shares its sidebar with the pages inside it.
 */
export const AppShellComponent = /* @__PURE__ */ AppShellNoDeps.pipe(
	Component.provide([
		{
			provider: ShellSidebarOwner,
			props: (props: AppShellProps, model: ShellModel) => sidebarOf(props, model),
		},
	]),
	Component.provide(Layer.mergeAll(ReadLayout.layer, SaveLayout.layer)),
)

/**
 * The app shell in a parent's view. Slots take what `h.div.children` takes: a union of routed pages
 * (`route._tag === "Team" ? TeamPage(...) : IssuePage(...)`, or a router's `match`), and pages that
 * need services, which surface in the parent's requirements as they would under a div. (Effect UI
 * infers a component's slots as one object, and a union of differently typed children inside one
 * slot can make that inference fail; this signature checks each slot on its own.)
 */
export const AppShell = <M, const S extends AppShellSlots<M>>(
	h: Html.H<M>,
	options: AppShellOptions<M, S>,
): View.Child<M, View.Requirements<S[keyof S]>> => {
	const onEmit = options.onEmit
	return mountShell(h, {
		...options,
		// a handler for each event the parent named; the rest go unheard
		onEmit:
			typeof onEmit === "function"
				? onEmit
				: (event: AppShellEvent) =>
						(onEmit[event._tag] as ((event: AppShellEvent) => M | undefined) | undefined)?.(event),
		props: {
			...options.props,
			filled: {
				rail: isFilled(options.slots.rail),
				tabs: isFilled(options.slots.tabs),
				status: isFilled(options.slots.status),
				sidebar: isFilled(options.slots.sidebar) || isFilled(options.slots.sidebarHeader),
			},
		},
	})
}

// The one place the slots' types are let go: the component checks them as one inferred object, the
// signature above checks each on its own, so the runtime value is the same.
const mountShell: (
	h: Html.H<any>,
	options: AppShellOptions<any> & { readonly props: AppShellProps },
) => any = AppShellComponent as any

// ---------------------------------------------------------------------------
// Status bar
// ---------------------------------------------------------------------------

const statusStyles = stylex.create({
	// in a phone's drawer the two sides stack when they don't fit
	bar: {
		display: "flex",
		flexWrap: { default: "nowrap", [narrowQuery]: "wrap" },
		alignItems: "center",
		justifyContent: "space-between",
		columnGap: space.lg,
		rowGap: space.xs,
		flexGrow: 1,
		minWidth: 0,
	},
	side: {
		display: "flex",
		flexWrap: { default: "nowrap", [narrowQuery]: "wrap" },
		alignItems: "center",
		gap: space.md,
		minWidth: 0,
	},
	end: { flexShrink: 0 },
	// the shortcut list is for a keyboard: a phone has none, as KeyHints knows
	keyboardOnly: { display: { default: null, "@media (pointer: coarse)": "none" } },
	item: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		minWidth: 0,
		// a finger's height in a phone's drawer
		height: { default: 22, [narrowQuery]: density.control },
		paddingInline: space.xs,
		borderWidth: 0,
		borderRadius: `calc(${corner.control} - 2px)`,
		backgroundColor: "transparent",
		color: "inherit",
		fontFamily: "inherit",
		fontSize: font.xs,
		fontVariantNumeric: "tabular-nums",
		whiteSpace: "nowrap",
		textDecoration: "none",
	},
	action: {
		cursor: "pointer",
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		color: {
			default: "inherit",
			"@media (hover: hover) and (pointer: fine)": { default: "inherit", ":hover": color.fg },
		},
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		transform: { default: "none", ":active": `scale(${motion.press})` },
		transitionProperty: "transform, background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
	},
	dot: { width: 7, height: 7, flexShrink: 0, borderRadius: corner.pill },
	good: { backgroundColor: color.success },
	busy: { backgroundColor: color.warning },
	bad: { backgroundColor: color.danger },
	idle: { backgroundColor: color.faint },
})

/** The status bar's two ends: state on the start side, counts and quick actions on the end. */
export const StatusBar = <
	M,
	const S extends View.Input<M, unknown>,
	const E extends View.Input<M, unknown> = never,
>(
	h: Html.H<M>,
	options: { readonly start: S; readonly end?: E },
) =>
	h.div
		.attrs(sx(statusStyles.bar))
		.children(
			h.div.attrs(sx(statusStyles.side)).children(options.start),
			options.end !== undefined &&
				h.div.attrs(sx(statusStyles.side, statusStyles.end)).children(options.end),
		)

/** One fact in the status bar, with an optional colored dot: "● Production", "Synced 2 min ago". */
export const StatusItem = <M>(
	h: Html.H<M>,
	options: {
		readonly label: string
		readonly tone?: "good" | "busy" | "bad" | "idle"
		readonly title?: string
	},
) =>
	h.span.attrs({ title: options.title, ...sx(statusStyles.item) }).children(
		options.tone !== undefined &&
			h.span.attrs({
				"aria-hidden": "true",
				...sx(statusStyles.dot, statusStyles[options.tone]),
			}),
		options.label,
	)

/** A quick action in the status bar: a small text button. */
export const StatusAction = <M>(
	h: Html.H<M>,
	options: { readonly label: string; readonly title?: string },
) =>
	h.button
		.attrs({ type: "button", title: options.title, ...sx(statusStyles.item, statusStyles.action) })
		.children(options.label)

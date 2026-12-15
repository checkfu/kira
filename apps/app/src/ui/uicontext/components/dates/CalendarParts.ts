import { Command, Component, Mount } from "effect/ui"
import * as stylex from "@stylexjs/stylex"
import { DateTime, Effect, Schema, Stream } from "effect"
import { color, font, motion, corner, elevation, space } from "../tokens.stylex.ts"
import type { Style } from "../Sx.ts"
import type { IsoDate } from "./DateMath.ts"

// What the date pickers share: the popover that holds a calendar (a dropdown on a wide screen, a
// sheet from the bottom on a phone), its anchoring to the field, focus on open, and the month
// grid's look. The grids themselves are the kit's headless Calendar and RangeCalendar.

/** The kit's calendars speak DateTime at midnight UTC; the inputs speak ISO days. */
export const toCalendarDay = (iso: IsoDate) => DateTime.makeUnsafe(`${iso}T00:00:00Z`)
export const fromCalendarDay = (day: DateTime.DateTime): IsoDate => DateTime.formatIsoDateUtc(day)

const phone = "@media (max-width: 640px)"

export const pickerStyles = stylex.create({
	popover: {
		boxSizing: "border-box",
		margin: 0,
		padding: 0,
		inset: "auto",
		top: { default: "anchor(bottom)", [phone]: "auto" },
		bottom: { default: "auto", [phone]: 0 },
		insetInlineStart: { default: "anchor(start)", [phone]: 0 },
		insetInlineEnd: { default: "auto", [phone]: 0 },
		marginTop: { default: space.xs, [phone]: 0 },
		positionTryFallbacks: "flip-block, flip-inline",
		inlineSize: { default: "max-content", [phone]: "100%" },
		maxInlineSize: { default: "calc(100vw - 16px)", [phone]: "100%" },
		maxBlockSize: { default: "min(80vh, 640px)", [phone]: "88dvh" },
		overflow: "auto",
		overscrollBehavior: "contain",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: { default: corner.popover, [phone]: `${corner.modal} ${corner.modal} 0 0` },
		backgroundColor: color.overlay,
		color: color.fg,
		boxShadow: elevation.menu,
		fontSize: font.base,
		// a dropdown grows from the field; a sheet rises from the bottom edge
		transformOrigin: { default: "top left", ":dir(rtl)": "top right" },
		opacity: { default: 0, ":popover-open": { default: 1, "@starting-style": 0 } },
		transform: {
			default: `scale(${motion.pop})`,
			[phone]: "translateY(100%)",
			":popover-open": {
				default: "none",
				[phone]: "none",
				"@starting-style": { default: `scale(${motion.pop})`, [phone]: "translateY(100%)" },
			},
		},
		transitionProperty: "opacity, transform, display, overlay",
		transitionDuration: {
			default: motion.exit,
			":popover-open": { default: motion.enter, [phone]: motion.drawer },
		},
		transitionTimingFunction: { default: motion.easeOut, [phone]: motion.easeDrawer },
		transitionBehavior: "allow-discrete",
	},
	sheetHeader: {
		display: { default: "none", [phone]: "flex" },
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.md,
		paddingBlock: space.md,
		paddingInline: space.xl,
		borderBottomWidth: 1,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
		position: "sticky",
		top: 0,
		backgroundColor: color.overlay,
		zIndex: 1,
	},
	sheetTitle: { margin: 0, fontSize: font.lg, fontWeight: 600 },
	body: {
		display: "grid",
		gap: space.md,
		padding: { default: space.md, [phone]: space.xl },
		paddingBottom: { default: space.md, [phone]: `max(${space.xl}, env(safe-area-inset-bottom))` },
	},
	// the calendar
	calendar: {
		display: "grid",
		gap: space.sm,
		outline: "none",
		justifyItems: { default: "start", [phone]: "stretch" },
	},
	header: { display: "flex", alignItems: "center", gap: space.xxs, inlineSize: "100%" },
	title: {
		flexGrow: 1,
		margin: 0,
		paddingInline: space.sm,
		fontSize: font.sm,
		fontWeight: 600,
		textAlign: "center",
	},
	jump: { display: "flex", alignItems: "center", gap: space.xxs, flexGrow: 1, minInlineSize: 0 },
	jumpSelect: {
		appearance: "none",
		blockSize: { default: 32, "@media (pointer: coarse)": 40 },
		paddingInlineStart: space.sm,
		paddingInlineEnd: 22,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		backgroundImage: `linear-gradient(45deg, transparent calc(50% - .75px), ${color.muted} calc(50% - .75px), ${color.muted} calc(50% + .75px), transparent calc(50% + .75px)), linear-gradient(-45deg, transparent calc(50% - .75px), ${color.muted} calc(50% - .75px), ${color.muted} calc(50% + .75px), transparent calc(50% + .75px))`,
		backgroundRepeat: "no-repeat",
		backgroundPosition: {
			default: "right 12px center, right 8px center",
			":dir(rtl)": "left 8px center, left 12px center",
		},
		backgroundSize: "4px 4px",
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.sm,
		fontWeight: 600,
		fontVariantNumeric: "tabular-nums",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	nav: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		inlineSize: { default: 32, "@media (pointer: coarse)": 40 },
		blockSize: { default: 32, "@media (pointer: coarse)": 40 },
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover:not(:disabled)": color.hover,
			},
		},
		color: { default: color.muted, ":disabled": color.faint },
		cursor: { default: "pointer", ":disabled": "not-allowed" },
		opacity: { default: 1, ":disabled": 0.4 },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		transform: { default: null, ":active:not(:disabled)": `scale(${motion.press})` },
		transitionProperty: "transform, background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
	},
	// a chevron that points the reading direction's way
	flip: { transform: { default: null, ":dir(rtl)": "scaleX(-1)" } },
	grid: {
		borderCollapse: "collapse",
		borderSpacing: 0,
		inlineSize: { default: "auto", [phone]: "100%" },
		tableLayout: "fixed",
	},
	weekday: {
		blockSize: 28,
		padding: 0,
		color: color.faint,
		fontSize: font.xs,
		fontWeight: 500,
		textAlign: "center",
	},
	cell: { padding: 0, textAlign: "center" },
	day: {
		position: "relative",
		display: "inline-grid",
		placeItems: "center",
		inlineSize: { default: 36, "@media (pointer: coarse)": 44, [phone]: "100%" },
		minInlineSize: { default: 36, "@media (pointer: coarse)": 40 },
		blockSize: { default: 36, "@media (pointer: coarse)": 44 },
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover:not(:disabled, [aria-disabled], [data-selected])": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": color.hover,
			},
			":is([data-selected])": color.accent,
		},
		color: {
			default: color.fg,
			":is([data-outside-month])": color.faint,
			":is([data-unavailable], :disabled)": color.faint,
			":is([data-selected])": color.accentFg,
		},
		fontFamily: "inherit",
		fontSize: font.sm,
		fontVariantNumeric: "tabular-nums",
		fontWeight: { default: 400, ":is([data-today])": 600 },
		textDecorationLine: { default: "none", ":is([data-unavailable])": "line-through" },
		textDecorationColor: color.faint,
		cursor: { default: "pointer", ":is(:disabled, [aria-disabled])": "not-allowed" },
		opacity: { default: 1, ":disabled": 0.45 },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: { default: 0, ":focus-visible": 1 },
		// keyboard moves through days a hundred times a day: no motion, only a press on a pointer
		transform: {
			default: null,
			":active:not(:disabled, [aria-disabled])": `scale(${motion.press})`,
		},
		transitionProperty: "transform",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
	},
	// a range: a band from the first day to the last, the ends solid
	rangeDay: {
		borderRadius: {
			default: corner.control,
			":is([data-in-range])": 0,
			":is([data-range-start])": `${corner.control} 0 0 ${corner.control}`,
			":is([data-range-end])": `0 ${corner.control} ${corner.control} 0`,
			":is([data-range-start][data-range-end])": corner.control,
		},
		backgroundColor: {
			default: "transparent",
			":hover:not(:disabled, [aria-disabled], [data-range-start], [data-range-end])": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": color.hover,
			},
			":is([data-in-range])": color.selected,
			":is([data-range-start], [data-range-end])": color.accent,
		},
		color: {
			default: color.fg,
			":is([data-outside-month])": color.faint,
			":is([data-unavailable], :disabled)": color.faint,
			":is([data-in-range])": color.fg,
			":is([data-range-start], [data-range-end])": color.accentFg,
		},
	},
	rangeDayRtl: {
		borderRadius: {
			default: corner.control,
			":is([data-in-range])": 0,
			":is([data-range-start])": `0 ${corner.control} ${corner.control} 0`,
			":is([data-range-end])": `${corner.control} 0 0 ${corner.control}`,
			":is([data-range-start][data-range-end])": corner.control,
		},
	},
	// a copy of a day another month shows: kept for the grid's shape, out of the way
	copy: { visibility: "hidden" },
	natural: {
		boxSizing: "border-box",
		inlineSize: "100%",
		blockSize: { default: 32, "@media (pointer: coarse)": 40 },
		paddingInline: space.md,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: { default: color.line, ":focus-visible": color.fg },
		borderRadius: corner.control,
		backgroundColor: color.raised,
		color: color.fg,
		fontFamily: "inherit",
		fontSize: { default: font.sm, "@media (pointer: coarse)": "1rem" },
		outline: "none",
		"::placeholder": { color: color.faint },
	},
	naturalHint: {
		margin: 0,
		minBlockSize: 16,
		fontSize: font.xs,
		color: color.muted,
		fontVariantNumeric: "tabular-nums",
	},
	naturalWrong: { color: color.danger },
	footer: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.md,
		paddingTop: space.sm,
		borderTopWidth: 1,
		borderTopStyle: "solid",
		borderTopColor: color.line,
		fontSize: font.sm,
		color: color.muted,
	},
	text: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		blockSize: { default: 28, "@media (pointer: coarse)": 40 },
		paddingInline: space.md,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover:not(:disabled)": color.hover,
			},
		},
		color: { default: color.fg, ":disabled": color.faint },
		fontFamily: "inherit",
		fontSize: font.sm,
		fontWeight: 500,
		cursor: { default: "pointer", ":disabled": "not-allowed" },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		transform: { default: null, ":active:not(:disabled)": `scale(${motion.press})` },
		transitionProperty: "transform, background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
	},
	// a footer button that takes something away, such as Clear: muted beside the others
	quiet: { color: { default: color.muted, ":hover": color.fg } },
	primary: {
		backgroundColor: {
			default: color.accent,
			":hover:not(:disabled)": `color-mix(in srgb, ${color.accent} 86%, ${color.app})`,
		},
		color: color.accentFg,
	},
	trigger: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		inlineSize: { default: 28, "@media (pointer: coarse)": 40 },
		blockSize: { default: 28, "@media (pointer: coarse)": 40 },
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			":hover:not(:disabled)": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": color.hover,
			},
			":is([aria-expanded=true])": color.selected,
		},
		color: { default: color.muted, ":disabled": color.faint },
		cursor: { default: "pointer", ":disabled": "not-allowed" },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: -2,
		transform: { default: null, ":active:not(:disabled)": `scale(${motion.press})` },
		transitionProperty: "transform, background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
	},
})

// Conditions inside a pseudo-element compile, but StyleX's types don't take them yet, so these two
// sit in their own group, typed as plain styles.
const pseudo = stylex.create({
	backdrop: {
		"::backdrop": {
			backgroundColor: { default: "transparent", [phone]: "rgb(0 0 0 / 0.4)" },
		},
	},
	today: {
		// today's mark: a dot under the number
		"::after": {
			content: "''",
			position: "absolute",
			insetInlineStart: "50%",
			bottom: 5,
			inlineSize: 4,
			blockSize: 4,
			marginInlineStart: -2,
			borderRadius: corner.pill,
			backgroundColor: {
				default: "transparent",
				":is([data-today]:not([data-selected]))": color.info,
				":is([data-today][data-selected])": color.accentFg,
			},
		},
	},
})
/** The dimmed page behind the phone sheet. */
export const sheetBackdrop = pseudo.backdrop as unknown as Style
/** Today's dot under a day's number. */
export const todayMark = pseudo.today as unknown as Style

/**
 * Anchors a popover to the field with `data-field-control` set to `field`. CSS anchor positioning
 * places it where supported; elsewhere it's measured below the field each time it opens. Focus
 * moves in with `focusInto`, once the open state has rendered.
 */
export const AnchorToField = Mount.makeStream(
	"DatePicker.AnchorToField",
	{ args: { field: Schema.String } },
	(node: HTMLElement, args) =>
		Stream.callback<never>(() =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const field = document.querySelector<HTMLElement>(
						`[data-field-control="${CSS.escape(args.field)}"]`,
					)
					const name = `--field-${args.field.replaceAll(/[^a-zA-Z0-9_-]/gu, "-")}`
					const anchored = field !== null && CSS.supports("anchor-name: --a")
					if (anchored) {
						field.style.setProperty("anchor-name", name)
						node.style.setProperty("position-anchor", name)
					}
					const toggled = (event: Event) => {
						if ((event as ToggleEvent).newState !== "open") {
							return
						}
						if (!anchored && field !== null && !matchMedia("(max-width: 640px)").matches) {
							const rect = field.getBoundingClientRect()
							node.style.setProperty("position", "fixed")
							node.style.setProperty("inset", "auto")
							node.style.setProperty("top", `${rect.bottom + 4}px`)
							node.style.setProperty("left", `${rect.left}px`)
						}
					}
					node.addEventListener("toggle", toggled)
					return () => {
						node.removeEventListener("toggle", toggled)
						if (anchored) {
							field.style.removeProperty("anchor-name")
						}
					}
				}),
				(cleanup) => Effect.sync(cleanup),
			),
		),
)

/** AnchorToField, as a mount that sends no message. */
export const anchorToField = (field: string) =>
	AnchorToField({ field }).pipe(Mount.map(() => Component.noop))

/** The calendar icon a picker's button shows. */
export const calendarIconPath =
	"M5 2.5v2M11 2.5v2M2.75 6.5h10.5M3.75 3.5h8.5a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-8.5a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z"
export const chevronPath = { previous: "M10 3.5 5.5 8l4.5 4.5", next: "M6 3.5 10.5 8 6 12.5" }

/** Focuses the element with this id, such as a field inside a child component. */
const FocusById = Command.make("DatePicker/FocusById", { args: { id: Schema.String } }, ({ id }) =>
	Effect.sync(() => {
		document.getElementById(id)?.focus()
	}),
)
export const focusById = (id: string) => FocusById.make({ id }).pipe(Command.asNoop)

/**
 * Gives focus back to a picker's own control, the one with `data-field-control` set to `field`:
 * a trigger look's button, or the first control of a field. Run when its popover closes from a
 * button inside it, so the person is where they opened it from.
 */
const FocusControl = Command.make(
	"DatePicker/FocusControl",
	{ args: { field: Schema.String } },
	({ field }) =>
		Effect.sync(() => {
			const control = document.querySelector<HTMLElement>(
				`[data-field-control="${CSS.escape(field)}"]`,
			)
			const target =
				control?.matches("button, input, [tabindex]") === true
					? control
					: control?.querySelector<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])')
			target?.focus({ preventScroll: true })
		}),
)
export const focusControl = (field: string) => FocusControl.make({ field }).pipe(Command.asNoop)

/**
 * Moves focus into the popover with this id: to `[data-autofocus]`, else the calendar's focusable
 * day. Run from the update that opens it, so it lands on the day that render drew, not one the
 * render is about to replace.
 */
const FocusInto = Command.make("DatePicker/FocusInto", { args: { id: Schema.String } }, ({ id }) =>
	Effect.sync(() => {
		const node = document.getElementById(id)
		const target =
			node?.querySelector<HTMLElement>("[data-autofocus]") ??
			node?.querySelector<HTMLElement>('[role="grid"] button[tabindex="0"]')
		target?.focus({ preventScroll: true })
	}),
)
export const focusInto = (id: string) => FocusInto.make({ id }).pipe(Command.asNoop)

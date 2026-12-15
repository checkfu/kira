import { Component, Mount, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import * as Agent from "./agent/Agent.ts"
import { sx, visuallyHidden } from "./Sx.ts"
import {
	color,
	corner,
	density,
	font,
	motion,
	space,
	stroke,
	weight,
	state,
} from "./tokens.stylex.ts"
import { AgentAvatar } from "./AgentEditor.ts"
import type { StepPickerEvent, StepPickerEventKind } from "./domain/StepCatalog.ts"
import { StepPickerApp } from "./domain/StepCatalog.ts"
import { SkeletonList } from "./Skeleton.ts"
import { iconStroke } from "./IconStroke.ts"
import { countLabel, labels, localeSource } from "./Locale.ts"
import { stepPickerLabels } from "./locale/en/stepPicker.ts"

const english = stepPickerLabels
const { t } = labels(english)
type LabelKey = keyof typeof english

// Step Picker: what a workflow step does, chosen from a catalog. Search apps and what they do
// ("send email" finds every app that sends one), browse by category, or open an app and pick its
// trigger, action or search. The product's own steps (filter, paths, delay, formatter) sit in the
// same catalog as built-in tools. Something the workspace doesn't allow stays listed, with why.
//
// The search box keeps focus: the arrow keys move through the results, Enter opens an app or picks
// an event, Escape clears the search, goes back to all apps, then asks to close.

export { StepPickerApp, StepPickerEvent, StepPickerEventKind } from "./domain/StepCatalog.ts"

export const StepPickerProps = /* @__PURE__ */ Schema.Struct({
	/** every app and built-in tool the workspace offers */
	apps: Schema.Array(StepPickerApp),
	/** a trigger starts the workflow; any later step is an action or a search */
	for: Schema.Literals(["trigger", "action"]),
	/** apps used recently, by id, newest first; shown above the catalog */
	recent: Schema.optional(Schema.Array(Schema.String)),
	/** `loading` shows placeholder rows while the catalog loads */
	status: Schema.optional(Schema.Literals(["loading", "ready"])),
	/** move focus to the search box when it appears, as when a step was just added */
	autoFocus: Schema.optional(Schema.Boolean),
	/** the search box's label; "Search apps" by default */
	label: Schema.optional(Schema.String),
	/** the id agents know this picker by; `step-picker` by default */
	agentId: Schema.optional(Schema.String),
})
export type StepPickerProps = typeof StepPickerProps.Type

const StepPickerModel = /* @__PURE__ */ Schema.Struct({
	query: Schema.String,
	category: Schema.NullOr(Schema.String),
	/** the app whose events are open */
	app: Schema.NullOr(Schema.String),
	/** the highlighted result, by key */
	active: Schema.NullOr(Schema.String),
})
type StepPickerModel = typeof StepPickerModel.Type

const StepPickerMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	UpdatedQuery: { query: Schema.String },
	ClickedCategory: { category: Schema.NullOr(Schema.String) },
	ClickedApp: { app: Schema.String },
	ClickedBack: {},
	ClickedEvent: { app: Schema.String, event: Schema.String },
	PressedKey: { key: Schema.String },
	HoveredOption: { key: Schema.String },
})
type StepPickerMessage = typeof StepPickerMessage.Type

export const StepPickerEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** the person chose what the step does */
	RequestedChange: { app: Schema.String, event: Schema.String },
	/** Escape with nothing left to clear: close the picker */
	RequestedClose: {},
})

/** One row of results: an app to open, or an event to pick. */
interface Option {
	readonly key: string
	readonly app: StepPickerApp
	readonly event?: StepPickerEvent | undefined
	readonly disabled?: string | undefined
}
interface Group {
	readonly label: string
	/** what the heading says, when the app words it */
	readonly title?: LabelKey | undefined
	readonly options: ReadonlyArray<Option>
}

const kindWords: Record<StepPickerEventKind, string> = {
	trigger: "Triggers",
	action: "Actions",
	search: "Searches",
}
const eligible = (p: StepPickerProps, e: StepPickerEvent) =>
	p.for === "trigger" ? e.kind === "trigger" : e.kind !== "trigger"
const eventsOf = (p: StepPickerProps, app: StepPickerApp) =>
	app.events.filter((e) => eligible(p, e))
const offered = (p: StepPickerProps) => p.apps.filter((a) => eventsOf(p, a).length > 0)
const norm = (text: string) => text.toLowerCase().normalize("NFKD").replaceAll(/\p{M}/gu, "")
const matches = (query: string, ...texts: ReadonlyArray<string | undefined>) => {
	const words = norm(query)
		.split(/\s+/u)
		.filter((w) => w !== "")
	const hay = norm(texts.filter((t) => t !== undefined).join(" "))
	return words.every((w) => hay.includes(w))
}
const appOption = (app: StepPickerApp): Option => ({
	key: `app:${app.id}`,
	app,
	disabled: app.disabled,
})
const eventOption = (app: StepPickerApp, event: StepPickerEvent): Option => ({
	key: `event:${app.id}:${event.id}`,
	app,
	event,
	disabled: app.disabled ?? event.disabled,
})
const BUILT_IN = "Built-in tools"
const categoriesOf = (p: StepPickerProps) => {
	const seen: Array<string> = []
	for (const app of offered(p)) {
		const c = app.builtIn === true ? BUILT_IN : app.category
		if (!seen.includes(c)) {
			seen.push(c)
		}
	}
	return [...seen.filter((c) => c === BUILT_IN), ...seen.filter((c) => c !== BUILT_IN)]
}
const categoryOf = (app: StepPickerApp) => (app.builtIn === true ? BUILT_IN : app.category)

/** What the list shows for the current search, category and open app, grouped. */
const groupsOf = (m: StepPickerModel, p: StepPickerProps): ReadonlyArray<Group> => {
	const apps = offered(p)
	const open = m.app === null ? undefined : apps.find((a) => a.id === m.app)
	if (open !== undefined) {
		const events = eventsOf(p, open).filter(
			(e) => m.query.trim() === "" || matches(m.query, e.label, e.description),
		)
		return (["trigger", "action", "search"] as const).flatMap((kind) => {
			const options = events.flatMap((e) => (e.kind === kind ? [eventOption(open, e)] : []))
			return options.length > 0 ? [{ label: kindWords[kind], options }] : []
		})
	}
	if (m.query.trim() !== "") {
		const found = apps.filter((a) => matches(m.query, a.name, a.description, a.category))
		const events = apps.flatMap((a) =>
			eventsOf(p, a)
				.filter((e) => matches(m.query, e.label, e.description, a.name))
				.map((e) => eventOption(a, e)),
		)
		const appGroup = {
			label: "Apps",
			title: "stepPicker.apps" as const,
			options: found.map(appOption),
		}
		const eventGroup = {
			label: p.for === "trigger" ? "Triggers" : "Actions",
			options: events.slice(0, 40),
		}
		// "send email" names an event: list the events first, so Enter picks it rather than opening the app
		const namesEvent =
			apps.some((a) => eventsOf(p, a).some((e) => matches(m.query, e.label))) &&
			!found.some((a) => matches(m.query, a.name))
		return (namesEvent ? [eventGroup, appGroup] : [appGroup, eventGroup]).filter(
			(g) => g.options.length > 0,
		)
	}
	const inCategory = m.category === null ? apps : apps.filter((a) => categoryOf(a) === m.category)
	const recent =
		m.category === null
			? (p.recent ?? []).flatMap((id) => apps.find((a) => a.id === id) ?? []).slice(0, 4)
			: []
	return [
		...(recent.length > 0
			? [
					{
						label: "Recently used",
						title: "stepPicker.recentlyUsed" as const,
						options: recent.map((a) => ({ ...appOption(a), key: `recent:${a.id}` })),
					},
				]
			: []),
		...categoriesOf(p)
			.filter((c) => m.category === null || c === m.category)
			.map((c) => ({
				label: c,
				options: inCategory.filter((a) => categoryOf(a) === c).map(appOption),
			}))
			.filter((g) => g.options.length > 0),
	]
}
const optionsOf = (m: StepPickerModel, p: StepPickerProps) =>
	groupsOf(m, p).flatMap((g) => g.options)
const enabledOf = (m: StepPickerModel, p: StepPickerProps) =>
	optionsOf(m, p).filter((o) => o.disabled === undefined)
/** The highlighted option: the one the person moved to, while it's still listed and enabled, or the first. */
const activeOf = (m: StepPickerModel, p: StepPickerProps) => {
	const enabled = enabledOf(m, p)
	return enabled.find((o) => o.key === m.active) ?? enabled[0]
}

/** Focuses the search box as the picker appears. */
const FocusSearch = /* @__PURE__ */ Mount.make(
	"StepPicker.FocusSearch",
	{ args: { focus: Schema.Boolean } },
	(node: HTMLInputElement, args) =>
		Effect.sync(() => {
			if (args.focus) {
				node.focus({ preventScroll: true })
			}
		}).pipe(Effect.as(Component.noop)),
)
const OptionRef = /* @__PURE__ */ Html.ref("StepPicker.option", "li")
const SearchRef = /* @__PURE__ */ Html.ref("StepPicker.search", "input")
const silent = () => Component.noop
const domId = (key: string) => key.replaceAll(/[^a-zA-Z0-9_-]/gu, "-")

/** Agents search, open an app, and pick an event by app and event id. */
const StepPickerAgent = Agent.contract({
	component: "StepPicker",
	message: StepPickerMessage,
	id: (props: StepPickerProps) => props.agentId ?? "step-picker",
	label: (_m: StepPickerModel, props: StepPickerProps) =>
		props.for === "trigger" ? "Choose a trigger" : "Choose an action",
	snapshot: {
		schema: Schema.Struct({
			for: Schema.String,
			query: Schema.String,
			app: Schema.NullOr(Schema.String),
			results: Schema.Array(Schema.String),
			more: Schema.Number,
		}),
		from: (m: StepPickerModel, p: StepPickerProps) => {
			const options = optionsOf(m, p).map((o) =>
				o.event === undefined
					? `app ${o.app.id}: ${o.app.name}${o.disabled === undefined ? "" : ` (unavailable: ${o.disabled})`}`
					: `event ${o.app.id}/${o.event.id}: ${o.event.label} in ${o.app.name}${o.disabled === undefined ? "" : ` (unavailable: ${o.disabled})`}`,
			)
			return {
				for: p.for,
				query: m.query,
				app: m.app,
				results: options.slice(0, 25),
				more: Math.max(0, options.length - 25),
			}
		},
	},
	choices: (_m: StepPickerModel, p: StepPickerProps) =>
		offered(p).flatMap((a) =>
			eventsOf(p, a).flatMap((e) =>
				a.disabled === undefined && e.disabled === undefined
					? [{ value: `${a.id}/${e.id}`, label: `${a.name}: ${e.label}` }]
					: [],
			),
		),
	actions: {
		UpdatedQuery: { description: "Search apps and what they do" },
		ClickedApp: {
			description: "Open an app by id to see its events",
			check: (_m, p, message: { readonly app: string }) => {
				const app = offered(p).find((a) => a.id === message.app)
				return app === undefined ? `${message.app} isn't offered here.` : app.disabled
			},
		},
		ClickedEvent: {
			description:
				"Pick what the step does, by app id and event id (see page_query choices, app/event)",
			check: (_m, p, message: { readonly app: string; readonly event: string }) => {
				const app = offered(p).find((a) => a.id === message.app)
				const event =
					app === undefined ? undefined : eventsOf(p, app).find((e) => e.id === message.event)
				if (app === undefined || event === undefined) {
					return `${message.app}/${message.event} isn't offered here.`
				}
				return app.disabled ?? event.disabled
			},
		},
		ClickedBack: { description: "Go back to all apps", enabled: (m) => m.app !== null },
	},
})

const coarse = "@media (pointer: coarse)"
const styles = stylex.create({
	wrap: {
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		minWidth: 0,
		minHeight: 0,
		color: color.fg,
		fontSize: font.base,
		containerType: "inline-size",
	},
	searchRow: { display: "flex", alignItems: "center", gap: space.sm, flexShrink: 0 },
	search: {
		position: "relative",
		display: "flex",
		alignItems: "center",
		flexGrow: 1,
		minWidth: 0,
		height: density.field,
		paddingInline: space.md,
		gap: space.sm,
		borderRadius: corner.control,
		borderWidth: stroke.control,
		borderStyle: "solid",
		borderColor: { default: color.controlLine, ":has(:focus-visible)": color.focusRing },
		backgroundColor: color.panel,
		transitionProperty: "border-color",
		transitionDuration: motion.fast,
		outline: {
			default: "none",
			":has(:focus-visible)": `${stroke.focus} solid ${color.focusRing}`,
		},
		outlineOffset: 0,
	},
	searchIcon: { flexShrink: 0, color: color.faint },
	input: {
		flexGrow: 1,
		minWidth: 0,
		height: "100%",
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		fontSize: { default: font.base, [coarse]: "1rem" },
		outline: "none",
		"::placeholder": { color: color.faint },
		"::-webkit-search-cancel-button": { display: "none" },
	},
	back: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		flexShrink: 0,
		height: { default: 36, [coarse]: 44 },
		paddingInline: space.md,
		borderRadius: corner.control,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: {
			default: color.panel,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.sm,
		fontWeight: weight.medium,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
	},
	chips: {
		flexShrink: 0,
		display: "flex",
		gap: space.xs,
		overflowX: "auto",
		scrollbarWidth: "none",
		paddingBottom: space.xxs,
		marginInline: `calc(-1 * ${space.xxs})`,
		paddingInline: space.xxs,
	},
	chip: {
		flexShrink: 0,
		height: { default: `calc(${density.control} - 6px)`, [coarse]: density.control },
		minWidth: { default: null, [coarse]: density.control },
		paddingInline: space.md,
		borderRadius: corner.pill,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.xs,
		fontWeight: weight.medium,
		whiteSpace: "nowrap",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
	},
	chipOn: {
		backgroundColor: {
			default: color.fg,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
		borderColor: color.fg,
		color: color.accentFg,
	},
	appHead: { display: "flex", alignItems: "center", gap: space.md, minWidth: 0, flexShrink: 0 },
	appHeadText: { display: "flex", flexDirection: "column", minWidth: 0 },
	appHeadName: { fontWeight: weight.semibold, fontSize: font.base },
	appHeadHint: { fontSize: font.sm, color: color.muted },
	list: {
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		margin: 0,
		padding: 0,
		listStyle: "none",
		minHeight: 0,
		overflowY: "auto",
		overscrollBehavior: "contain",
	},
	group: {
		display: "flex",
		flexDirection: "column",
		gap: space.xxs,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	groupLabel: {
		paddingInline: space.sm,
		paddingBottom: space.xxs,
		fontSize: font.xs,
		fontWeight: weight.medium,
		color: color.faint,
	},
	option: {
		display: "grid",
		gridTemplateColumns: "auto minmax(0, 1fr) auto",
		alignItems: "center",
		columnGap: space.md,
		minHeight: { default: `calc(${density.control} + 12px)`, [coarse]: 48 },
		paddingBlock: space.xs,
		paddingInline: space.sm,
		borderRadius: corner.control,
		cursor: "pointer",
		scrollMarginBlock: space.lg,
	},
	optionActive: {
		backgroundColor: color.hover,
		boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.line}`,
	},
	optionDisabled: { cursor: "not-allowed", opacity: state.disabled },
	optionText: { display: "flex", flexDirection: "column", minWidth: 0 },
	optionName: {
		fontWeight: weight.medium,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	optionHint: {
		fontSize: font.sm,
		color: color.muted,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	optionReason: { fontSize: font.sm, color: color.danger },
	meta: {
		fontSize: font.xs,
		color: color.faint,
		whiteSpace: "nowrap",
		fontVariantNumeric: "tabular-nums",
	},
	chevron: { color: color.faint },
	kindDot: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		width: 28,
		height: 28,
		borderRadius: corner.control,
		backgroundColor: color.selected,
		color: color.muted,
		fontSize: font.sm,
	},
	empty: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		paddingBlock: space.xl,
		paddingInline: space.sm,
		textAlign: "center",
	},
	emptyTitle: { margin: 0, fontWeight: weight.medium },
	emptyHint: { margin: 0, fontSize: font.sm, color: color.muted },
})

const kindGlyph: Record<StepPickerEventKind, string> = { trigger: "⚡", action: "→", search: "⌕" }

/**
 * Choose what a workflow step does: its app and its trigger, action or search.
 *
 *   StepPicker(h, { props: { apps, for: "action", recent: ["chat"] },
 *     onEmit: { RequestedChange: ({ app, event }) => Msg.PickedStep({ app, event }), RequestedClose: () => Msg.ClosedPicker() } })
 */
export const StepPicker = /* @__PURE__ */ Html.component({
	name: "StepPicker",
	props: StepPickerProps,
	model: StepPickerModel,
	message: StepPickerMessage,
	events: StepPickerEvents,
	reads: { locale: localeSource },
}).make({
	init: () => ({ query: "", category: null, app: null, active: null }),
	subscriptions: ($) => [StepPickerAgent($)],
	update: ($, message: StepPickerMessage) => {
		const p = $.props
		const openApp = (app: StepPickerApp) => {
			const events = eventsOf(p, app).filter((e) => e.disabled === undefined)
			// one thing to do: pick it, rather than show a list of one
			if (eventsOf(p, app).length === 1 && events.length === 1) {
				return $.emit(StepPickerEvents.RequestedChange({ app: app.id, event: events[0]!.id }))
			}
			return $.evolve({ app: app.id, query: "", active: null }).run(
				HtmlCommand.focus(SearchRef, silent),
			)
		}
		const choose = (o: Option | undefined) => {
			if (o === undefined || o.disabled !== undefined) {
				return $.model
			}
			return o.event === undefined
				? openApp(o.app)
				: $.emit(StepPickerEvents.RequestedChange({ app: o.app.id, event: o.event.id }))
		}
		const move = (by: number) => {
			const enabled = enabledOf($.model, p)
			if (enabled.length === 0) {
				return $.model
			}
			const at = enabled.findIndex((o) => o.key === activeOf($.model, p)?.key)
			const next = enabled[(Math.max(0, at) + by + enabled.length) % enabled.length]!
			return $.evolve({ active: next.key }).run(
				HtmlCommand.scrollIntoView(OptionRef.at(next.key), silent, { block: "nearest" }),
			)
		}
		switch (message._tag) {
			case "UpdatedQuery":
				return $.evolve({ query: message.query, active: null })
			case "ClickedCategory":
				return $.evolve({ category: message.category, active: null })
			case "ClickedApp": {
				const app = offered(p).find((a) => a.id === message.app)
				return app === undefined || app.disabled !== undefined ? $.model : openApp(app)
			}
			case "ClickedBack":
				return $.evolve({ app: null, query: "", active: null }).run(
					HtmlCommand.focus(SearchRef, silent),
				)
			case "ClickedEvent": {
				const app = offered(p).find((a) => a.id === message.app)
				const event =
					app === undefined ? undefined : eventsOf(p, app).find((e) => e.id === message.event)
				return app === undefined || event === undefined ? $.model : choose(eventOption(app, event))
			}
			case "HoveredOption":
				return $.evolve({ active: message.key })
			case "PressedKey":
				switch (message.key) {
					case "ArrowDown":
						return move(1)
					case "ArrowUp":
						return move(-1)
					case "Home":
						return $.evolve({ active: enabledOf($.model, p)[0]?.key ?? null })
					case "End":
						return $.evolve({ active: enabledOf($.model, p).at(-1)?.key ?? null })
					case "Enter":
						return choose(activeOf($.model, p))
					case "Backspace":
						return $.model.query === "" && $.model.app !== null
							? $.evolve({ app: null, active: null })
							: $.model
					case "Escape":
						if ($.model.query !== "") {
							return $.evolve({ query: "", active: null })
						}
						if ($.model.app !== null) {
							return $.evolve({ app: null, active: null })
						}
						return $.emit(StepPickerEvents.RequestedClose())
					default:
						return $.model
				}
		}
	},
	view: (h, model) => {
		const p = h.props
		const base = `step-picker-${p.agentId ?? p.for}`.replaceAll(/[^a-zA-Z0-9_-]/gu, "-")
		const listId = `${base}-results`
		if (p.status === "loading") {
			return h.div
				.attrs(sx(styles.wrap))
				.children(
					SkeletonList(h, { label: t(h, "stepPicker.loadingApps"), shape: "rows", count: 6 }),
				)
		}
		const groups = groupsOf(model, p)
		const active = activeOf(model, p)
		const open = model.app === null ? undefined : offered(p).find((a) => a.id === model.app)
		const count = groups.reduce((n, g) => n + g.options.length, 0)
		const optionId = (key: string) => `${base}-${domId(key)}`
		const announce =
			count === 0
				? "No results"
				: open !== undefined
					? `${open.name}: ${countLabel(h, count, "choice")}`
					: model.query.trim() === ""
						? ""
						: countLabel(h, count, "result")

		const optionView = (o: Option) => {
			const isActive = active?.key === o.key
			const event = o.event
			return h.li
				.key(o.key)
				.ref(OptionRef.at(o.key))
				.attrs({
					id: optionId(o.key),
					role: "option",
					"aria-selected": isActive ? "true" : "false",
					"aria-disabled": o.disabled === undefined ? undefined : "true",
					...sx(
						styles.option,
						isActive && styles.optionActive,
						o.disabled !== undefined && styles.optionDisabled,
					),
				})
				.on("pointermove", () =>
					isActive || o.disabled !== undefined
						? undefined
						: StepPickerMessage.HoveredOption({ key: o.key }),
				)
				.on("click", () =>
					event === undefined
						? StepPickerMessage.ClickedApp({ app: o.app.id })
						: StepPickerMessage.ClickedEvent({ app: o.app.id, event: event.id }),
				)
				.children(
					event === undefined || open === undefined
						? AgentAvatar(h, { id: o.app.id, name: o.app.name, picture: o.app.picture }, "md")
						: h.span
								.attrs({ "aria-hidden": "true", ...sx(styles.kindDot) })
								.children(kindGlyph[event.kind]),
					h.span
						.attrs(sx(styles.optionText))
						.children(
							h.span
								.attrs(sx(styles.optionName))
								.children(event === undefined ? o.app.name : event.label),
							o.disabled !== undefined
								? h.span.attrs(sx(styles.optionReason)).children(o.disabled)
								: (event === undefined
										? o.app.description
										: (event.description ?? (open === undefined ? o.app.name : undefined))) !==
										undefined &&
										h.span
											.attrs(sx(styles.optionHint))
											.children(
												event === undefined
													? (o.app.description ?? "")
													: open === undefined
														? `${o.app.name}${event.description === undefined ? "" : ` · ${event.description}`}`
														: (event.description ?? ""),
											),
						),
					event === undefined
						? h.span.attrs({ "aria-hidden": "true", ...sx(styles.chevron) }).children("›")
						: open === undefined &&
								h.span
									.attrs(sx(styles.meta))
									.children(
										event.kind === "search"
											? t(h, "stepPicker.search")
											: event.kind === "trigger"
												? t(h, "stepPicker.trigger")
												: t(h, "stepPicker.action"),
									),
				)
		}

		return h.div.attrs(sx(styles.wrap)).children(
			h.div
				.key("search")
				.attrs(sx(styles.searchRow))
				.children(
					open !== undefined &&
						h.button
							.attrs({
								type: "button",
								"aria-label": t(h, "stepPicker.backToAllApps"),
								...sx(styles.back),
							})
							.on("click", StepPickerMessage.ClickedBack())
							.children(
								h.span.attrs({ "aria-hidden": "true" }).children("‹"),
								t(h, "stepPicker.apps"),
							),
					h.label.attrs(sx(styles.search)).children(
						h.svg
							.attrs({
								width: "14",
								height: "14",
								viewBox: "0 0 16 16",
								"aria-hidden": "true",
								...sx(styles.searchIcon),
							})
							.children(
								h.circle.attrs({
									cx: "7",
									cy: "7",
									r: "4.5",
									fill: "none",
									stroke: "currentColor",
									"stroke-width": "1.5",
									...sx(iconStroke.w150),
								}),
								h.path.attrs({
									d: "M10.5 10.5 14 14",
									stroke: "currentColor",
									"stroke-width": "1.5",
									"stroke-linecap": "round",
									...sx(iconStroke.w150),
								}),
							),
						h.input
							.ref(SearchRef)
							.onMount(FocusSearch({ focus: p.autoFocus === true }))
							.attrs({
								type: "search",
								role: "combobox",
								autocomplete: "off",
								spellcheck: "false",
								"aria-label":
									open === undefined
										? (p.label ?? t(h, "stepPicker.searchApps"))
										: t(h, "stepPicker.searchName", { name: open.name }),
								"aria-expanded": "true",
								"aria-controls": listId,
								"aria-autocomplete": "list",
								"aria-activedescendant": active === undefined ? undefined : optionId(active.key),
								placeholder:
									open !== undefined
										? t(h, "stepPicker.searchName", { name: open.name })
										: p.for === "trigger"
											? t(h, "stepPicker.searchAppsOrEvents")
											: t(h, "stepPicker.searchAppsOrActions"),
								...sx(styles.input),
							})
							.value(model.query)
							.on("input", ({ value }) => StepPickerMessage.UpdatedQuery({ query: value }))
							.on(
								"keydown",
								({ key, composing }) =>
									!composing &&
									["ArrowDown", "ArrowUp", "Enter", "Escape", "Home", "End"].includes(key)
										? StepPickerMessage.PressedKey({ key })
										: undefined,
								{ preventDefault: true },
							)
							.on("keyup", ({ key }) =>
								key === "Backspace" ? StepPickerMessage.PressedKey({ key }) : undefined,
							),
					),
				),
			open !== undefined
				? h.div
						.key("app")
						.attrs(sx(styles.appHead))
						.children(
							AgentAvatar(h, { id: open.id, name: open.name, picture: open.picture }, "md"),
							h.span
								.attrs(sx(styles.appHeadText))
								.children(
									h.span.attrs(sx(styles.appHeadName)).children(open.name),
									h.span
										.attrs(sx(styles.appHeadHint))
										.children(
											p.for === "trigger"
												? t(h, "stepPicker.chooseWhatStartsThe")
												: t(h, "stepPicker.chooseWhatThisStep"),
										),
								),
						)
				: model.query.trim() === "" &&
						h.div
							.key("chips")
							.attrs({
								role: "group",
								"aria-label": t(h, "stepPicker.categories"),
								...sx(styles.chips),
							})
							.children(
								h.button
									.key("all")
									.attrs({
										type: "button",
										"aria-pressed": model.category === null ? "true" : "false",
										...sx(styles.chip, model.category === null && styles.chipOn),
									})
									.on("click", StepPickerMessage.ClickedCategory({ category: null }))
									.children(t(h, "stepPicker.all")),
								...categoriesOf(p).map((c) =>
									h.button
										.key(c)
										.attrs({
											type: "button",
											"aria-pressed": model.category === c ? "true" : "false",
											...sx(styles.chip, model.category === c && styles.chipOn),
										})
										.on(
											"click",
											StepPickerMessage.ClickedCategory({
												category: model.category === c ? null : c,
											}),
										)
										.children(c),
								),
							),
			h.div
				.key("status")
				.attrs({ role: "status", ...sx(visuallyHidden) })
				.children(announce),
			count === 0
				? h.div
						.key("empty")
						.attrs(sx(styles.empty))
						.children(
							h.p
								.attrs(sx(styles.emptyTitle))
								.children(
									model.query.trim() === ""
										? t(h, "stepPicker.nothingToChooseHere")
										: t(h, "stepPicker.nothingMatchesQuery", { query: model.query.trim() }),
								),
							h.p.attrs(sx(styles.emptyHint)).children(
								open !== undefined
									? t(h, "stepPicker.nameHasNoValue", {
											name: open.name,
											value:
												p.for === "trigger"
													? t(h, "stepPicker.triggers")
													: t(h, "stepPicker.actions"),
										})
									: t(h, "stepPicker.tryTheAppS"),
							),
						)
				: h.ul
						.key("list")
						.attrs({
							id: listId,
							role: "listbox",
							"aria-label": open?.name ?? t(h, "stepPicker.apps"),
							...sx(styles.list),
						})
						.children(
							...groups.map((g) =>
								h.li
									.key(g.label)
									.attrs({ role: "presentation" })
									.children(
										h.ul
											.attrs({
												role: "group",
												"aria-labelledby": `${base}-${domId(g.label)}`,
												...sx(styles.group),
											})
											.children(
												h.li
													.key("label")
													.attrs({
														id: `${base}-${domId(g.label)}`,
														role: "presentation",
														...sx(styles.groupLabel),
													})
													.children(g.title === undefined ? g.label : t(h, g.title)),
												...g.options.map(optionView),
											),
									),
							),
						),
		)
	},
})

import type { RunShown } from "@kira/board/RunWords"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { Kept } from "./Kept.ts"
import type { KeptValue } from "./Kept.ts"
import { PickHeard, pickedName, pickedWords, Picking } from "./SessionPick.ts"
import { CodeRunOf, previewHref, RunLogOf, runLogWanted, ShareRun } from "./SessionRun.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// The app a session's run script started, beside its conversation. The frame opens localhost, which is
// the app only on the computer the session runs on; or, where kira was given a domain for it, an
// address of the app's own that works on any device. kira can't see into it: it is another origin, so
// Back and Forward go through the addresses opened from the panel's own bar.

const WIDTHS = {
	fit: "Fit",
	phone: "Phone",
	tablet: "Tablet",
	desktop: "Desktop",
} as const
const Width = Schema.Literals(["fit", "phone", "tablet", "desktop"])
type Width = typeof Width.Type
const isWidth = Schema.is(Width)

/** What a session's panel shows, kept while its tab is open. */
const Looked = Schema.Struct({
	/** the port picked; null for the first the app answers on */
	port: Schema.NullOr(Schema.Int),
	/** the paths opened from the bar, oldest first, and which of them is shown */
	trail: Schema.NonEmptyArray(Schema.String),
	at: Schema.Int,
	width: Width,
	/** from localhost, though kira could show it from anywhere */
	here: Schema.Boolean,
})
type Looked = typeof Looked.Type
const START: Looked = { port: null, trail: ["/"], at: 0, width: "fit", here: false }
/** The most paths Back goes through. */
const TRAIL_MOST = 50

const keptFor = (id: string): KeptValue<Looked, null> => ({
	key: `session-preview:${id}`,
	where: "tab",
	as: Schema.fromJsonString(Looked),
	otherwise: null,
})

/** The path an address in the bar means on this port; undefined for one that is somewhere else. */
export const previewPath = (typed: string, port: number): string | undefined => {
	const base = `http://localhost:${port}`
	const text = typed.trim().replace(/^localhost(?=[:/]|$)/u, "http://localhost")
	try {
		const url = new URL(text === "" ? "/" : text, `${base}/`)
		return url.origin === base ? `${url.pathname}${url.search}${url.hash}` : undefined
	} catch {
		return undefined
	}
}

const pathOf = ({ trail, at }: Looked): string => trail[at] ?? trail[0]

/** The bar went to a path: what was ahead of it is let go, as in a browser. */
export const wentTo = (looked: Looked, path: string): Looked => {
	const [first, ...rest] = [...looked.trail.slice(0, looked.at + 1), path].slice(-TRAIL_MOST)
	return { ...looked, trail: [first ?? path, ...rest], at: rest.length }
}

const PreviewMessage = UiSchema.TaggedEnum({
	Read: { looked: Schema.NullOr(Looked) },
	Typed: { text: Schema.String },
	Went: { port: Schema.Int },
	Stepped: { by: Schema.Literals([-1, 1]) },
	Reloaded: {},
	PickedPort: { port: Schema.Int },
	PickedWidth: { width: Width },
	PickedWay: { here: Schema.Boolean },
	/** the owner opens a port that is not one kept for the session, for this look alone */
	Allowed: { port: Schema.Int },
	Shared: { run: Schema.String, shared: Schema.Boolean },
	ShareSettled: { why: Schema.NullOr(Schema.String) },
	/** Pick is turned on for this run's app, or off before anything was picked */
	PressedPick: { run: Schema.String, port: Schema.Int },
	HeardPick: { port: Schema.Int, heard: PickHeard },
	PickFailed: { why: Schema.String },
})

export const PreviewEvents = UiSchema.TaggedEnum({
	/** an element was picked, in words: for the message box, where its person reads and sends it */
	Picked: { tag: Schema.String, text: Schema.String },
})

const KeepLooked = AppCommand.make(
	"kira/KeepPreview",
	{ args: { id: Schema.String, looked: Looked } },
	({ id, looked }) =>
		Effect.flatMap(Effect.service(Kept), (store) => store.keep(keptFor(id), looked)),
)

const styles = stylex.create({
	panel: {
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		minWidth: 0,
		minHeight: 0,
		flexGrow: 1,
	},
	bar: { display: "flex", alignItems: "center", gap: space.xs, flexWrap: "wrap" },
	address: { flex: 1, minWidth: 140 },
	words: { margin: 0, fontSize: font.sm, lineHeight: 1.5, color: color.muted },
	picked: {
		margin: 0,
		padding: space.md,
		maxBlockSize: 240,
		overflow: "auto",
		fontFamily: family.mono,
		fontSize: font.sm,
		lineHeight: 1.5,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	// a width wider than the panel is scrolled to, never squeezed: it is what the app is drawn for
	stage: {
		flexGrow: 1,
		minHeight: 320,
		display: "flex",
		overflow: "auto",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.control,
	},
	frame: {
		display: "block",
		flexShrink: 0,
		marginInline: "auto",
		borderWidth: 0,
		backgroundColor: "white",
	},
	fit: { width: "100%" },
	phone: { width: 390 },
	tablet: { width: 768 },
	desktop: { width: 1280 },
})

/**
 * What the app in the frame may do: what it does in a tab of its own, but never take kira's page
 * somewhere else. It is another origin, so it never has kira's own powers.
 */
const APP_SANDBOX =
	"allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads"

/** Whether a run goes, so there may be an app to see. */
export const appRuns = (shown: RunShown | undefined): boolean =>
	shown?.run?.state._tag === "Going" && !shown.run.stopping

export const PreviewPanel = Html.component({
	name: "PreviewPanel",
	props: Schema.Struct({
		id: Schema.String,
		machine: Schema.String,
		/** whether its machine is connected */
		up: Schema.Boolean,
		/** whether there is a message box for what is picked */
		writes: Schema.Boolean,
	}),
	model: Schema.Struct({
		looked: Looked,
		/** what is written in the bar and not gone to; null shows the path that is open */
		typed: Schema.NullOr(Schema.String),
		/** the address in the bar is not this app's */
		elsewhere: Schema.Boolean,
		/** counts Reload: the frame is made anew */
		loads: Schema.Int,
		/** the port let through that is not one kept for the session */
		allowed: Schema.NullOr(Schema.Int),
		/** the press on Share is on its way */
		sharing: Schema.Boolean,
		/** Pick is on, for this run and port; `at` is where the app is shown to pick from, once it is */
		picking: Schema.NullOr(
			Schema.Struct({ run: Schema.String, port: Schema.Int, at: Schema.NullOr(Schema.Int) }),
		),
		/** what was picked last, as the message box was given it */
		picked: Schema.NullOr(Schema.Struct({ name: Schema.String, text: Schema.String })),
		refused: Schema.NullOr(Schema.String),
	}),
	message: PreviewMessage,
	events: PreviewEvents,
	// a pick is for the press it was made with: none is on after Back or a reload
	restore: (model) => ({
		...model,
		picking: null,
		picked: null,
		allowed: null,
		sharing: false,
		refused: null,
	}),
	queries: {
		run: { query: CodeRunOf, args: ({ props }) => ({ id: props.id }) },
		log: {
			query: RunLogOf,
			args: ({ props, queries }) => runLogWanted(props.id, queries.run),
			restore: false,
		},
	},
}).make({
	init: () => ({
		looked: START,
		typed: null,
		elsewhere: false,
		loads: 0,
		allowed: null,
		sharing: false,
		picking: null,
		picked: null,
		refused: null,
	}),
	subscriptions: ($) => [
		Subscription.make("preview-kept", $.props.id, (id) =>
			Stream.fromEffect(
				Effect.flatMap(Effect.service(Kept), (store) => store.read(keptFor(id))),
			).pipe(Stream.map((looked) => PreviewMessage.Read({ looked }))),
		),
		$.model.picking !== null &&
			Subscription.make(
				"preview-pick",
				[$.props.id, $.model.picking.run, $.model.picking.port],
				([id, run, port]) =>
					Stream.unwrap(
						Effect.map(Effect.service(Picking), (picking) => picking.pick({ id, run, port })),
					).pipe(
						Stream.map((heard) => PreviewMessage.HeardPick({ port, heard })),
						Stream.catch((why) => Stream.succeed(PreviewMessage.PickFailed({ why }))),
					),
			),
	],
	update: ($, message) => {
		const { looked } = $.model
		const show = (next: Looked) =>
			$.evolve({ looked: next, typed: null, elsewhere: false }).run(
				KeepLooked.make({ id: $.props.id, looked: next }).pipe(Command.asNoop),
			)
		/** Another port's app, from its first page. */
		const onPort = (port: number): Looked => ({ ...looked, trail: ["/"], at: 0, port })
		return PreviewMessage.match(message, {
			Read: ({ looked: kept }) => (kept === null ? $.model : $.evolve({ looked: kept })),
			Typed: ({ text }) => $.evolve({ typed: text, elsewhere: false }),
			Went: ({ port }) => {
				const path = previewPath($.model.typed ?? pathOf(looked), port)
				if (path === undefined) {
					return $.evolve({ elsewhere: true })
				}
				return path === pathOf(looked)
					? $.evolve({ typed: null, elsewhere: false, loads: (loads) => loads + 1 })
					: show(wentTo(looked, path))
			},
			Stepped: ({ by }) => {
				const at = looked.at + by
				return at < 0 || at >= looked.trail.length ? $.model : show({ ...looked, at })
			},
			Reloaded: () => $.evolve({ loads: (loads) => loads + 1 }),
			PickedPort: ({ port }) =>
				$.evolve({ typed: null, elsewhere: false, picking: null, looked: onPort(port) }).run(
					KeepLooked.make({ id: $.props.id, looked: onPort(port) }).pipe(Command.asNoop),
				),
			PickedWidth: ({ width }) => show({ ...looked, width }),
			PressedPick: ({ run, port }) =>
				$.evolve({
					picking: (now) => (now === null ? { run, port, at: null } : null),
					picked: null,
					refused: null,
				}),
			HeardPick: ({ port, heard }) => {
				if (heard._tag === "Shown") {
					return $.evolve({ picking: (now) => now && { ...now, at: heard.port } })
				}
				if ($.model.picking === null || heard.picked === null) {
					return $.evolve({ picking: null })
				}
				const picked = { name: pickedName(heard.picked), text: pickedWords(heard.picked, port) }
				return $.evolve({ picking: null, picked }).emit(
					PreviewEvents.Picked({ tag: heard.picked.tag, text: picked.text }),
				)
			},
			PickFailed: ({ why }) => $.evolve({ picking: null, refused: why }),
			PickedWay: ({ here }) =>
				$.evolve({
					looked: { ...looked, here },
					typed: null,
					elsewhere: false,
					picking: null,
				}).run(
					KeepLooked.make({ id: $.props.id, looked: { ...looked, here } }).pipe(Command.asNoop),
				),
			Allowed: ({ port }) => $.evolve({ allowed: port }),
			Shared: ({ run, shared }) =>
				$.model.sharing
					? $.model
					: $.evolve({ sharing: true, refused: null }).run(
							ShareRun.make({ id: $.props.id, run, shared }).pipe(
								Command.match({
									onSuccess: () => PreviewMessage.ShareSettled({ why: null }),
									onFailure: (why: string) => PreviewMessage.ShareSettled({ why }),
								}),
							),
						),
			ShareSettled: ({ why }) => $.evolve({ sharing: false, refused: why }),
		})
	},
	view: (h, { looked, typed, elsewhere, loads, allowed, sharing, picking, picked, refused }) => {
		const { id, machine, writes } = h.props
		const shown = Option.getOrUndefined(AsyncResult.value(h.queries.run))
		const run = shown?.run ?? null
		const yours = shown?.yours === true
		// whether a machine is connected is its owner's to see
		const up = h.props.up || !yours
		const ports = yours
			? (Option.getOrUndefined(AsyncResult.value(h.queries.log))?.ports ?? [])
			: run?.state._tag === "Going"
				? [{ port: run.state.port, kept: true }]
				: []
		// one that answers no more is not shown: the first the app keeps answering on is
		const shownPort =
			ports.find((each) => each.port === looked.port) ?? ports.find((each) => each.kept) ?? ports[0]
		const port = shownPort?.port
		if (!yours && run?.shared !== true) {
			return EmptyState(h, {
				title: "This isn't shared with you",
				hint: "Whoever runs it can share it with members from their preview.",
				density: "compact",
			})
		}
		if (!up || !appRuns(shown) || run === null || port === undefined) {
			return EmptyState(h, {
				title: !up
					? `${machine} is offline`
					: appRuns(shown)
						? "It answers on no port yet"
						: "The app isn't running",
				hint: !up
					? "What runs there can be seen when it is back."
					: appRuns(shown)
						? "It is shown here as soon as it does. Run log has what it wrote."
						: yours
							? "Run starts it, and it is shown here once it answers."
							: "It is shown here once whoever runs it starts it again.",
				density: "compact",
			})
		}
		const path = pathOf(looked)
		const away = shown?.away === true && !(yours && looked.here)
		const unkept = shownPort?.kept !== true
		// through kira, a port that was not kept for the session is opened only at its owner's word
		const asks = away && unkept && allowed !== port
		const address = away
			? previewHref(id, run.id, { port, picked: unkept, to: path })
			: `http://localhost:${port}${path}`
		// while Pick is on the same app is framed at the address its machine opened for that
		const framed =
			!away &&
			picking !== null &&
			picking.at !== null &&
			picking.run === run.id &&
			picking.port === port
				? `http://localhost:${picking.at}${path}`
				: address
		return h.section.attrs({ "aria-label": "Preview", ...sx(styles.panel) }).children(
			h.form
				.attrs(sx(styles.bar))
				.on("submit", PreviewMessage.Went({ port }), { preventDefault: true })
				.children(
					Button(h, { size: "sm", emphasis: "ghost" })
						.disabled(looked.at === 0)
						.on("click", PreviewMessage.Stepped({ by: -1 }))
						.children("Back"),
					Button(h, { size: "sm", emphasis: "ghost" })
						.disabled(looked.at >= looked.trail.length - 1)
						.on("click", PreviewMessage.Stepped({ by: 1 }))
						.children("Forward"),
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", PreviewMessage.Reloaded())
						.children("Reload"),
					Input(h, { size: "sm", style: styles.address, invalid: elsewhere })
						.attrs({ "aria-label": "Path", autocomplete: "off", spellcheck: "false" })
						.value(typed ?? path)
						.on("input", ({ value }) => PreviewMessage.Typed({ text: value })),
					// the picker is on the computer the app runs on, and speaks to a page open there
					yours &&
						!away &&
						writes &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ "aria-pressed": picking === null ? "false" : "true" })
							.on("click", PreviewMessage.PressedPick({ run: run.id, port }))
							.children("Pick"),
					!asks &&
						ButtonLink(h, address, { size: "sm", emphasis: "outline" })
							.attrs({ target: "_blank", rel: "noopener noreferrer", "data-outside": "" })
							.children("Open in a new tab"),
				),
			elsewhere &&
				InlineNotice(h, {
					tone: "warning",
					text: `Only this app's own addresses open here, as on localhost:${port}.`,
				}),
			h.div.attrs(sx(styles.bar)).children(
				SegmentedControl(h, {
					key: "width",
					label: "Width",
					size: "sm",
					value: looked.width,
					options: Object.entries(WIDTHS).map(([value, label]) => ({ value, label })),
					onChange: (value) =>
						PreviewMessage.PickedWidth({ width: isWidth(value) ? value : "fit" }),
				}),
				ports.length > 1 &&
					SegmentedControl(h, {
						key: "port",
						label: "Port",
						size: "sm",
						value: String(port),
						options: ports.slice(0, 8).map((each) => ({
							value: String(each.port),
							label: String(each.port),
						})),
						onChange: (value) => PreviewMessage.PickedPort({ port: Number(value) }),
					}),
				yours &&
					shown.away &&
					SegmentedControl(h, {
						key: "way",
						label: "Shown from",
						size: "sm",
						value: looked.here ? "here" : "away",
						options: [
							{ value: "away", label: "Any device" },
							{ value: "here", label: "This computer" },
						],
						onChange: (value) => PreviewMessage.PickedWay({ here: value === "here" }),
					}),
				yours &&
					shown.away &&
					Button(h, { size: "sm", emphasis: "ghost" })
						.attrs({ "aria-pressed": run.shared ? "true" : "false" })
						.disabled(sharing)
						.on("click", PreviewMessage.Shared({ run: run.id, shared: !run.shared }))
						.children(run.shared ? "Stop sharing" : "Share with members"),
			),
			refused !== null && InlineNotice(h, { tone: "danger", text: refused }),
			picking !== null &&
				InlineNotice(h, {
					tone: "info",
					text:
						picking.at === null
							? "Opening the app to pick from."
							: "Click an element to put it in the message box. Escape in the app stops this. To pick on another page, open its path above first.",
				}),
			picked !== null &&
				h.details
					.key("picked")
					.children(
						h.summary
							.attrs(sx(styles.words))
							.children(`In the message box: ${picked.name}. See what the agent will read.`),
						h.pre.attrs({ tabindex: "0", ...sx(styles.picked) }).children(picked.text),
					),
			asks &&
				EmptyState(h, {
					title: `Port ${port} isn't one kept for this session`,
					hint: "The app opened it by itself, and it may be more than a page, such as a database. Show it through kira only if you know what answers there. Only you will see it.",
					density: "compact",
					actions: Button(h, { size: "sm", emphasis: "outline" })
						.on("click", PreviewMessage.Allowed({ port }))
						.children(`Show port ${port}`),
				}),
			!asks &&
				h.div.attrs(sx(styles.stage)).children(
					h.iframe.key(`${framed}:${looked.at}:${loads}`).attrs({
						src: framed,
						title: "The app this session runs",
						sandbox: APP_SANDBOX,
						referrerpolicy: "no-referrer",
						...sx(styles.frame, styles[looked.width]),
					}),
				),
			h.p
				.attrs(sx(styles.words))
				.children(
					away
						? !yours
							? "This runs on the computer of whoever started it, and what you press in it acts there."
							: run.shared
								? "Members can open this while it runs, and use it as you can. It acts on your computer. Viewers cannot open it."
								: "Only you can look at this. If it stays closed here, open it in a new tab: some browsers keep no cookies inside another page."
						: `This is localhost:${port} on the computer you are using now, so it is this app only on ${machine}. Your browser may ask before it opens a local address, and some never do inside another page: open it in a new tab there.${shown?.away === true ? "" : " To see it from other devices, give kira a domain for previews: kira's README says how."}`,
				),
		)
	},
})

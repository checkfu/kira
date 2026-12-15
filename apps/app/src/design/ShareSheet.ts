import { Effect, Option, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Command, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { call } from "../CodeRun.ts"
import { GetDoor } from "../settings/Door.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { CopyButton } from "../ui/uicontext/components/CopyButton.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { Sheet } from "../ui/uicontext/components/Sheet.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"

// A link to one design that anyone with the address may open, to look: no sign-in, no editing, no
// comments, nothing of the workspace around it. It is off until a member turns it on, and off at
// once when they turn it off. The link is shown once, as it is made: only a digest of it is kept,
// so a link that was lost is made again, and the old address stops.

const State = Schema.Struct({
	on: Schema.Boolean,
	by: Schema.NullOr(Schema.String),
	at: Schema.NullOr(Schema.Int),
})
const Made = Schema.Struct({ ...State.fields, secret: Schema.String })

const PATH = (id: string) => `/api/docs/${encodeURIComponent(id)}/share`

/** Whether a design has a link, who made it and when. */
export class ShareOf extends Query.Service<ShareOf>()("kira/ShareOf", {
	args: { id: Schema.String },
	success: State,
	error: Schema.String,
	staleTime: "5 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					call(http, HttpClientRequest.get(PATH(id)), State),
		),
	)
}

/** Turns the link on, or makes a new one: answers its secret, once. */
export class TurnShareOn extends Command.Service<TurnShareOn>()("kira/TurnShareOn", {
	args: { id: Schema.String },
	success: Schema.String,
	error: Schema.String,
	invalidates: ({ id }) => [ShareOf.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					call(http, HttpClientRequest.put(PATH(id)), Made).pipe(
						Effect.map(({ secret }) => secret),
					),
		),
	)
}

/** Turns the link off: its address opens nothing from then on. */
export class TurnShareOff extends Command.Service<TurnShareOff>()("kira/TurnShareOff", {
	args: { id: Schema.String },
	success: Schema.Void,
	error: Schema.String,
	invalidates: ({ id }) => [ShareOf.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					call(http, HttpClientRequest.delete(PATH(id)), Schema.Unknown).pipe(Effect.asVoid),
		),
	)
}

/** What a link shows and to whom, said before it is turned on. */
export const SHARE_WORDS =
	"Anyone who has the address can look at this design, with no sign-in: they pan and zoom, and cannot change it, comment on it or see anything else of the workspace. They see its pages as they are now, with the pictures and fonts in them."

/** What turning it off does. */
export const SHARE_OFF_WORDS =
	"Turn it off and the address opens nothing from that moment. It is off too when the design is put away. A new link ends the old one."

/** The address a link is opened at: the door's, and the secret after it. */
export const linkOf = (door: string | null, secret: string): string | null =>
	door === null ? null : `${door.replace(/\/+$/u, "")}/share/${secret}`

const styles = stylex.create({
	body: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	row: { display: "flex", alignItems: "center", gap: space.sm },
	grow: { flex: "1 1 auto", minWidth: 0 },
	actions: { display: "flex", justifyContent: "flex-end", gap: space.sm },
})

const ShareMessage = UiSchema.TaggedEnum({
	Toggled: { on: Schema.Boolean },
	ClickedNewLink: {},
	Made: { secret: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	TurnedOff: { error: Schema.NullOr(Schema.String) },
	ChangedOpen: { open: Schema.Boolean },
})

const ShareEvents = UiSchema.TaggedEnum({ Closed: {} })

/** The sheet that turns a design's link on and off, and shows a link once as it is made. */
export const ShareSheet = Html.component({
	name: "ShareSheet",
	props: Schema.Struct({ id: Schema.String, open: Schema.Boolean }),
	events: ShareEvents,
	model: Schema.Struct({
		/** the link as it was made, held only while this page is: it is never read back */
		secret: Schema.NullOr(Schema.String),
		busy: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: ShareMessage,
	queries: {
		state: { query: ShareOf, args: ({ props }) => (props.open ? { id: props.id } : undefined) },
		door: { query: GetDoor, args: ({ props }) => (props.open ? {} : undefined) },
	},
}).make({
	init: () => ({ secret: null, busy: false, error: null }),
	update: ($, message) =>
		ShareMessage.match(message, {
			Toggled: ({ on }) =>
				$.model.busy
					? $.model
					: on
						? $.evolve({ busy: true, error: null }).run(turnOn($.props.id))
						: $.evolve({ busy: true, error: null, secret: null }).run(
								TurnShareOff.make({ id: $.props.id }).pipe(
									Command.match({
										onSuccess: () => ShareMessage.TurnedOff({ error: null }),
										onFailure: (error: string) => ShareMessage.TurnedOff({ error }),
									}),
								),
							),
			ClickedNewLink: () =>
				$.model.busy ? $.model : $.evolve({ busy: true, error: null }).run(turnOn($.props.id)),
			Made: ({ secret, error }) =>
				secret === null
					? $.evolve({ busy: false, error })
					: $.evolve({ busy: false, error: null, secret }),
			TurnedOff: ({ error }) => $.evolve({ busy: false, error }),
			ChangedOpen: ({ open }) =>
				open ? $.model : $.evolve({ secret: null, error: null }).emit(ShareEvents.Closed()),
		}),
	view: (h, model) => {
		const state = Option.getOrUndefined(AsyncResult.value(h.queries.state))
		const door = Option.getOrUndefined(AsyncResult.value(h.queries.door))
		const link = model.secret === null ? null : linkOf(door?.url ?? null, model.secret)
		return Sheet(h, {
			key: "share",
			open: h.props.open,
			side: "end",
			size: "md",
			title: "Share this design",
			description: SHARE_WORDS,
			onOpenChange: (open) => ShareMessage.ChangedOpen({ open }),
			children: [
				h.div.attrs(sx(styles.body)).children(
					state === undefined
						? AsyncResult.isFailure(h.queries.state)
							? InlineNotice(h, {
									tone: "warning",
									text: "Whether it is shared couldn't be read just now.",
								})
							: h.p.attrs(sx(styles.note)).children("Reading…")
						: Switch(h, {
								key: "share-switch",
								checked: state.on,
								ariaLabel: "Anyone with the link can look",
								label: "Anyone with the link can look",
								disabled: model.busy,
								onToggle: (on) => ShareMessage.Toggled({ on }),
							}),
					state !== undefined && state.on && model.secret !== null
						? h.div.attrs(sx(styles.body)).children(
								link === null
									? h.p
											.attrs(sx(styles.note))
											.children(
												"This stage has no public address, so there is no link to give: it opens at /share/ and the secret that was made, on the door's address.",
											)
									: h.div.attrs(sx(styles.row)).children(
											Input(h, { size: "sm", style: styles.grow })
												.attrs({ "aria-label": "The link", readonly: "", spellcheck: "false" })
												.value(link),
											CopyButton(h, {
												key: "share-copy",
												props: {
													value: link,
													label: "Copy",
													accessibleName: "Copy the link",
													iconOnly: false,
												},
											}),
										),
								h.p
									.attrs(sx(styles.note))
									.children(
										"This is the only time the link is shown: Kira keeps no copy of it. If it is lost, make a new one, and the old address stops.",
									),
							)
						: state !== undefined && state.on
							? h.div.attrs(sx(styles.body)).children(
									h.p
										.attrs(sx(styles.note))
										.children(
											`A link is on${state.by === null ? "" : `, made by ${state.by}`}. It can't be shown again: make a new one to share it, and the old address stops.`,
										),
									h.div.attrs(sx(styles.actions)).children(
										Button(h, { size: "sm", emphasis: "ghost" })
											.attrs({ "aria-disabled": model.busy ? "true" : "false" })
											.on("click", ShareMessage.ClickedNewLink())
											.children("Make a new link"),
									),
								)
							: h.div.attrs({ hidden: "" }),
					h.p.attrs(sx(styles.note)).children(SHARE_OFF_WORDS),
					model.error === null
						? h.div.attrs({ hidden: "" })
						: InlineNotice(h, { tone: "danger", text: model.error }),
				),
			],
		})
	},
})

const turnOn = (id: string) =>
	TurnShareOn.make({ id }).pipe(
		Command.match({
			onSuccess: (secret: string) => ShareMessage.Made({ secret, error: null }),
			onFailure: (error: string) => ShareMessage.Made({ secret: null, error }),
		}),
	)

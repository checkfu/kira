import * as stylex from "@stylexjs/stylex"
import { fontFaces } from "@kira/board/CanvasHtml"
import { Effect, Schema, Stream } from "effect"
import { Command, Head, Router, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { keptDrawn } from "../Drawn.ts"
import { DocGet, DrawLook, RereadCanvas } from "../Kira.ts"
import { Canvas } from "../kira/Designs.ts"
import { LiveIssues } from "../LiveIssues.ts"
import { NoSuchPage } from "../NoSuchPage.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { Presence } from "../PulseLine.ts"
import { AppRoute } from "../routes.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { linkTarget, readCanvas, readFile, tokensOf } from "./DesignPageRead.ts"
import { unread } from "./FileUnread.ts"
import { labelOf } from "./LayerLabels.ts"
import { aloneHtml, engineCanvas } from "./Layers.ts"
import { PlayedAlone } from "./Play.ts"
import { groundRules } from "./Present.ts"
import { arranged } from "./Stage.ts"

// One frame of a design in a browser tab of its own, at its own size, with nothing of kira's round
// it: opened from the canvas while the frame is played there. It follows what is changed in the
// design, and a link goes to its frame's own address, so the browser's Back returns.

const styles = stylex.create({
	page: { position: "fixed", inset: 0, display: "flex", flexDirection: "column" },
	loading: { margin: "auto", fontSize: font.base, color: color.muted },
})

const DesignPlayMessage = UiSchema.TaggedEnum({
	Followed: { frame: Schema.String },
	/** someone changed the design: it is read again at once */
	Nudged: {},
	Reread: {},
	/** an agent asked for a picture of the design, and this page is asked to draw it */
	AskedLook: { look: Schema.String },
	LookDrawn: {},
})

export const DesignPlayPage = Html.component({
	name: "DesignPlayPage",
	props: Schema.Struct({ id: Schema.String, frame: Schema.String }),
	model: Schema.Struct({}),
	message: DesignPlayMessage,
	queries: {
		file: { query: DocGet, args: ({ props }) => ({ id: props.id }) },
		canvas: { query: Canvas, args: ({ props }) => ({ id: props.id }) },
	},
}).make({
	init: () => ({}),
	subscriptions: ($) => [
		// on the design, as its canvas is: only then is it told of changes, and asked for looks
		Subscription.make("here", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) =>
					Stream.mergeAll(
						[
							Stream.drain(presence.on($.props.id)),
							Stream.map(presence.nudges($.props.id), (): typeof DesignPlayMessage.Type =>
								DesignPlayMessage.Nudged(),
							),
							Stream.map(presence.looks($.props.id), (look): typeof DesignPlayMessage.Type =>
								DesignPlayMessage.AskedLook({ look }),
							),
						],
						{ concurrency: "unbounded" },
					),
				),
			),
		),
	],
	update: ($, message) =>
		DesignPlayMessage.match(message, {
			Followed: ({ frame }) =>
				linkTarget(readCanvas($.queries)?.layers ?? [], frame) === undefined
					? $.model
					: $.run(
							Router.push(
								AppRoute,
								AppRoute.DesignPlay({ params: { id: $.props.id, frame } }),
							).pipe(Command.asNoop),
						),
			Nudged: () =>
				$.run(RereadCanvas.make({ id: $.props.id }).pipe(Command.as(DesignPlayMessage.Reread()))),
			Reread: () => $.model,
			AskedLook: ({ look }) =>
				$.run(
					DrawLook.make({ look, selected: [] }).pipe(Command.as(DesignPlayMessage.LookDrawn())),
				),
			LookDrawn: () => $.model,
		}),
	head: ({ props, queries }) => {
		const { layers = [] } = readCanvas(queries) ?? {}
		const frame = linkTarget(layers, props.frame)
		const file = readFile(queries)?.title.trim() || "Design"
		return [
			Head.title(
				frame === undefined
					? file
					: `${labelOf(frame, arranged(layers, frame.page ?? undefined).tops)} · ${file}`,
			),
		]
	},
	view: keptDrawn((h) => {
		const canvas = readCanvas(h.queries)
		const missing = unread(h.queries.file, h.queries.canvas)
		const frame = linkTarget(canvas?.layers ?? [], h.props.frame)
		// what listens for the workspace's changes stands in the app's rail, which this page has not
		const live = LiveIssues(h, { key: "live" })
		if (canvas === undefined || frame === undefined) {
			return h.main
				.attrs(sx(styles.page))
				.children(
					live,
					canvas !== undefined || missing === "none"
						? NoSuchPage(h, { key: "no-such-frame", props: { what: "design" } })
						: missing === "loading"
							? h.p.attrs({ role: "status", ...sx(styles.loading) }).children("Loading design…")
							: NotLoaded(h, { key: "not-loaded", props: { what: "this design", page: true } }),
				)
		}
		const engine = engineCanvas(canvas)
		const page = canvas.pages.find((each) => each.id === frame.page)
		return h.main.attrs(sx(styles.page)).children(
			live,
			PlayedAlone(h, {
				frame: frame.id,
				label: labelOf(frame, arranged(canvas.layers, frame.page ?? undefined).tops),
				// in a tab of its own it is a page: one that changes with the width is as wide as the tab
				html: aloneHtml(engine, frame.id, { page: true }),
				faces: fontFaces(engine),
				ground: groundRules({ background: page?.background, tokens: tokensOf(canvas) }),
				followed: (to) => DesignPlayMessage.Followed({ frame: to }),
			}),
		)
	}),
})

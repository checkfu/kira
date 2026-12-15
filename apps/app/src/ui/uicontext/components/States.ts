import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { describeRejection, RejectionCopy } from "./domain/Rejection.ts"
import * as Agent from "./agent/Agent.ts"
import { Button, buttonStyle } from "./Button.ts"
import { sx } from "./Sx.ts"
import { color, corner, elevation, font, space, stroke, weight } from "./tokens.stylex.ts"
import { labels, localeSource } from "./Locale.ts"
import { statesLabels } from "./locale/en/states.ts"

const { t } = labels(statesLabels)

// Empty State: the states every screen has besides "here is your data".
//
// - `EmptyState`: nothing here yet, why, and the one thing to do about it.
// - Loading placeholders are Skeleton's (`SkeletonList` for a ready-made one).
// - `ErrorBanner`: a typed rejection, by its `_tag`, as one sentence and one next step. The app
//   gives the table from its doc ("`NotAnAdministrator` → Only admins can change this. Ask an
//   admin."), so the copy lives with the app and the banner never shows a raw tag.

const styles = stylex.create({
	banner: {
		display: "flex",
		// the actions drop under the sentence when the banner is too narrow for both
		flexWrap: "wrap",
		alignItems: "flex-start",
		gap: space.lg,
		paddingBlock: space.lg,
		paddingInline: space.lg,
		borderRadius: corner.card,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
		boxShadow: elevation.card,
		fontSize: font.base,
		color: color.fg,
		lineHeight: 1.5,
	},
	// the tone shows only in the small dot beside the sentence
	danger: {},
	warning: {},
	info: {},
	neutral: { backgroundColor: color.raised, boxShadow: "none" },
	mark: {
		flexShrink: 0,
		width: 8,
		height: 8,
		marginTop: "calc((1.5em - 8px) / 2)",
		borderRadius: corner.pill,
	},
	markDanger: { backgroundColor: color.danger },
	markWarning: { backgroundColor: color.warning },
	markInfo: { backgroundColor: color.info },
	markNeutral: { backgroundColor: color.muted },
	text: {
		display: "flex",
		flexDirection: "column",
		gap: space.xxs,
		flexGrow: 1,
		flexBasis: "14rem",
		minWidth: 0,
	},
	sentence: { margin: 0, fontWeight: weight.medium },
	nextStep: { margin: 0, color: color.muted },
	actions: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		flexShrink: 0,
		marginInlineStart: "auto",
	},
	link: { textDecoration: "none" },
})

export { EmptyArt, EmptyState, type EmptyStateOptions } from "./EmptyState.ts"

// ---------------------------------------------------------------------------
// ErrorBanner
// ---------------------------------------------------------------------------

export { describeRejection, RejectionCopy, rejectionTag, sentenceOf } from "./domain/Rejection.ts"

export const ErrorBannerProps = /* @__PURE__ */ Schema.Struct({
	/** this banner's id for agents, unique on the page: "spend-limit-error" */
	agentId: Schema.optional(Schema.String),
	/** the rejection's `_tag`, or null for no banner */
	rejection: Schema.NullOr(Schema.String),
	/** the app's table: one entry per rejection tag */
	copy: Schema.Record(Schema.String, RejectionCopy),
	/** for a tag the table lacks; a generic "That didn't work" by default */
	fallback: Schema.optional(RejectionCopy),
	/** shows a dismiss button that emits RequestedDismiss */
	dismissible: Schema.optional(Schema.Boolean),
	/** announce at once (a failed action) or politely (a state the page is in) */
	urgent: Schema.optional(Schema.Boolean),
})
export type ErrorBannerProps = typeof ErrorBannerProps.Type

export const ErrorBannerMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	ClickedAction: {},
	ClickedDismiss: {},
})

export const ErrorBannerEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** the person asked for the next step of this rejection */
	RequestedAction: { rejection: Schema.String },
	/** the person dismissed the banner; stop passing this rejection */
	RequestedDismiss: { rejection: Schema.String },
})

const shown = (props: ErrorBannerProps): RejectionCopy | null => {
	if (props.rejection === null) {
		return null
	}
	const copy = describeRejection(props.copy, props.rejection, props.fallback)
	return copy.quiet === true ? null : copy
}

/** Agents read the sentence and next step, and can take the next step or dismiss, as a person would. */
const ErrorBannerAgent = Agent.contract({
	component: "ErrorBanner",
	message: ErrorBannerMessage,
	id: (props: ErrorBannerProps) => props.agentId ?? "error-banner",
	label: (_model: null, props) =>
		props.rejection === null ? "No error" : `Error: ${props.rejection}`,
	snapshot: {
		schema: Schema.Struct({
			rejection: Schema.NullOr(Schema.String),
			sentence: Schema.NullOr(Schema.String),
			nextStep: Schema.NullOr(Schema.String),
			action: Schema.NullOr(Schema.String),
		}),
		from: (_model: null, props) => {
			const copy = shown(props)
			return {
				rejection: copy === null ? null : props.rejection,
				sentence: copy?.sentence ?? null,
				nextStep: copy?.nextStep ?? null,
				action: copy?.action ?? null,
			}
		},
	},
	actions: {
		ClickedAction: {
			description: "Take the banner's next step (its `action`)",
			// a link is navigation, not an action an agent sends here
			enabled: (_model, props) => {
				const copy = shown(props)
				return copy !== null && copy.action !== undefined && copy.href === undefined
			},
		},
		ClickedDismiss: {
			description: "Dismiss the banner",
			enabled: (_model, props) => shown(props) !== null && props.dismissible === true,
		},
	},
})

const toneStyles = {
	danger: [styles.danger, styles.markDanger],
	warning: [styles.warning, styles.markWarning],
	info: [styles.info, styles.markInfo],
	neutral: [styles.neutral, styles.markNeutral],
} as const

/**
 * A typed rejection as one sentence and one next step. The banner is controlled: the app passes the
 * rejection's tag (or null), and hears `RequestedAction` and `RequestedDismiss`.
 */
export const ErrorBanner = /* @__PURE__ */ Html.component({
	name: "ErrorBanner",
	props: ErrorBannerProps,
	model: Schema.Null,
	message: ErrorBannerMessage,
	events: ErrorBannerEvents,
	reads: { locale: localeSource },
}).make({
	init: () => null,
	subscriptions: ($) => [ErrorBannerAgent($)],
	update: {
		ClickedAction: ($) =>
			$.props.rejection === null
				? $.model
				: $.emit(ErrorBannerEvents.RequestedAction({ rejection: $.props.rejection })),
		ClickedDismiss: ($) =>
			$.props.rejection === null
				? $.model
				: $.emit(ErrorBannerEvents.RequestedDismiss({ rejection: $.props.rejection })),
	},
	view: (h) => {
		const copy = shown(h.props)
		if (copy === null) {
			return h.div.attrs({ role: "status", "aria-live": "polite" })
		}
		const [box, mark] = toneStyles[copy.tone ?? "danger"]
		return h.div
			.attrs({
				role: h.props.urgent === false ? "status" : "alert",
				"data-rejection": h.props.rejection ?? undefined,
				...sx(styles.banner, box),
			})
			.children(
				h.span.attrs({ "aria-hidden": "true", ...sx(styles.mark, mark) }),
				h.div
					.attrs(sx(styles.text))
					.children(
						h.p.attrs(sx(styles.sentence)).children(copy.sentence),
						copy.nextStep !== undefined && h.p.attrs(sx(styles.nextStep)).children(copy.nextStep),
					),
				(copy.action !== undefined || h.props.dismissible === true) &&
					h.div.attrs(sx(styles.actions)).children(
						copy.action !== undefined &&
							(copy.href !== undefined
								? h.a
										.attrs({
											href: copy.href,
											...sx(...buttonStyle({ size: "sm" }), styles.link),
										})
										.children(copy.action)
								: Button(h, { size: "sm" })
										.on("click", ErrorBannerMessage.ClickedAction())
										.children(copy.action)),
						h.props.dismissible === true &&
							Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
								.attrs({ "aria-label": t(h, "states.dismiss") })
								.on("click", ErrorBannerMessage.ClickedDismiss())
								.children("×"),
					),
			)
	},
})

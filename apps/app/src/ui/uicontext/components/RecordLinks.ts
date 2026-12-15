import { Component, Mount } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import * as Agent from "./agent/Agent.ts"
import { Button } from "./Button.ts"
import { FormField, Input } from "./FormControls.ts"
import { iconPaths } from "./icons/paths.ts"
import { labels } from "./Locale.ts"
import { recordLinksLabels } from "./locale/en/recordLinks.ts"
import {
	inFlight,
	RecordLinksLogic,
	RecordLinksMessage,
	refusal,
	shownLinks,
	siteOf,
	titleOf,
} from "./RecordLinks.core.ts"
import type { RecordLinksModel, RecordLinksProps } from "./RecordLinks.core.ts"
import { sx } from "./Sx.ts"
import { color, corner, density, font, motion, space, weight, stroke } from "./tokens.stylex.ts"

const { t } = labels(recordLinksLabels)

// Links on a record: each one's title and site, opening in a new tab, with Remove; under them, Add
// link opens a small form for an address and a title. The rules are ./RecordLinks.core.ts, shared
// with native; this file draws them in the browser and adds the agent contract.
//
//   RecordLinks(h, {
//     props: { id: issue.id, links, can: ["attach", "detach"], outcome },
//     onEmit: { RequestedAttach: ({ request, url, title }) => Msg.Attached(...), RequestedDetach: ({ request, link }) => Msg.Detached(...) },
//   })

export {
	normalizeUrl,
	RecordLink,
	RecordLinksEvents,
	RecordLinksProps,
	siteOf,
	titleOf,
} from "./RecordLinks.core.ts"

const styles = stylex.create({
	section: { display: "grid", gap: space.sm, minWidth: 0 },
	list: { listStyle: "none", margin: 0, padding: 0, display: "grid", gap: space.xxs },
	row: {
		display: "grid",
		gridTemplateColumns: "auto minmax(0, 1fr) auto",
		alignItems: "center",
		columnGap: space.sm,
		minHeight: `calc(${density.row} - 4px)`,
		paddingInline: space.xs,
		borderRadius: corner.tag,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		transitionProperty: "opacity",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
	},
	pending: { opacity: 0.55 },
	icon: { color: color.faint, flexShrink: 0 },
	link: {
		position: "relative",
		display: "flex",
		alignItems: "baseline",
		gap: space.sm,
		minWidth: 0,
		color: color.fg,
		textDecoration: "none",
		fontSize: font.sm,
		// a finger's tap reaches the row's height and past it, the line of text alone is too short
		"--tap": { default: "100%", "@media (pointer: coarse)": "44px" },
		"::before": {
			content: '""',
			position: "absolute",
			insetInline: 0,
			top: "50%",
			height: "var(--tap)",
			translate: "0 -50%",
		},
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
		borderRadius: `calc(${corner.tag} - 2px)`,
	},
	title: {
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontWeight: weight.medium,
		textDecoration: {
			default: "none",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": "underline" },
		},
	},
	site: { flexShrink: 0, color: color.muted, fontSize: font.meta },
	empty: { margin: 0, color: color.faint, fontSize: font.sm },
	form: { display: "grid", gap: space.sm },
	actions: { display: "flex", gap: space.sm },
	// the one small control while quiet: dim at rest, the text's own color on hover and keyboard focus
	quiet: {
		color: {
			default: color.muted,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
			":focus-visible": color.fg,
		},
	},
	alert: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.sm,
		margin: 0,
		color: color.danger,
		fontSize: font.sm,
	},
})

const LinksAgent = /* @__PURE__ */ Agent.contract({
	component: "RecordLinks",
	message: RecordLinksMessage,
	id: (props: RecordLinksProps) => `record-links:${props.id}`,
	label: (_model: RecordLinksModel, props: RecordLinksProps) => `Links on ${props.id}`,
	snapshot: {
		schema: Schema.Struct({
			links: Schema.Array(
				Schema.Struct({ id: Schema.String, title: Schema.String, url: Schema.String }),
			),
		}),
		from: (_model, props) => ({
			links: props.links.map((l) => ({ id: l.id, title: titleOf(l), url: l.url })),
		}),
	},
	actions: {
		ClickedRemove: {
			description: "Remove a link from the record, by its id",
			enabled: (model, props) => props.can.includes("detach") && inFlight(props, model) === null,
			check: (_model, props, m: { readonly link: string }) =>
				props.links.some((l) => l.id === m.link) ? undefined : `There's no link ${m.link}.`,
		},
	},
})

/** The address field takes focus as the form opens. */
const FocusOnMount = /* @__PURE__ */ Mount.make(
	"RecordLinks.FocusOnMount",
	{ args: {} },
	(node: HTMLElement) =>
		Effect.sync(() => node.focus({ preventScroll: true })).pipe(Effect.as(Component.noop)),
)

const GlobeIcon = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({
			width: "14",
			height: "14",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.8",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
			...sx(styles.icon),
		})
		.children(h.path.attrs({ d: iconPaths.globe }))

const LinkIcon = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({
			width: "15",
			height: "15",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.65",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
		})
		.children(h.path.attrs({ d: iconPaths.link }))

export const RecordLinks = /* @__PURE__ */ Html.component(RecordLinksLogic).make({
	subscriptions: ($) => [LinksAgent($)],
	view: (h, model) => {
		const props = h.props
		const links = shownLinks(props, model)
		const busy = inFlight(props, model) !== null
		const refused = refusal(props, model)
		const form = `record-links-${props.id.replaceAll(/[^\w-]/gu, "-")}`
		// quiet with nothing attached: the one control that starts a link, and no words
		const small = props.quiet === true && links.length === 0
		return h.div.attrs(sx(styles.section)).children(
			links.length === 0
				? small
					? null
					: h.p.attrs(sx(styles.empty)).children(t(h, "recordLinks.none"))
				: h.ul.attrs({ "aria-label": t(h, "recordLinks.links"), ...sx(styles.list) }).children(
						...links.map((link) =>
							h.li
								.key(link.id)
								.attrs({
									"aria-busy": link.pending === true ? "true" : undefined,
									...sx(styles.row, link.pending === true && styles.pending),
								})
								.children(
									GlobeIcon(h),
									h.a
										.attrs({
											href: link.url,
											target: "_blank",
											rel: "noopener noreferrer",
											title: link.url,
											...sx(styles.link),
										})
										.children(
											h.span.attrs(sx(styles.title)).children(titleOf(link)),
											h.span.attrs(sx(styles.site)).children(siteOf(link.url)),
										),
									props.can.includes("detach") && link.pending !== true
										? Button(h, { size: "sm", emphasis: "ghost" })
												.attrs({
													"aria-label": t(h, "recordLinks.removeTitle", { title: titleOf(link) }),
												})
												.disabled(busy)
												.on("click", RecordLinksMessage.ClickedRemove({ link: link.id }))
												.children(t(h, "recordLinks.remove"))
										: h.span.attrs({ "aria-hidden": "true" }),
								),
						),
					),
			refused !== null &&
				h.p
					.attrs({ role: "alert", ...sx(styles.alert) })
					.children(
						refused,
						model.sent?._tag === "Attach" &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", RecordLinksMessage.ClickedEditAgain())
								.children(t(h, "recordLinks.editAgain")),
					),
			props.can.includes("attach") &&
				(model.adding
					? h.form
							.attrs(sx(styles.form))
							.on("submit", RecordLinksMessage.SubmittedLink(), { preventDefault: true })
							.children(
								FormField(
									h,
									{
										id: `${form}-url`,
										label: t(h, "recordLinks.address"),
										...(model.invalid ? { error: t(h, "recordLinks.notAnAddress") } : {}),
									},
									(attrs) =>
										// text, not url: the browser would refuse "code.example/…", which we complete
										Input(h)
											.attrs({
												...attrs,
												type: "text",
												inputmode: "url",
												spellcheck: "false",
												autocapitalize: "off",
												autocomplete: "off",
												placeholder: t(h, "recordLinks.https"),
											})
											.onMount(FocusOnMount())
											.value(model.url)
											.on("input", ({ value }) => RecordLinksMessage.ChangedUrl({ url: value }))
											.on("keydown", ({ key }) =>
												key === "Escape" ? RecordLinksMessage.ClickedCancel() : undefined,
											),
								),
								FormField(
									h,
									{ id: `${form}-title`, label: t(h, "recordLinks.title"), optional: true },
									(attrs) =>
										Input(h)
											.attrs({ ...attrs, autocomplete: "off" })
											.value(model.title)
											.on("input", ({ value }) => RecordLinksMessage.ChangedTitle({ title: value }))
											.on("keydown", ({ key }) =>
												key === "Escape" ? RecordLinksMessage.ClickedCancel() : undefined,
											),
								),
								h.div
									.attrs(sx(styles.actions))
									.children(
										Button(h, { size: "sm", emphasis: "outline", type: "submit" })
											.disabled(busy)
											.children(t(h, "recordLinks.attach")),
										Button(h, { size: "sm", emphasis: "ghost" })
											.on("click", RecordLinksMessage.ClickedCancel())
											.children(t(h, "recordLinks.cancel")),
									),
							)
					: h.div.attrs(sx(styles.actions)).children(
							small
								? Button(h, { size: "sm", emphasis: "ghost", style: styles.quiet })
										.attrs({
											"aria-label": t(h, "recordLinks.add"),
											title: t(h, "recordLinks.add"),
										})
										.disabled(busy)
										.on("click", RecordLinksMessage.ClickedAdd())
										.children(LinkIcon(h))
								: Button(h, { size: "sm", emphasis: "ghost" })
										.disabled(busy)
										.on("click", RecordLinksMessage.ClickedAdd())
										.children(t(h, "recordLinks.add")),
						)),
		)
	},
})

import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import * as Agent from "./agent/Agent.ts"
import { formatTime } from "./domain/Time.ts"
import {
	ApprovalLogic,
	ApprovalMessage,
	answerable,
	answeredLabel,
	dismissChoice,
	orderedChoices,
	primaryChoice,
	refusalOf,
	sending,
} from "./Approval.core.ts"
import type { ApprovalChoice, ApprovalModel, ApprovalProps } from "./Approval.core.ts"
import { buttonStyle } from "./Button.ts"
import { Avatar } from "./Glyph.ts"
import { Kbd } from "./Kbd.ts"
import { sx } from "./Sx.ts"
import { tint } from "./tints.stylex.ts"
import {
	color,
	corner,
	density,
	elevation,
	font,
	leading,
	motion,
	space,
	stroke,
	tracking,
	weight,
	family,
} from "./tokens.stylex.ts"
import { labels } from "./Locale.ts"
import { approvalLabels } from "./locale/en/approval.ts"

const { t } = labels(approvalLabels)

// Approval: the question before a risky action runs. It shows the exact action (what, where, to
// whom, with what content), who asked, who may answer, the choices this product offers (allow
// once, always allow, not now, edit rule; approve and deny; approve and post...), when it expires,
// and once answered, the outcome and who answered.
//
// One card: a header (the tool's icon and the title, who asks under it), the arguments as a plain
// key and value grid, and one footer with the answer. The dismissing choice is outlined, others soft; only
// the main one is solid. While focus is inside the card, ⌘↵ (Ctrl+↵) picks the main one, as its keycap
// says; in a list, only the card with focus shows it. No key denies: Escape, what everyone presses to
// close a menu or a dialog, only shuts an open Details.
//
// As a row (`look: "row"`) it is drawn like the rows of the list under it: no outline or shadow, a
// hairline under it, the rows' own inline padding, and its answers small at the row's end.

export {
	ApprovalChoice,
	ApprovalEvents,
	ApprovalField,
	ApprovalProps,
	ApprovalState,
	dismissChoice,
	primaryChoice,
} from "./Approval.core.ts"

// What it asks and when an answer may go is ./Approval.core.ts, shared with native; this file draws
// it in the browser and adds the keys and the agent contract.

const narrow = "@container approval (max-width: 380px)"
const styles = stylex.create({
	// one surface: header, arguments and footer, divided by a hairline rather than nested boxes
	card: {
		containerName: "approval",
		containerType: "inline-size",
		display: "flex",
		flexDirection: "column",
		minWidth: 0,
		borderRadius: corner.card,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
		boxShadow: elevation.card,
		// clip, not hidden: `hidden` makes the card a scroll container, whose automatic minimum height
		// is 0, so a grid or flex parent that runs out of room squeezes it to its borders
		overflow: "clip",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
	},
	pending: { borderColor: color.lineStrong, boxShadow: elevation.raised },
	header: {
		display: "flex",
		alignItems: "flex-start",
		gap: space.lg,
		padding: `${space.lg} ${space.xl}`,
	},
	toolIcon: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: density.control,
		height: density.control,
		borderRadius: corner.control,
		backgroundColor: color.raised,
		boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.line}`,
		color: color.fg,
	},
	heading: { display: "flex", flexDirection: "column", gap: space.xxs, minWidth: 0 },
	title: {
		margin: 0,
		fontSize: font.base,
		lineHeight: leading.label,
		fontWeight: weight.semibold,
		color: color.fg,
		letterSpacing: tracking.title,
	},
	asker: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: space.sm,
		rowGap: space.xxs,
		minWidth: 0,
		fontSize: font.sm,
		color: color.muted,
	},
	tool: {
		fontFamily: family.mono,
		fontVariantLigatures: "none",
		fontSize: font.xs,
		color: color.faint,
		overflowWrap: "anywhere",
	},
	// a value that names a place: the text's own colour, underlined so it reads as a link
	link: { color: "inherit", textDecorationLine: "underline", textUnderlineOffset: 2 },
	// the arguments: labels and values side by side, no well around them
	fields: {
		display: "grid",
		gridTemplateColumns: {
			default: "minmax(4.5rem, max-content) minmax(0, 1fr)",
			[narrow]: "minmax(0, 1fr)",
		},
		columnGap: space.xl,
		rowGap: { default: space.sm, [narrow]: space.xxs },
		margin: 0,
		paddingBlockStart: 0,
		paddingBlockEnd: space.lg,
		paddingInlineEnd: space.xl,
		paddingInlineStart: { default: `calc(${space.xl} + 32px + ${space.lg})`, [narrow]: space.xl },
	},
	dt: { fontSize: font.sm, lineHeight: leading.body, color: color.faint },
	dd: {
		margin: 0,
		marginBlockEnd: { default: 0, [narrow]: { default: space.sm, ":last-child": 0 } },
		fontSize: font.sm,
		lineHeight: leading.body,
		color: color.fg,
		overflowWrap: "anywhere",
		minWidth: 0,
	},
	code: {
		margin: 0,
		paddingBlock: space.sm,
		paddingInline: space.md,
		borderRadius: corner.control,
		backgroundColor: color.raised,
		fontFamily: family.mono,
		fontVariantLigatures: "none",
		fontSize: font.xs,
		lineHeight: leading.body,
		whiteSpace: "pre-wrap",
		maxHeight: 200,
		overflow: "auto",
		overscrollBehavior: "contain",
	},
	// the card is the page: the page scrolls, not a box in it
	codeFull: { maxHeight: "none" },
	long: { whiteSpace: "pre-wrap" },
	// the request word for word, closed until asked for: quiet, in line with the facts
	details: {
		paddingBlockEnd: space.lg,
		paddingInlineEnd: space.xl,
		paddingInlineStart: { default: `calc(${space.xl} + 32px + ${space.lg})`, [narrow]: space.xl },
	},
	// Details is a quiet button that shows the request under it and says whether it is open; its
	// chevron turns when it is
	detailsToggle: { gap: space.xs, color: { default: color.faint, ":hover": color.muted } },
	detailsChevron: {
		flexShrink: 0,
		transitionProperty: "transform",
		transitionDuration: motion.move,
		transitionTimingFunction: motion.easeOut,
		transform: {
			default: "rotate(0deg)",
			[stylex.when.ancestor('[aria-expanded="true"]')]: "rotate(180deg)",
		},
	},
	detailsOpen: { marginBlockStart: space.sm },
	detailsLine: {
		display: "flex",
		alignItems: "baseline",
		columnGap: space.sm,
		minWidth: 0,
	},
	also: { fontSize: font.sm, color: color.muted, minWidth: 0, overflowWrap: "anywhere" },
	// what to watch for, between the title and the action's details
	warnings: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		listStyle: "none",
		marginBlock: 0,
		marginBlockEnd: space.lg,
		marginInlineEnd: space.xl,
		marginInlineStart: { default: `calc(${space.xl} + 32px + ${space.lg})`, [narrow]: space.xl },
		paddingBlock: space.sm,
		paddingInline: space.md,
		borderRadius: corner.control,
		backgroundColor: tint.warningWash,
	},
	warning: {
		display: "flex",
		alignItems: "flex-start",
		gap: space.sm,
		fontSize: font.sm,
		lineHeight: leading.body,
		color: color.fg,
		overflowWrap: "anywhere",
		minWidth: 0,
	},
	warningIcon: { flexShrink: 0, marginBlockStart: 3, color: color.warning },
	footer: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.sm,
		minHeight: 32,
		padding: `${space.md} ${space.xl}`,
		borderTopWidth: stroke.hairline,
		borderTopStyle: "solid",
		borderTopColor: color.line,
		backgroundColor: color.raised,
	},
	// the card is the page, and may be longer than the window: its answers stay in reach of a thumb
	footerFull: { position: "sticky", insetBlockEnd: 0 },
	note: { fontSize: font.sm, color: color.faint },
	refusal: {
		flexBasis: "100%",
		margin: 0,
		fontSize: font.sm,
		color: color.danger,
		overflowWrap: "anywhere",
	},
	outcome: {
		display: "inline-flex",
		alignItems: "baseline",
		gap: space.sm,
		fontSize: font.sm,
		color: color.muted,
	},
	// on the first line when the outcome wraps
	dot: {
		flexShrink: 0,
		width: 6,
		height: 6,
		borderRadius: corner.pill,
		backgroundColor: color.faint,
		transform: "translateY(-1px)",
	},
	approved: { backgroundColor: color.success },
	buttons: {
		display: "flex",
		flexWrap: "wrap",
		justifyContent: "flex-end",
		alignItems: "center",
		gap: space.sm,
		marginInlineStart: "auto",
		width: { default: "auto", [narrow]: "100%" },
		position: "relative",
	},
	// over the answers for the first moment they stand where they do: a press meant for what stood
	// there before, or the second of two on the card above, never answers a card nobody has read. The
	// keyboard has no such slip, and is let through
	guard: {
		position: "absolute",
		inset: 0,
		pointerEvents: "none",
		animationName: stylex.keyframes({
			from: { pointerEvents: "auto" },
			to: { pointerEvents: "auto" },
		}),
		animationDuration: "500ms",
	},
	// each button its word's width, at every width: on a narrow card they take a line of their own, at
	// its right, not a bar across it (SEEN: a full-width filled Approve read as a banner, not a button)
	choice: {
		gap: space.sm,
		minBlockSize: { default: null, "@media (pointer: coarse)": density.control },
	},
	// a keycap inside a button: quieter than the label, and gone where there's no keyboard
	cap: { opacity: 0.75, display: { default: "inline-flex", "@media (hover: none)": "none" } },
	// a row of a list: a hairline under it, the inline padding of the list's rows (the list pads the
	// rest, InboxPage `cards`), never wider than the list
	row: {
		boxSizing: "border-box",
		maxWidth: "100%",
		borderRadius: 0,
		borderWidth: 0,
		borderBottomWidth: stroke.hairline,
		borderColor: color.line,
		backgroundColor: "transparent",
		boxShadow: "none",
	},
	rowHeader: {
		paddingBlock: space.md,
		paddingInline: space.sm,
		flexWrap: { default: "nowrap", [narrow]: "wrap" },
	},
	rowHeading: { flexGrow: 1, flexBasis: 0 },
	rowIndent: {
		paddingInlineEnd: space.sm,
		paddingInlineStart: { default: `calc(${space.sm} + 32px + ${space.lg})`, [narrow]: space.sm },
	},
	rowWarnings: {
		marginInlineEnd: space.sm,
		marginInlineStart: { default: `calc(${space.sm} + 32px + ${space.lg})`, [narrow]: space.sm },
	},
	// what is said after an answer, or who may answer, under the facts: no band of its own
	rowFooter: {
		minHeight: 0,
		paddingBlockStart: 0,
		paddingBlockEnd: space.md,
		paddingInline: space.sm,
		borderTopWidth: 0,
		backgroundColor: "transparent",
	},
	// the answers at the header's end, as small as the row's other controls; on a narrow row on a
	// line of their own under the words, which they left two or three words a line
	rowButtons: {
		flexShrink: 0,
		width: "auto",
		flexBasis: { default: "auto", [narrow]: "100%" },
	},
})

const AlertIcon = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({
			width: "14",
			height: "14",
			viewBox: "0 0 24 24",
			fill: "none",
			"aria-hidden": "true",
			...sx(styles.warningIcon),
		})
		.children(
			h.path.attrs({
				d: "M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
				stroke: "currentColor",
				"stroke-width": "2",
				"stroke-linecap": "round",
				"stroke-linejoin": "round",
			}),
		)

const Chevron = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({
			width: "12",
			height: "12",
			viewBox: "0 0 16 16",
			fill: "none",
			"aria-hidden": "true",
			...sx(styles.detailsChevron),
		})
		.children(
			h.path.attrs({
				d: "M4 6l4 4 4-4",
				stroke: "currentColor",
				"stroke-width": "1.4",
				"stroke-linecap": "round",
				"stroke-linejoin": "round",
			}),
		)

const ToolIcon = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({ width: "16", height: "16", viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" })
		.children(
			h.path.attrs({
				d: "M10.1 2.6a3.4 3.4 0 0 0-4.3 4.3L2.6 10.1a1.4 1.4 0 0 0 2 2l3.3-3.2a3.4 3.4 0 0 0 4.3-4.3l-2 2-1.7-.4-.4-1.7 2-2Z",
				stroke: "currentColor",
				"stroke-width": "1.4",
				"stroke-linejoin": "round",
			}),
		)

/**
 * Agents may answer an approval only where the app's allow list says so, and always by naming the
 * action's digest, so an answer can't land on a different action than the one they read.
 */
const ApprovalAgent = Agent.contract({
	component: "Approval",
	message: ApprovalMessage,
	id: (props: ApprovalProps) => `approval:${props.id}`,
	label: (_model: ApprovalModel, props: ApprovalProps) => props.title,
	snapshot: {
		schema: Schema.Struct({
			title: Schema.String,
			state: Schema.String,
			choices: Schema.Array(Schema.String),
			fields: Schema.Array(Schema.String),
			warnings: Schema.Array(Schema.String),
			sending: Schema.Boolean,
			refused: Schema.NullOr(Schema.String),
		}),
		from: (_model, props) => ({
			title: props.title,
			state: props.state._tag,
			choices: props.choices.map((c) => c.id),
			fields: props.fields.map(
				(f) => `${f.label}: ${f.value.length > 160 ? `${f.value.slice(0, 159)}…` : f.value}`,
			),
			warnings: props.warnings ?? [],
			sending: sending(props),
			refused: refusalOf(props),
		}),
	},
	choices: (_model, props) => props.choices.map((c) => ({ value: c.id, label: c.label })),
	actions: {
		ClickedChoice: {
			description: "Answer the approval with one of its choices (see page_query)",
			consequential: true,
			target: (_model, props) => ({ digest: props.digest }),
			enabled: (_model, props) => answerable(props),
			check: (_model, props, message: { readonly choice: string }) =>
				props.choices.some((c) => c.id === message.choice)
					? undefined
					: `${message.choice} isn't one of this approval's choices.`,
		},
	},
})

export const Approval = /* @__PURE__ */ Html.component(ApprovalLogic).make({
	subscriptions: ($) => [ApprovalAgent($)],
	view: (h, model) => {
		const { title, fields, actor, choices, whoMayAnswer, expires, state } = h.props
		const canAnswer = h.props.can.includes("answer")
		const pending = state._tag === "Pending"
		const busy = sending(h.props)
		const refusal = refusalOf(h.props)
		// while an answer travels the buttons stay, held, so nothing jumps
		const showButtons = pending && canAnswer
		const primary = primaryChoice(choices)
		const dismiss = dismissChoice(choices)
		const mac = h.props.mac ?? true
		const modEnter = mac ? "Meta+Enter" : "Control+Enter"
		const answered = answeredLabel(h.props)
		// one of several cards draws no keycap: one shown only with focus held its room empty beside the
		// word, and one that came with focus moved the buttons under a press (SEEN: a Deny pressed after
		// typing a reason grew under the pointer, the press let go over Allow, so neither took it). The
		// keys still work while the card has focus, and the card says so to assistive tech
		const shortcutOf = (c: ApprovalChoice) => (c.id === primary?.id ? "mod+enter" : null)
		const detailsOpen = model.details === "Open"
		const row = h.props.look === "row"
		const listed = row || h.props.listed === true
		const detailsId = h.id("details")
		// secondary choices first, the main one last at the right edge
		const buttons =
			showButtons &&
			h.div.attrs(sx(styles.buttons, row && styles.rowButtons)).children(
				orderedChoices(choices).map((c) => {
					const shortcut = shortcutOf(c)
					return h.button
						.key(c.id)
						.attrs({
							type: "button",
							"aria-keyshortcuts": shortcut === null ? undefined : modEnter,
							...sx(
								...buttonStyle({
									size: "sm",
									tone: c.tone ?? (c.primary === true ? "primary" : "neutral"),
									emphasis:
										c.primary === true
											? "solid"
											: c.id === dismiss?.id
												? row
													? "ghost"
													: "outline"
												: "soft",
									style: styles.choice,
								}),
							),
						})
						.attrs({ "aria-busy": busy && model.chosen === c.id ? "true" : undefined })
						.disabled(busy)
						.on("click", ApprovalMessage.ClickedChoice({ choice: c.id }))
						.children(
							busy && model.chosen === c.id ? `${c.label}…` : c.label,
							!busy &&
								shortcut !== null &&
								!listed &&
								h.span
									.attrs({ "aria-hidden": "true", ...sx(styles.cap) })
									.children(Kbd(h, shortcut, { size: "sm", mac, tone: "inherit" })),
						)
				}),
				// made again, and so in force again, whenever the cards around it change
				h.span
					.key(`guard:${h.props.among ?? ""}`)
					.attrs({ "aria-hidden": "true", ...sx(styles.guard) }),
			)
		return h.section
			.attrs({
				"aria-label": t(h, "approval.approvalTitle", { title }),
				tabindex: showButtons ? "-1" : undefined,
				"aria-keyshortcuts": showButtons && primary !== undefined ? modEnter : undefined,
				...sx(styles.card, pending && styles.pending, row && styles.row, stylex.defaultMarker()),
			})
			.on(
				"keydown",
				({ key, meta, ctrl, composing }) =>
					composing
						? undefined
						: key === "Escape" && detailsOpen
							? ApprovalMessage.PressedEscape()
							: key === "Enter" && (meta || ctrl) && showButtons && primary !== undefined
								? ApprovalMessage.PressedApprove()
								: undefined,
				{ preventDefault: true },
			)
			.children(
				h.header.attrs(sx(styles.header, row && styles.rowHeader)).children(
					h.span.attrs({ "aria-hidden": "true", ...sx(styles.toolIcon) }).children(ToolIcon(h)),
					h.div
						.attrs(sx(styles.heading, row && styles.rowHeading))
						.children(
							h.h3.attrs(sx(styles.title)).children(title),
							h.props.askedAbove !== true &&
								h.div
									.attrs(sx(styles.asker))
									.children(
										Avatar(
											h,
											{ id: actor.id, name: actor.name, agent: actor.kind !== "person" },
											16,
										),
										h.span.children(
											h.props.tool === undefined
												? t(h, "approval.askedBy", { name: actor.name })
												: t(h, "approval.nameWantsTo", { name: actor.name }),
										),
										h.props.tool !== undefined &&
											h.code.attrs(sx(styles.tool)).children(h.props.tool),
									),
						),
					// a row's answers are at its end, on its first line
					row && buttons,
				),
				(h.props.warnings ?? []).length > 0 &&
					h.ul
						.attrs({
							"aria-label": t(h, "approval.headsUp"),
							...sx(styles.warnings, row && styles.rowWarnings),
						})
						.children(
							...(h.props.warnings ?? []).map((w, i) =>
								h.li
									.key(`${i}`)
									.attrs(sx(styles.warning))
									.children(AlertIcon(h), h.span.children(w)),
							),
						),
				fields.length > 0 &&
					h.dl
						.attrs(sx(styles.fields, row && styles.rowIndent))
						.children(
							...fields.flatMap((f) => [
								h.dt.attrs(sx(styles.dt)).children(f.label),
								h.dd
									.attrs(sx(styles.dd))
									.children(
										f.kind === "code"
											? h.pre.attrs({ dir: "auto", ...sx(styles.code) }).children(f.value)
											: f.href !== undefined
												? h.a.attrs({ href: f.href, ...sx(styles.link) }).children(f.value)
												: h.span.attrs(sx(f.kind === "long" && styles.long)).children(f.value),
									),
							]),
						),
				h.props.details !== undefined &&
					h.div.attrs(sx(styles.details, row && styles.rowIndent)).children(
						h.props.inFull !== true &&
							h.div.attrs(sx(styles.detailsLine)).children(
								h.button
									.attrs({
										type: "button",
										"aria-expanded": detailsOpen ? "true" : "false",
										"aria-controls": detailsOpen ? detailsId : undefined,
										...sx(
											...buttonStyle({
												size: "sm",
												emphasis: "ghost",
												style: styles.detailsToggle,
											}),
										),
									})
									.on("click", ApprovalMessage.ClickedDetails())
									.children(t(h, "approval.details"), Chevron(h)),
								// what a yes would also be for, named where the card does not say it
								!detailsOpen &&
									h.props.also !== undefined &&
									h.span
										.attrs(sx(styles.also))
										.children(t(h, "approval.also", { also: h.props.also })),
							),
						(detailsOpen || h.props.inFull === true) &&
							h.pre
								.attrs({
									id: detailsId,
									dir: "auto",
									...sx(
										styles.code,
										h.props.inFull === true && styles.codeFull,
										styles.detailsOpen,
									),
								})
								.children(h.props.details),
					),
				h.div
					.attrs({
						role: "status",
						...sx(
							styles.footer,
							row && styles.rowFooter,
							h.props.inFull === true && styles.footerFull,
						),
					})
					.children(
						pending && expires !== undefined && h.span.attrs(sx(styles.note)).children(expires),
						pending &&
							!canAnswer &&
							h.span
								.attrs(sx(styles.note))
								.children(whoMayAnswer ?? t(h, "approval.someoneElseAnswersThis")),
						state._tag === "Answered" &&
							h.span.attrs(sx(styles.outcome)).children(
								h.span.attrs({
									"aria-hidden": "true",
									...sx(styles.dot, state.choice === primary?.id && styles.approved),
								}),
								`${answered} · ${state.actor.name}${state.at.trim() === "" ? "" : ` · ${formatTime(state.at, h.props)}`}`,
							),
						state._tag === "Expired" &&
							h.span.attrs(sx(styles.outcome)).children(t(h, "approval.expiredWithoutAnAnswer")),
						state._tag === "Retired" && h.span.attrs(sx(styles.outcome)).children(state.reason),
						refusal !== null &&
							h.p.attrs({ role: "alert", ...sx(styles.refusal) }).children(refusal),
						!row && buttons,
					),
			)
	},
})

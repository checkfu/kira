import { formatCost } from "@kira/board/ChartWords"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { CopyButton } from "./CopyButton.ts"
import {
	dateTimeFormat,
	formatNumber,
	formatTokenCount,
	middleTruncate,
	pluralOf,
} from "./domain/Format.ts"
import { sx, liveRegion } from "./Sx.ts"
import { color, corner, font, motion, space, stroke, family } from "./tokens.stylex.ts"
import { DiffStat, sumChanges } from "./DiffStat.ts"
import { formatElapsed, Spinner } from "./ToolCallGroup.ts"
import { countLabel, labels, localeOf, timeZoneOf } from "./Locale.ts"
import { turnFooterLabels } from "./locale/en/turnFooter.ts"
import { RunClockLogic, runElapsed } from "./RunClock.core.ts"
import { iconPaths } from "./icons/paths.ts"

const { t } = labels(turnFooterLabels)

export { formatCost, formatTokenCount }

// Turn Footer: the line under an agent's turn. How long it worked and when it finished, the tokens
// and what they cost, a Copy for the answer, and a chip for each file it changed ("client.ts +12 −4"),
// with the rest folded into "+9 more". While the turn runs the line says so and counts up each second. Chips are
// buttons when the app can open a file; the numbers never truncate, the file names lose their middle.
// With `quoted`, a Quote puts the answer in the composer as a quote; with `branched`, Branch starts a new
// chat that carries the conversation up to this turn. With `rated`, a thumb up and down follow;
// pressing the one given takes it back.
//
//   TurnFooter(h, { key: turn.id, elapsed: 70_000, at: turn.endedAt, timeZone, tokens: 18_600, cost: 0.42,
//     files, copy: answer, openedFile: (path) => Msg.OpenedTurnFile({ path }),
//     rating: turn.feedback, rated: (rating) => Msg.RatedTurn({ turn: turn.id, rating }) })

/** A person's thumb on a turn. */
export type TurnRating = "up" | "down"

export interface TurnFooterFile {
	readonly path: string
	readonly additions: number
	readonly deletions: number
}

export interface TurnFooterOptions<
	M,
	Beside extends View.Input<M, unknown> = never,
	Listening extends View.Input<M, unknown> = never,
> {
	/** names the footer's Copy button among others on the page */
	readonly key: string
	/** milliseconds the turn ran, or has run so far */
	readonly elapsed: number
	/** when it finished, as an ISO time; left out while it runs */
	readonly at?: string | undefined
	/** `notBegun`: its words were never read, so it says no time */
	readonly state?: "running" | "done" | "stopped" | "failed" | "notBegun"
	readonly timeZone?: string
	readonly locale?: string
	/** tokens the turn used, in and out together */
	readonly tokens?: number | undefined
	/** what the tokens cost, in dollars; or in words, where it is not a plain sum ("at least $0.42") */
	readonly cost?: number | string | undefined
	/** the model that answered, by name */
	readonly model?: string | undefined
	readonly files?: ReadonlyArray<TurnFooterFile>
	/** file chips before "+N more"; 2 by default */
	readonly limit?: number
	/** the answer's text, for Copy */
	readonly copy?: string | undefined
	/** pressing a file's chip */
	readonly openedFile?: (path: string) => M
	/** the person's thumb on the turn */
	readonly rating?: TurnRating | undefined
	/** pressing a thumb; "none" takes it back. No thumbs when left out */
	readonly rated?: (rating: TurnRating | "none") => M
	/** pressing Quote: the app adds the answer to its composer's quotes. No Quote when left out */
	readonly quoted?: M
	/** whether the person pinned the answer, and pressing Pin: pressed again it is let go. No Pin when left out */
	readonly pin?: { readonly on: boolean; readonly pressed: M }
	/** pressing Branch: the app starts a new chat from this turn. No Branch when left out */
	readonly branched?: M
	/** what Branch is called, where the app has its own word for it; "Branch from here" when left out */
	readonly branchLabel?: string
	/** pressing Put back: the app puts the files back to before this turn. No such action when left out */
	readonly reverted?: M
	/** pressing Ask again: the app sends what began this turn once more. No such action when left out */
	readonly asked?: M
	/** pressing Edit: the app puts what began this turn in its box, to change and send again. No such action when left out */
	readonly edited?: M
	/** reads the answer aloud: before the actions, and there from the start of the turn */
	readonly listen?: Listening
	/** what the app puts after the actions, in the same row: its reactions */
	readonly beside?: Beside
}

const styles = stylex.create({
	root: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: space.md,
		rowGap: space.xs,
		minWidth: 0,
		color: color.faint,
		fontSize: font.xs,
	},
	facts: {
		display: "inline-flex",
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: space.sm,
		fontVariantNumeric: "tabular-nums",
		whiteSpace: "nowrap",
	},
	sep: { color: color.lineStrong },
	stopped: { color: color.warning },
	failed: { color: color.danger },
	// empty once the turn ends, it takes no gap before the facts
	running: {
		display: { default: "inline-flex", ":empty": "none" },
		alignItems: "center",
		gap: space.xs,
		color: color.muted,
	},
	// what a person does with the answer keeps together: with no room beside the facts it goes under them
	actions: {
		display: "inline-flex",
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: space.md,
		minWidth: 0,
		":empty": { display: "none" },
	},
	copy: { display: "inline-flex" },
	chips: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.xs, minWidth: 0 },
	chip: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.sm,
		maxInlineSize: "100%",
		minBlockSize: { default: 22, "@media (pointer: coarse)": 32 },
		paddingInline: space.sm,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.tag,
		backgroundColor: {
			default: color.panel,
			"@media (hover: hover) and (pointer: fine)": { default: color.panel, ":hover": color.hover },
		},
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.xs,
		textAlign: "start",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	pressable: {
		cursor: "pointer",
		transform: { default: "none", ":active": `scale(${motion.press})` },
		transitionProperty: "transform, background-color",
		transitionDuration: motion.fast,
	},
	name: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontFamily: family.mono,
	},
	thumbs: { display: "inline-flex", alignItems: "center", gap: space.xxs },
	thumb: {
		display: "inline-grid",
		placeItems: "center",
		inlineSize: { default: 24, "@media (pointer: coarse)": 32 },
		blockSize: { default: 24, "@media (pointer: coarse)": 32 },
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
			default: color.faint,
			"@media (hover: hover) and (pointer: fine)": { default: color.faint, ":hover": color.fg },
		},
		cursor: "pointer",
		transform: { default: "none", ":active": `scale(${motion.press})` },
		transitionProperty: "transform, background-color, color",
		transitionDuration: motion.fast,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	thumbOn: { color: color.fg, backgroundColor: color.selected },
})

/** "Working · 12s", counting up each second; the spinner beside it says "Working" to a screen reader, once. */
const RunClock = /* @__PURE__ */ Html.component(RunClockLogic).make({
	view: (h, model) =>
		h.span.attrs({ "aria-hidden": "true" }).children(
			t(h, "turnFooter.workingFormatelapsed", {
				formatElapsed: formatElapsed(runElapsed(model, h.props)),
			}),
		),
})

const timeOf = (iso: string, timeZone: string | undefined, locale: string | undefined) =>
	dateTimeFormat(locale ?? "en-US", {
		hour: "numeric",
		minute: "2-digit",
		...(timeZone === undefined ? {} : { timeZone }),
	}).format(new Date(iso))

const thumb = <M>(
	h: Html.H<M>,
	kind: TurnRating,
	o: Omit<TurnFooterOptions<M>, "beside" | "listen">,
	rated: (rating: TurnRating | "none") => M,
) => {
	const on = o.rating === kind
	return h.button
		.key(kind)
		.attrs({
			type: "button",
			"aria-pressed": on ? "true" : "false",
			"aria-label": kind === "up" ? t(h, "turnFooter.goodTurn") : t(h, "turnFooter.badTurn"),
			title: kind === "up" ? t(h, "turnFooter.goodTurn") : t(h, "turnFooter.badTurn"),
			...sx(styles.thumb, on && styles.thumbOn),
		})
		.on("click", rated(on ? "none" : kind))
		.children(
			h.svg
				.attrs({
					width: "14",
					height: "14",
					viewBox: "0 0 24 24",
					fill: "none",
					stroke: "currentColor",
					"stroke-width": "1.65",
					"stroke-linecap": "round",
					"stroke-linejoin": "round",
					"aria-hidden": "true",
				})
				.children(h.path.attr("d", iconPaths[kind === "up" ? "thumbUp" : "thumbDown"])),
		)
}

/** One thing to do with an answer, as the footer draws its own: for what an app puts in the row. */
export const footerAction = <M>(
	h: Html.H<M>,
	icon: "quote" | "pin" | "branch" | "undo" | "refresh" | "pencil" | "speaker" | "pause" | "square",
	label: string,
	message: M,
	/** for one that stays pressed: whether it is */
	on?: boolean,
) =>
	h.button
		.key(icon)
		.attrs({
			type: "button",
			"aria-label": label,
			title: label,
			"aria-pressed": on === undefined ? undefined : on ? "true" : "false",
			...sx(styles.thumb, on === true && styles.thumbOn),
		})
		.on("click", message)
		.children(
			h.svg
				.attrs({
					width: "14",
					height: "14",
					viewBox: "0 0 24 24",
					fill: "none",
					stroke: "currentColor",
					"stroke-width": "1.65",
					"stroke-linecap": "round",
					"stroke-linejoin": "round",
					"aria-hidden": "true",
				})
				.children(h.path.attr("d", iconPaths[icon])),
		)

export const TurnFooter = <
	M,
	const Beside extends View.Input<M, unknown> = never,
	const Listening extends View.Input<M, unknown> = never,
>(
	h: Html.H<M>,
	o: TurnFooterOptions<M, Beside, Listening>,
) => {
	const state = o.state ?? "done"
	const files = o.files ?? []
	const limit = Math.max(0, o.limit ?? 2)
	const shown = files.slice(0, limit)
	const rest = files.slice(limit)
	const restTotal = sumChanges(rest)
	const locale = localeOf(h, o.locale)
	// the live region stays in one place, outside the facts: empty once the turn ends, it never takes a "·"
	const status = h.span
		.attrs({ role: "status", ...sx(liveRegion.quiet, styles.running) })
		.children(
			state === "running"
				? [
						Spinner(h, "Working"),
						RunClock(h, { key: `clock:${o.key}`, props: { elapsed: o.elapsed } }),
					]
				: null,
		)
	const facts = [
		!(state === "running") &&
			h.span
				.attrs(sx(state === "stopped" && styles.stopped, state === "failed" && styles.failed))
				.children(
					state === "notBegun"
						? t(h, "turnFooter.notBegun")
						: state === "stopped"
							? t(h, "turnFooter.stoppedAfterFormatelapsed", {
									formatElapsed: formatElapsed(o.elapsed),
								})
							: state === "failed"
								? t(h, "turnFooter.failedAfterFormatelapsed", {
										formatElapsed: formatElapsed(o.elapsed),
									})
								: formatElapsed(o.elapsed),
				),
		o.at !== undefined &&
			state !== "running" &&
			state !== "notBegun" &&
			h.time
				.attrs({ datetime: o.at, title: new Date(o.at).toISOString() })
				.children(timeOf(o.at, timeZoneOf(h, o.timeZone), locale)),
		o.model !== undefined && h.span.children(o.model),
		o.tokens !== undefined &&
			h.span
				.attrs({ title: countLabel(h, o.tokens, "token", locale) })
				.children(
					`${formatTokenCount(o.tokens)} ${pluralOf(o.tokens, locale) === "one" ? t(h, "turnFooter.token") : t(h, "turnFooter.tokens")}`,
				),
		o.cost !== undefined &&
			h.span.children(typeof o.cost === "string" ? o.cost : formatCost(o.cost, locale)),
	].filter((f) => f !== false)
	const chip = (file: TurnFooterFile) => {
		const name = file.path.split("/").at(-1) ?? file.path
		const body = [
			h.span.attrs(sx(styles.name)).children(middleTruncate(name, 24)),
			DiffStat(h, { additions: file.additions, deletions: file.deletions }),
		]
		return o.openedFile === undefined
			? h.span
					.key(file.path)
					.attrs({ title: file.path, ...sx(styles.chip) })
					.children(body)
			: h.button
					.key(file.path)
					.attrs({
						type: "button",
						title: t(h, "turnFooter.openPath", { path: file.path }),
						...sx(styles.chip, styles.pressable),
					})
					.on("click", o.openedFile(file.path))
					.children(body)
	}
	return h.div.attrs(sx(styles.root)).children(
		status,
		h.span
			.attrs(sx(styles.facts))
			.children(
				facts.flatMap((fact, i) =>
					i === 0
						? [fact]
						: [h.span.attrs({ "aria-hidden": "true", ...sx(styles.sep) }).children("·"), fact],
				),
			),
		o.listen,
		state !== "running" &&
			h.span.attrs(sx(styles.actions)).children(
				o.copy !== undefined &&
					h.span.attrs(sx(styles.copy)).children(
						CopyButton(h, {
							key: `copy:${o.key}`,
							props: {
								value: o.copy,
								label: t(h, "turnFooter.copy"),
								accessibleName: "Copy the answer",
								emphasis: "quiet",
							},
						}),
					),
				o.asked !== undefined && footerAction(h, "refresh", t(h, "turnFooter.again"), o.asked),
				o.edited !== undefined && footerAction(h, "pencil", t(h, "turnFooter.edit"), o.edited),
				o.quoted !== undefined && footerAction(h, "quote", t(h, "turnFooter.quote"), o.quoted),
				o.pin !== undefined &&
					footerAction(
						h,
						"pin",
						o.pin.on ? t(h, "turnFooter.unpin") : t(h, "turnFooter.pin"),
						o.pin.pressed,
						o.pin.on,
					),
				o.branched !== undefined &&
					footerAction(h, "branch", o.branchLabel ?? t(h, "turnFooter.branch"), o.branched),
				o.reverted !== undefined && footerAction(h, "undo", t(h, "turnFooter.revert"), o.reverted),
				o.rated !== undefined &&
					h.span
						.attrs({
							role: "group",
							"aria-label": t(h, "turnFooter.rateThisTurn"),
							...sx(styles.thumbs),
						})
						.children(thumb(h, "up", o, o.rated), thumb(h, "down", o, o.rated)),
				o.beside,
			),
		files.length > 0 &&
			h.span
				.attrs({
					role: "group",
					"aria-label": t(h, "turnFooter.filesChangedInThis"),
					...sx(styles.chips),
				})
				.children(
					shown.map(chip),
					rest.length > 0 &&
						h.span
							.attrs({ title: rest.map((f) => f.path).join("\n"), ...sx(styles.chip) })
							.children(
								t(h, "turnFooter.formatnumberMore", {
									formatNumber: formatNumber(rest.length, locale),
								}),
								DiffStat(h, restTotal),
							),
				),
	)
}

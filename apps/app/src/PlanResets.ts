import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { comingMoment, sameDay } from "./Dates.ts"
import { ResumeCode, settledAs } from "./Kira.ts"
import { nowOf, nowSource } from "./Now.ts"
import { failed, IDLE, isSaving, restored, SAVING, SaveField, whyOf } from "./Save.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// A session on a person's computer that stopped because their plan has nothing left, above its
// composer: when the plan can be used again, and one press that has the session go on by itself
// then. kira's server holds the wait, so the page may be closed. Nothing goes on without the press.

const styles = stylex.create({
	box: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.sm,
		padding: space.md,
		borderRadius: corner.control,
		backgroundColor: color.panel,
	},
	words: {
		margin: 0,
		flexGrow: 1,
		flexBasis: 200,
		minWidth: 0,
		fontSize: font.sm,
		color: color.muted,
	},
})

const PlanResetsMessage = UiSchema.TaggedEnum({
	Clicked: { resets: Schema.NullOr(Schema.Int) },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

export const PlanResets = Html.component({
	name: "PlanResets",
	props: Schema.Struct({
		id: Schema.String,
		/** when the plan its last turn stopped at can be used again; null where it stopped at none */
		resets: Schema.NullOr(Schema.Int),
		/** when it goes on by itself, once its person asked for that */
		resumesAt: Schema.NullOr(Schema.Int),
		/** whether the viewer is its person, who alone asks for it or calls it off */
		mine: Schema.Boolean,
		/** the computer it is on, by name */
		machine: Schema.String,
	}),
	model: Schema.Struct({ save: SaveField }),
	message: PlanResetsMessage,
	reads: { now: nowSource },
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({ save: restored(model.save) }),
}).make({
	init: () => ({ save: IDLE }),
	update: ($, message) =>
		PlanResetsMessage.match(message, {
			Clicked: ({ resets }) =>
				isSaving($.model.save)
					? $.model
					: $.evolve({ save: SAVING }).run(
							ResumeCode.make({ id: $.props.id, resets }).pipe(
								settledAs((reason) => PlanResetsMessage.Settled({ reason })),
							),
						),
			Settled: ({ reason }) => $.evolve({ save: reason === null ? IDLE : failed(reason) }),
		}),
	view: (h, model) => {
		const { resets, resumesAt, mine, machine } = h.props
		const now = nowOf(h)
		if (now === null || (resumesAt === null && (resets === null || !mine))) {
			return h.div.attrs({ hidden: "" })
		}
		const on = (at: number) => `${sameDay(at, now) ? "at" : "on"} ${comingMoment(at, now)}`
		const why = whyOf(model.save)
		const button = (label: string, to: number | null) =>
			Button(h, { size: "sm", ...(to === null ? { emphasis: "ghost" } : { tone: "accent" }) })
				.disabled(isSaving(model.save))
				.on("click", PlanResetsMessage.Clicked({ resets: to }))
				.children(label)
		const words =
			resumesAt !== null
				? resumesAt <= now
					? `It continues as soon as ${machine} answers. After an hour it stops trying.`
					: `It continues by itself ${on(resumesAt)}.${
							mine
								? ` Writing to it first calls that off, and so does ${machine} being away for an hour after.`
								: ""
						}`
				: resets !== null && resets > now
					? `The plan can be used again ${on(resets)}.`
					: "The plan can be used again."
		return h.section
			.attrs({ "aria-label": "Plan limit", ...sx(styles.box) })
			.children(
				h.p.attrs({ role: "status", ...sx(styles.words) }).children(words),
				mine &&
					(resumesAt !== null
						? button("Don't continue", null)
						: resets !== null &&
							button(resets > now ? `Continue ${on(resets)}` : "Continue now", resets)),
				why !== null && InlineNotice(h, { tone: "danger", text: why }),
			)
	},
})

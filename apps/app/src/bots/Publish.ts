import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { EditHostedBot, settledAs } from "../Kira.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { part } from "./parts.ts"

// What goes with a shared bot: a line on what it is for, and a draft of its instructions that waits
// for Publish, so teammates never get half of an edit. Whoever may change the bot may publish it.

const PublishMessage = UiSchema.TaggedEnum({
	TypedPurpose: { value: Schema.String },
	ClickedSavePurpose: {},
	ClickedDraft: { action: Schema.Literals(["publish", "discard"]), draft: Schema.String },
	DraftSettled: { reason: Schema.NullOr(Schema.String), discarded: Schema.NullOr(Schema.String) },
	UndidDiscard: {},
	PutBack: { reason: Schema.NullOr(Schema.String) },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	box: { display: "flex", flexDirection: "column", gap: 8 },
	// what it is for stands apart from the instructions above it
	root: { marginBlockStart: 16 },
	draft: {
		margin: 0,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		fontSize: font.sm,
		color: color.fg,
		paddingInline: 12,
		paddingBlock: 8,
		borderWidth: 1,
		borderStyle: "dashed",
		borderColor: color.line,
		borderRadius: 8,
	},
	buttons: { display: "flex", gap: 8, alignItems: "center" },
})

const PURPOSE_LABEL = "What it is for"

export const Publish = Html.component({
	name: "BotPublish",
	props: Schema.Struct({
		bot: Schema.String,
		name: Schema.String,
		purpose: Schema.String,
		/** a draft of its instructions that is not published, or none */
		draft: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({
		purpose: Schema.NullOr(Schema.String),
		asked: Asked,
		/** the draft last discarded here, to put back */
		discarded: Schema.NullOr(Schema.String),
	}),
	message: PublishMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
}).make({
	init: () => ({ purpose: null, asked: IDLE, discarded: null }),
	update: ($, message) => {
		const settled = settledAs((reason) => PublishMessage.Settled({ reason }))
		return PublishMessage.match(message, {
			TypedPurpose: ({ value }) => $.evolve({ purpose: value }),
			ClickedSavePurpose: () =>
				$.model.purpose === null || isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							EditHostedBot.make({
								id: $.props.bot,
								edit: { purpose: $.model.purpose.trim() },
							}).pipe(settled),
						),
			ClickedDraft: ({ action, draft }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY, discarded: null }).run(
							EditHostedBot.make({
								id: $.props.bot,
								edit: action === "publish" ? { publish: draft } : { discard: draft },
							}).pipe(
								settledAs((reason) =>
									PublishMessage.DraftSettled({
										reason,
										discarded: action === "discard" && reason === null ? draft : null,
									}),
								),
							),
						),
			DraftSettled: ({ reason, discarded }) => $.evolve({ asked: ended(reason), discarded }),
			UndidDiscard: () =>
				isBusy($.model.asked) || $.model.discarded === null
					? $.model
					: $.evolve({ asked: BUSY }).run(
							EditHostedBot.make({
								id: $.props.bot,
								edit: { instructions: $.model.discarded },
							}).pipe(settledAs((reason) => PublishMessage.PutBack({ reason }))),
						),
			PutBack: ({ reason }) =>
				reason === null
					? $.evolve({ asked: IDLE, discarded: null })
					: $.evolve({ asked: ended(reason) }),
			Settled: ({ reason }) =>
				reason === null
					? $.evolve({ asked: IDLE, purpose: null })
					: $.evolve({ asked: ended(reason) }),
		})
	},
	view: (h, model) => {
		const failed = failureOf(model.asked)
		const purpose = model.purpose ?? h.props.purpose
		return h.div.attrs(sx(styles.box, styles.root)).children(
			h.form
				.attrs({ "aria-label": "What it is for", ...sx(styles.box) })
				.on("submit", PublishMessage.ClickedSavePurpose())
				.children(
					FormField(h, { id: `purpose-${h.props.bot}`, label: PURPOSE_LABEL }, (attrs) =>
						Input(h, { size: "sm" })
							.attrs({
								...attrs,
								maxLength: "140",
								placeholder: "Reviews pull requests for the web team.",
							})
							.value(purpose)
							.on("input", ({ value }) => PublishMessage.TypedPurpose({ value })),
					),
					model.purpose !== null &&
						model.purpose.trim() !== h.props.purpose &&
						Button(h, { size: "sm" })
							.attrs({ type: "submit", disabled: isBusy(model.asked) ? "" : undefined })
							.children("Save"),
				),
			h.props.draft !== null &&
				h.div.attrs({ "aria-label": "A draft, not published", ...sx(styles.box) }).children(
					h.p
						.attrs(sx(part.hint))
						.children(
							`A draft of what ${h.props.name} should do. A teammate may have written it: read it before you publish it. Until then teammates get the published words.`,
						),
					h.p.attrs(sx(styles.draft)).children(h.props.draft),
					h.div.attrs(sx(styles.buttons)).children(
						Button(h, { size: "sm" })
							.on("click", PublishMessage.ClickedDraft({ action: "publish", draft: h.props.draft }))
							.children("Publish"),
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", PublishMessage.ClickedDraft({ action: "discard", draft: h.props.draft }))
							.children("Discard draft"),
					),
				),
			h.props.draft === null &&
				model.discarded !== null &&
				h.div.attrs(sx(styles.buttons)).children(
					h.span.attrs({ role: "status", ...sx(part.hint) }).children("Draft discarded."),
					Button(h, { size: "sm", emphasis: "ghost" })
						.attrs({ disabled: isBusy(model.asked) ? "" : undefined })
						.on("click", PublishMessage.UndidDiscard())
						.children("Undo"),
				),
			// before any edit there is no draft to show: said where it will be, so sharing shows what it does
			h.props.draft === null &&
				h.p
					.attrs(sx(part.hint))
					.children(
						`Teammates read its published instructions. A change you make to them waits here as a draft, with Publish and Discard, until you publish it.`,
					),
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
		)
	},
})

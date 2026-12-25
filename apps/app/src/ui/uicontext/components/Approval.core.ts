import { Component, UiSchema } from "effect/ui"
import { Effect, Schema } from "effect"
import { Actor } from "./domain/Actor.ts"
import {
	ApprovalChoice,
	ApprovalField,
	ApprovalState,
	dismissChoice,
	primaryChoice,
} from "./domain/Approval.ts"
import { Outcome } from "./domain/Outcome.ts"
import { Can } from "./domain/Permission.ts"
import { localeSource } from "./locale/key.ts"
import { themeSource } from "./theme/key.ts"

// The approval's core: what it asks, which answers it offers, and when an answer may go. It runs on
// any host. The browser draws it as a card with keycaps (./Approval.ts), native as a card with
// buttons a thumb can reach (./native/Approval.ts).

export { ApprovalChoice, ApprovalField, ApprovalState, dismissChoice, primaryChoice }

export const ApprovalProps = /* @__PURE__ */ Schema.Struct({
	/** identifies the request, for agents and for the outcome */
	id: Schema.String,
	/** what will happen, as a sentence: "Send this email to finance@example.com" */
	title: Schema.String,
	/** the exact action: where, to whom, with what content */
	fields: Schema.Array(ApprovalField),
	/** identifies this exact action (operation, target, payload); an answer applies only to it */
	digest: Schema.String,
	/** who asked: the agent (or person) that wants to take the action */
	actor: Actor,
	/** who asked is said above, for several at once: this one does not say it again */
	askedAbove: Schema.optional(Schema.Boolean),
	/** the tool it would call, shown small under the title: "issues.update" */
	tool: Schema.optional(Schema.String),
	/**
	 * the request word for word, as the system holds it, behind a quiet Details under the facts:
	 * for whoever wants to check it, without it being what the card says
	 */
	details: Schema.optional(Schema.String),
	/** what `details` holds that the facts do not say, named beside it: "Title, Folder" */
	also: Schema.optional(Schema.String),
	/** the card is the page, not one among others: `details` stands open, with nothing to fold it */
	inFull: Schema.optional(Schema.Boolean),
	/** the cards it stands among, by id: once they change, its answers take no press for a moment */
	among: Schema.optional(Schema.String),
	/** the answers to offer, such as Allow once and Deny; one may be primary */
	choices: Schema.Array(ApprovalChoice),
	/** "answer" when this person may answer; without it, `whoMayAnswer` says who can */
	can: Can(["answer"]),
	/** shown to people who can't answer: "Only workspace admins can approve this." */
	whoMayAnswer: Schema.optional(Schema.String),
	/** what to watch for before answering, one sentence each: "It can't be unsent." */
	warnings: Schema.optional(Schema.Array(Schema.String)),
	/** already formatted: "Expires in 30 minutes" */
	expires: Schema.optional(Schema.String),
	/** whether the request is pending, answered (with the choice and who made it), expired or retired */
	state: ApprovalState,
	/** one of several cards: its buttons draw no keycap, and its keys work while it has focus */
	listed: Schema.optional(Schema.Boolean),
	/**
	 * How it is drawn: a card of its own (the default), or a row of a list, as the rows under it are
	 * drawn: no outline, a hairline under it, its answers small at the row's end. A row is listed.
	 */
	look: Schema.optional(Schema.Literals(["card", "row"])),
	/** ⌘ on a Mac, Ctrl elsewhere, for the keycaps; true by default */
	mac: Schema.optional(Schema.Boolean),
	/** formats the answer's ISO time; the reader's own when left out */
	locale: Schema.optional(Schema.String),
	/** the time zone for the answer's time; the reader's own when left out */
	timeZone: Schema.optional(Schema.String),
	/**
	 * The app's answer to `RequestedPick`, by this approval's `id`. Pending holds the buttons while the answer
	 * travels; Refused shows the reason and lets the person answer again. Accepted needs nothing:
	 * pass the new `state`.
	 */
	outcome: Schema.optional(Schema.NullOr(Outcome)),
})
export type ApprovalProps = typeof ApprovalProps.Type

/** The request word for word, behind the card's Details: shut, or open to read. */
export const DetailsShown = /* @__PURE__ */ Schema.Literals(["Shut", "Open"])

export const ApprovalModel = /* @__PURE__ */ Schema.Struct({
	/** the choice last sent, to mark while it travels */
	chosen: Schema.NullOr(Schema.String),
	details: DetailsShown.pipe(Schema.withDecodingDefaultKey(Effect.succeed("Shut" as const))),
})
export type ApprovalModel = typeof ApprovalModel.Type

export const ApprovalMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	ClickedChoice: { choice: Schema.String },
	/** ⌘↵ (Ctrl+↵) inside the card: the main choice */
	PressedApprove: {},
	/** the Details line, pressed: it opens or shuts */
	ClickedDetails: {},
	/** Escape inside the card while Details is open: it shuts, and nothing is answered */
	PressedEscape: {},
})
export type ApprovalMessage = typeof ApprovalMessage.Type

export const ApprovalEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** the person picked one of `choices`, by its id */
	RequestedPick: { choice: Schema.String },
})

/** The answer is on its way: the app passed a pending outcome for this approval's id. */
export const sending = (props: ApprovalProps) =>
	props.outcome?._tag === "Pending" && props.outcome.request === props.id
/** The app couldn't take the answer: why, to show under the buttons. */
export const refusalOf = (props: ApprovalProps) =>
	props.outcome?._tag === "Refused" &&
	props.outcome.request === props.id &&
	props.state._tag === "Pending"
		? props.outcome.reason
		: null
/** The person may answer now: allowed, still pending, and no answer travelling. */
export const answerable = (props: ApprovalProps) =>
	props.can.includes("answer") && props.state._tag === "Pending" && !sending(props)

/** The choices in the order they show: secondary ones first, the main one last. */
export const orderedChoices = (choices: ReadonlyArray<ApprovalChoice>) => [
	...choices.filter((c) => c.primary !== true),
	...choices.filter((c) => c.primary === true),
]

/** How the answer reads once given: the choice's `answered`, else its label. */
export const answeredLabel = (props: ApprovalProps) => {
	const state = props.state
	if (state._tag !== "Answered") {
		return null
	}
	const choice = props.choices.find((c) => c.id === state.choice)
	return choice?.answered ?? choice?.label ?? state.choice
}

const ApprovalDefinition = /* @__PURE__ */ Component.define({
	name: "Approval",
	props: ApprovalProps,
	model: ApprovalModel,
	message: ApprovalMessage,
	events: ApprovalEvents,
	reads: { locale: localeSource, theme: themeSource },
	/** `beforeAnswer`: what goes with an answer, such as a field for why not, right over the answers */
	slots: ["beforeAnswer"],
})

/**
 * The approval with no view: hosts finish it with `Html.component(ApprovalLogic)` or
 * `Native.component(ApprovalLogic)`.
 */
export const ApprovalLogic = ApprovalDefinition.logic({
	init: () => ({ chosen: null, details: "Shut" as const }),
	update: ($, message) =>
		ApprovalMessage.match(message, {
			// a second press while the first answer travels does nothing
			ClickedChoice: ({ choice }) =>
				answerable($.props) && $.props.choices.some((c) => c.id === choice)
					? $.evolve({ chosen: choice }).emit(ApprovalEvents.RequestedPick({ choice }))
					: $.model,
			PressedApprove: () => {
				if (!answerable($.props)) {
					return $.model
				}
				const choice = primaryChoice($.props.choices)
				return choice === undefined
					? $.model
					: $.evolve({ chosen: choice.id }).emit(
							ApprovalEvents.RequestedPick({ choice: choice.id }),
						)
			},
			ClickedDetails: () => $.evolve({ details: $.model.details === "Open" ? "Shut" : "Open" }),
			// Escape never answers: it is what everyone presses to close a menu or a dialog
			PressedEscape: () => $.evolve({ details: "Shut" }),
		}),
})

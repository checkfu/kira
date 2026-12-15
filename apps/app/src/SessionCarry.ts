import { FRESH_MOST } from "@kira/board/CarryWords"
import type { CarryFailed, CarryHow, CarryShown } from "@kira/board/CarryWords"
import * as stylex from "@stylexjs/stylex"
import { Effect, Layer, Option, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { call } from "./CodeRun.ts"
import { CodeGet } from "./kira/Code.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Textarea } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// A session on a person's machine whose agent is gone and whose worktree is not: its owner has its tool
// started there again, in the same session, going on with their conversation or fresh.

/** The machine's owner has a session carried on where its agent left it. */
export class CarryHere extends AppCommand.Service<CarryHere>()("kira/CarryHere", {
	args: { id: Schema.String, prompt: Schema.NullOr(Schema.String), fresh: Schema.Boolean },
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	invalidates: () => [CodeGet],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const random = yield* SecureRandom.SecureRandom
			return ({ id, prompt, fresh }) =>
				Effect.gen(function* () {
					const ask = `carry_${(yield* random.uuidV4()).replaceAll("-", "")}`
					const how: CarryHow = fresh ? { _tag: "Fresh", prompt } : { _tag: "Continue" }
					yield* call(
						http,
						HttpClientRequest.post(`/api/code/sessions/${id}/carry`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ id: ask, how }),
						),
						Schema.Unknown,
					)
				})
		}),
	)
}

/** They take it back, while the machine has not answered. */
export class DontCarry extends AppCommand.Service<DontCarry>()("kira/DontCarry", {
	args: { id: Schema.String },
	success: Schema.Void,
	error: Schema.String,
	invalidates: () => [CodeGet],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					Effect.asVoid(
						call(http, HttpClientRequest.delete(`/api/code/sessions/${id}/carry`), Schema.Unknown),
					),
		),
	)
}

export const CarryLayers = Layer.mergeAll(
	CarryHere.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto)),
	DontCarry.layer,
)

const styles = stylex.create({
	root: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		minWidth: 0,
		marginBlockEnd: space.sm,
	},
	words: {
		margin: 0,
		fontSize: font.sm,
		lineHeight: 1.5,
		color: color.muted,
		overflowWrap: "anywhere",
	},
	ends: { display: "flex", flexWrap: "wrap", gap: space.xs },
})

interface Where {
	readonly tool: string
	readonly machine: string
}

/** Why it was not carried on, in words. */
export const notCarriedWords = (why: CarryFailed, { tool, machine }: Where): string => {
	switch (why) {
		case "worktree_missing": {
			return `This session's worktree is gone from ${machine}, so it can't be carried on there. No new one was made.`
		}
		case "agent_there": {
			return `${tool} is running there after all. Write to it in its terminal.`
		}
		case "tool_missing": {
			return `${tool} could not be started on ${machine}. Check that it is installed there, then try again.`
		}
		case "other": {
			return `This could not be carried on. The connector on ${machine} says why.`
		}
	}
}

/** What is said before its owner chooses. */
const offerWords = (
	offered: NonNullable<CarryShown["offered"]>,
	{ tool, machine }: Where,
): string =>
	offered === "ended"
		? `Its files are still on ${machine}, so ${tool} can carry on there, in this session.`
		: `${tool} seems to be gone from this terminal, as after a restart of ${machine}: what runs here now may be only a shell. Carrying on closes it.`

const CarryMessage = UiSchema.TaggedEnum({
	PressedContinue: {},
	PressedFresh: {},
	Typed: { text: Schema.String },
	PressedStart: {},
	PressedCancel: {},
	PressedTakeBack: {},
	Settled: { error: Schema.NullOr(Schema.String) },
})

export const SessionCarry = Html.component({
	name: "SessionCarry",
	props: Schema.Struct({
		id: Schema.String,
		tool: Schema.String,
		machine: Schema.String,
		/** whether its machine is connected */
		up: Schema.Boolean,
	}),
	model: Schema.Struct({
		/** the words of a fresh start being written; null while none are */
		writing: Schema.NullOr(Schema.String),
		/** a press is on its way: no second one meanwhile */
		sending: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: CarryMessage,
	queries: { detail: { query: CodeGet, args: ({ props }) => ({ id: props.id }) } },
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({ ...model, sending: false }),
}).make({
	init: () => ({ writing: null, sending: false, error: null }),
	update: ($, message) => {
		const { id } = $.props
		const settled = Command.match({
			onSuccess: () => CarryMessage.Settled({ error: null }),
			onFailure: (error: string) => CarryMessage.Settled({ error }),
		})
		const carries = (fresh: boolean, prompt: string | null) =>
			$.model.sending
				? $.model
				: $.evolve({ sending: true, error: null }).run(
						CarryHere.make({ id, fresh, prompt }).pipe(settled),
					)
		return CarryMessage.match(message, {
			PressedContinue: () => carries(false, null),
			PressedFresh: () => $.evolve({ writing: "", error: null }),
			Typed: ({ text }) => $.evolve({ writing: text }),
			PressedStart: () => {
				const words = $.model.writing?.trim() ?? ""
				return carries(true, words === "" ? null : words)
			},
			PressedCancel: () => $.evolve({ writing: null, error: null }),
			PressedTakeBack: () =>
				$.model.sending
					? $.model
					: $.evolve({ sending: true, error: null }).run(DontCarry.make({ id }).pipe(settled)),
			// what was written stays when it could not be sent
			Settled: ({ error }) =>
				$.evolve({ sending: false, error, writing: error === null ? null : $.model.writing }),
		})
	},
	view: (h, model) => {
		const { tool, machine, up } = h.props
		const carry = Option.getOrUndefined(AsyncResult.value(h.queries.detail))?.carry
		if (carry === undefined || !carry.yours || (!carry.asked && carry.offered === null)) {
			return h.div.attrs({ hidden: "" })
		}
		const words = (text: string) =>
			h.p.attrs({ role: "status", ...sx(styles.words) }).children(text)
		const error = model.error !== null && InlineNotice(h, { tone: "danger", text: model.error })
		const root = h.section.attrs({ "aria-label": "Carry on here", ...sx(styles.root) })
		if (carry.asked) {
			return root.children(
				words(
					up
						? `Starting ${tool} again on ${machine}.`
						: `${machine} is offline. ${tool} starts there again when it is back.`,
				),
				h.div
					.attrs(sx(styles.ends))
					.children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.disabled(model.sending)
							.on("click", CarryMessage.PressedTakeBack())
							.children("Cancel"),
					),
				error,
			)
		}
		const { offered, failed } = carry
		if (model.writing !== null) {
			return root.children(
				h.form
					.attrs(sx(styles.root))
					.on("submit", CarryMessage.PressedStart(), { preventDefault: true })
					.children(
						Textarea(h)
							.attrs({
								"aria-label": `What should ${tool} do?`,
								placeholder: `What should ${tool} do? It sees the files as they are, not what was said before.`,
								rows: "3",
								maxlength: String(FRESH_MOST),
							})
							.value(model.writing)
							.on("input", ({ value }) => CarryMessage.Typed({ text: value })),
						h.div.attrs(sx(styles.ends)).children(
							Button(h, { size: "sm", type: "submit" })
								.disabled(model.sending || !up)
								.children("Start fresh here"),
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", CarryMessage.PressedCancel())
								.children("Cancel"),
						),
					),
				error,
			)
		}
		return root.children(
			failed !== null &&
				InlineNotice(h, { tone: "danger", text: notCarriedWords(failed, { tool, machine }) }),
			// with its worktree gone there is nothing here to try again
			failed !== "worktree_missing" &&
				offered !== null &&
				words(
					up
						? offerWords(offered, { tool, machine })
						: `${offerWords(offered, { tool, machine })} ${machine} is offline: run the Kira connector there first.`,
				),
			failed !== "worktree_missing" &&
				h.div.attrs(sx(styles.ends)).children(
					Button(h, { size: "sm" })
						.disabled(model.sending || !up)
						.attr("title", "If it has no conversation to go on with, it starts fresh")
						.on("click", CarryMessage.PressedContinue())
						.children("Continue the conversation"),
					Button(h, { size: "sm", emphasis: "ghost" })
						.disabled(model.sending || !up)
						.on("click", CarryMessage.PressedFresh())
						.children("Start fresh in the same files"),
				),
			error,
		)
	},
})

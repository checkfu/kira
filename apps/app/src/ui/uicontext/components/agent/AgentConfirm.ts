import { Command, Component, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import {
	Clock,
	Context,
	Deferred,
	Duration,
	Effect,
	Layer,
	Schema,
	Stream,
	SubscriptionRef,
} from "effect"
import { Button } from "../Button.ts"
import { Dialog } from "../Dialog.ts"
import { sx } from "../Sx.ts"
import { color, corner, elevation, font, space, stroke, weight, family } from "../tokens.stylex.ts"
import { isJson } from "./Agent.ts"
import type { Json } from "./Agent.ts"
import { AgentPolicy } from "./AgentPage.ts"
import type { AgentPolicyShape, Step } from "./AgentPage.ts"
import { labels, localeSource } from "../Locale.ts"
import { agentConfirmLabels } from "../locale/en/agentConfirm.ts"

const { t, tParts } = labels(agentConfirmLabels)

// AgentConfirm: a person answers before a consequential agent step runs. `AgentConfirm.layer`
// provides an AgentPolicy that holds each consequential step until someone answers, and the
// `AgentConfirm` component shows the step in a native modal <dialog>: what the agent wants to do,
// on which component, and the exact state it applies to, with Deny (focused first, and Escape) and
// Allow. Plain steps run without asking.
//
//   BrowserHost.mount(App, {}, root).pipe(
//     Layer.provide(AgentPage.layer({ allow, tasks })),
//     Layer.provide(AgentConfirm.layer()),
//   )
//   // and somewhere in App's view, once: AgentConfirm(h, {})
//
// It has no agent contract on purpose: an agent must never answer its own question. With no
// AgentConfirm mounted, nobody can answer, so consequential steps are refused at once.

/** One line of what a step applies to: "status: In Progress". */
export const ConfirmField = /* @__PURE__ */ Schema.Struct({
	name: Schema.String,
	value: Schema.String,
})
export type ConfirmField = typeof ConfirmField.Type

/** A consequential step waiting for a person, as the dialog shows it. */
export const ConfirmRequest = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	/** the component's label: "ENG-12 status" */
	label: Schema.String,
	/** its kind: "Picker" */
	component: Schema.String,
	action: Schema.String,
	/** what the action does, in the component's words */
	description: Schema.String,
	/** the exact state it applies to, which the agent named */
	target: Schema.Array(ConfirmField),
	/** what the agent passed */
	input: Schema.Array(ConfirmField),
	/** how many more steps wait behind this one */
	more: Schema.Finite,
	/** it can be undone, so the person may allow this action for the rest of the session */
	reversible: Schema.Boolean,
	/** when an unanswered step is refused, in epoch milliseconds */
	expiresAt: Schema.Finite,
})
export type ConfirmRequest = typeof ConfirmRequest.Type

/** The steps waiting for a person, shared by the policy and the dialog. */
export interface AgentConfirmQueueShape {
	/** the step to show now (null when none waits); counts its watchers, so the policy knows someone can answer */
	readonly current: Stream.Stream<ConfirmRequest | null>
	/** `remember`: allow this component's action without asking for the rest of the session (reversible actions only) */
	readonly answer: (id: string, allow: boolean, remember?: boolean) => Effect.Effect<void>
	/** the actions allowed for the session, as "Component.Action" */
	readonly remembered: () => ReadonlyArray<string>
	/** stop allowing them: every step asks again */
	readonly forget: Effect.Effect<void>
}

export const AgentConfirmQueue: Context.Reference<AgentConfirmQueueShape> =
	Context.Reference<AgentConfirmQueueShape>("@checkfu/ui/AgentConfirmQueue", {
		defaultValue: () => ({
			current: Stream.make(null),
			answer: () => Effect.void,
			remembered: () => [],
			forget: Effect.void,
		}),
	})

const MAX_VALUE = 160

const text = (value: Json | undefined): string =>
	typeof value === "string" ? value : JSON.stringify(value ?? null)

const isList = (value: Json): value is ReadonlyArray<Json> => Array.isArray(value)

/** A JSON value as named lines: an object's keys, or one "value" line. */
export const fieldsOf = (value: Json | undefined): ReadonlyArray<ConfirmField> => {
	if (value === undefined || value === null) {
		return []
	}
	if (typeof value === "object" && !isList(value)) {
		return Object.entries(value).map(([name, v]) => ({
			name,
			value: text(v),
		}))
	}
	return [{ name: "value", value: text(value) }]
}

interface Waiting {
	readonly request: Omit<ConfirmRequest, "more">
	readonly answer: Deferred.Deferred<boolean>
	/** "Component.Action", the key a session-long allow is kept under */
	readonly key: string
}

/** The queue and the policy over it. Exposed for tests; `layer` provides both. */
export const make = (options: { readonly timeout?: Duration.Input } = {}) =>
	Effect.gen(function* () {
		const waiting = yield* SubscriptionRef.make<ReadonlyArray<Waiting>>([])
		const timeout = options.timeout ?? "2 minutes"
		// The watchers, oldest first. Only the oldest is shown the step: an app that mounts the dialog
		// twice (in a layout and in a page) still asks once, and the next takes over if it unmounts.
		const viewers = yield* SubscriptionRef.make<ReadonlyArray<number>>([])
		let watchers = 0
		let lastViewer = 0
		let next = 0
		// actions a person allowed for the session; kept in memory only, so a reload asks again
		const remembered = new Set<string>()

		const queue: AgentConfirmQueueShape = {
			current: Stream.unwrap(
				Effect.gen(function* () {
					lastViewer += 1
					const me = lastViewer
					watchers += 1
					yield* SubscriptionRef.update(viewers, (all) => [...all, me])
					return Stream.zipLatest(
						SubscriptionRef.changes(waiting),
						SubscriptionRef.changes(viewers),
					).pipe(
						Stream.map(([all, watching]): ConfirmRequest | null => {
							const first = all[0]
							return first === undefined || watching[0] !== me
								? null
								: { ...first.request, more: all.length - 1 }
						}),
						Stream.ensuring(
							Effect.andThen(
								Effect.sync(() => {
									watchers -= 1
								}),
								SubscriptionRef.update(viewers, (all) => all.filter((v) => v !== me)),
							),
						),
					)
				}),
			),
			answer: (id, allow, remember) =>
				Effect.flatMap(SubscriptionRef.get(waiting), (all) => {
					const found = all.find((w) => w.request.id === id)
					if (found === undefined) {
						return Effect.void
					}
					if (allow && remember === true && found.request.reversible) {
						remembered.add(found.key)
					}
					return Deferred.succeed(found.answer, allow).pipe(Effect.asVoid)
				}),
			remembered: () => [...remembered],
			forget: Effect.sync(() => {
				remembered.clear()
			}),
		}

		const ask = (step: Step) =>
			Effect.gen(function* () {
				next += 1
				const answer = yield* Deferred.make<boolean>()
				const now = yield* Clock.currentTimeMillis
				const entry: Waiting = {
					request: {
						id: String(next),
						label: step.label,
						component: step.component,
						action: step.action,
						description: step.confirmationTitle ?? step.description,
						target: fieldsOf(step.target),
						input: fieldsOf(isJson(step.input) ? step.input : undefined),
						reversible: step.reversible,
						expiresAt: now + Duration.toMillis(timeout),
					},
					answer,
					key: `${step.component}.${step.action}`,
				}
				yield* SubscriptionRef.update(waiting, (all) => [...all, entry])
				return yield* Deferred.await(answer).pipe(
					Effect.timeoutOrElse({ duration: timeout, orElse: () => Effect.succeed(false) }),
					Effect.ensuring(SubscriptionRef.update(waiting, (all) => all.filter((w) => w !== entry))),
				)
			})

		const policy: AgentPolicyShape = {
			decide: (step) => {
				if (!step.consequential) {
					return Effect.succeed("allow")
				}
				// allowed for the session; never a step that can't be undone
				if (step.reversible && remembered.has(`${step.component}.${step.action}`)) {
					return Effect.succeed("allow")
				}
				// nobody is here to answer: refuse now rather than wait out the timeout
				if (watchers === 0) {
					return Effect.succeed("refuse")
				}
				return Effect.map(ask(step), (allowed) => (allowed ? "allow" : "refuse"))
			},
		}
		return { queue, policy }
	})

/**
 * The policy that asks a person, and the queue the dialog reads. Provide it below AgentPage.layer
 * (AgentPage reads the policy when it starts). A step nobody answers within `timeout` is refused.
 */
export const layer = (options: { readonly timeout?: Duration.Input } = {}) =>
	Layer.unwrap(
		Effect.map(make(options), ({ queue, policy }) =>
			Layer.mergeAll(Layer.succeed(AgentPolicy, policy), Layer.succeed(AgentConfirmQueue, queue)),
		),
	)

const AgentConfirmMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	ReceivedRequest: { request: Schema.NullOr(ConfirmRequest) },
	ClickedAllow: {},
	ClickedDeny: {},
	ToggledRemember: { remember: Schema.Boolean },
	/** Escape, or a click on the backdrop */
	CancelledDialog: {},
	/** the clock, once a second while a step waits, for the time left */
	Ticked: { now: Schema.Finite },
})

const clock = (id: string) =>
	Subscription.make("agent-confirm-clock", id, () =>
		Stream.tick("1 second").pipe(
			Stream.mapEffect(() => Clock.currentTimeMillis),
			Stream.map((now) => AgentConfirmMessage.Ticked({ now })),
		),
	)

/** "1:05" */
const minutesAndSeconds = (ms: number) => {
	const seconds = Math.max(0, Math.ceil(ms / 1000))
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
}

const AnswerAgentStep = /* @__PURE__ */ Command.make(
	"AnswerAgentStep",
	{ args: { id: Schema.String, allow: Schema.Boolean, remember: Schema.Boolean } },
	({ id, allow, remember }) =>
		Effect.gen(function* () {
			const queue = yield* AgentConfirmQueue
			yield* queue.answer(id, allow, remember)
			return Component.noop
		}),
)

const requests = Subscription.make(
	"agent-confirm",
	Stream.unwrap(
		Effect.gen(function* () {
			const queue = yield* AgentConfirmQueue
			return queue.current.pipe(
				Stream.map((request) => AgentConfirmMessage.ReceivedRequest({ request })),
			)
		}),
	),
)

const styles = stylex.create({
	body: {
		display: "flex",
		flexDirection: "column",
		gap: space.lg,
		paddingInline: space.xxl,
		paddingTop: space.xxl,
	},
	eyebrow: {
		margin: 0,
		fontSize: font.xs,
		fontWeight: weight.semibold,
		letterSpacing: "0.04em",
		textTransform: "uppercase",
		color: color.caution,
	},
	title: {
		margin: 0,
		fontSize: font.lg,
		fontWeight: weight.semibold,
		lineHeight: 1.35,
		color: color.fg,
		letterSpacing: "-0.01em",
	},
	where: { margin: 0, fontSize: font.base, color: color.muted },
	strong: { color: color.fg, fontWeight: weight.medium },
	group: { display: "flex", flexDirection: "column", gap: space.sm },
	groupTitle: { margin: 0, fontSize: font.sm, fontWeight: weight.medium, color: color.muted },
	fields: {
		display: "grid",
		gridTemplateColumns: "max-content minmax(0, 1fr)",
		columnGap: space.xl,
		rowGap: space.sm,
		margin: 0,
		paddingBlock: space.md,
		paddingInline: space.lg,
		borderRadius: corner.control,
		backgroundColor: color.raised,
		boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.line}`,
		fontSize: font.sm,
	},
	name: { color: color.muted },
	value: {
		margin: 0,
		color: color.fg,
		fontFamily: family.mono,
		fontVariantLigatures: "none",
		overflowWrap: "anywhere",
	},
	fullValue: {
		margin: 0,
		maxBlockSize: "12rem",
		overflow: "auto",
		overscrollBehavior: "contain",
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	more: { margin: 0, fontSize: font.sm, color: color.faint },
	remember: {
		display: "flex",
		alignItems: "flex-start",
		gap: space.sm,
		fontSize: font.sm,
		color: color.muted,
	},
	checkbox: { marginBlock: space.xxs, accentColor: color.accent },
	footer: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		justifyContent: "flex-end",
		gap: space.md,
		paddingInline: space.xxl,
		paddingTop: space.xl,
		paddingBottom: space.xxl,
	},
	// the dialog's own surface, for AgentConfirmPreview
	preview: {
		boxSizing: "border-box",
		inlineSize: "min(100%, 400px)",
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
		backgroundColor: color.overlay,
		color: color.fg,
		boxShadow: elevation.menu,
		fontSize: font.base,
		textAlign: "start",
	},
	// pushed to the start of the footer, the buttons stay at the end
	expires: {
		margin: 0,
		marginInlineEnd: "auto",
		alignSelf: "center",
		fontSize: font.sm,
		color: color.faint,
		fontVariantNumeric: "tabular-nums",
	},
})

const Fields = <M>(h: Html.H<M>, title: string, fields: ReadonlyArray<ConfirmField>) =>
	fields.length > 0 &&
	h.div
		.attrs(sx(styles.group))
		.children(
			h.h3.attrs(sx(styles.groupTitle)).children(title),
			h.dl
				.attrs(sx(styles.fields))
				.children(
					...fields.flatMap((f) => [
						h.dt.attrs(sx(styles.name)).children(f.name),
						h.dd
							.attrs(sx(styles.value))
							.children(
								f.value.length <= MAX_VALUE
									? f.value
									: h.details.children(
											h.summary.children(`${f.value.slice(0, MAX_VALUE - 1)}…`),
											h.pre.attrs({ dir: "auto", ...sx(styles.fullValue) }).children(f.value),
										),
							),
					]),
				),
		)

/**
 * An action's description, for the person. Contracts end descriptions with notes for the agent
 * ("Target: { email, role } as it is now"); the dialog's title keeps only what the action does.
 */
export const forPeople = (description: string): string =>
	description.replace(/\s*Target:[\s\S]*$/, "").trim() || description

/**
 * The confirmation dialog. Mount it once, anywhere in the app; it shows each consequential agent
 * step that `AgentConfirm.layer`'s policy holds, one at a time, oldest first.
 */
export const AgentConfirm = /* @__PURE__ */ Html.component({
	name: "AgentConfirm",
	model: Schema.Struct({
		request: Schema.NullOr(ConfirmRequest),
		remember: Schema.Boolean,
		/** the clock's last tick; 0 until the first, which hides the time left */
		now: Schema.Finite,
	}),
	message: AgentConfirmMessage,
	reads: { locale: localeSource },
	// a step waiting after Back is no longer waiting: start closed
	restore: () => ({ request: null, remember: false, now: 0 }),
}).make({
	init: () => ({ request: null, remember: false, now: 0 }),
	subscriptions: ($) =>
		$.model.request === null ? [requests] : [requests, clock($.model.request.id)],
	update: {
		ReceivedRequest: ($, { request }) =>
			$.evolve({
				request,
				remember: request !== null && request.id === $.model.request?.id && $.model.remember,
			}),
		ToggledRemember: ($, { remember }) => $.evolve({ remember }),
		Ticked: ($, { now }) => $.evolve({ now }),
		ClickedAllow: ($) =>
			$.model.request === null
				? $.model
				: $.evolve({ request: null, remember: false }).run(
						AnswerAgentStep.make({
							id: $.model.request.id,
							allow: true,
							remember: $.model.remember && $.model.request.reversible,
						}),
					),
		ClickedDeny: ($) =>
			$.model.request === null
				? $.model
				: $.evolve({ request: null, remember: false }).run(
						AnswerAgentStep.make({ id: $.model.request.id, allow: false, remember: false }),
					),
		CancelledDialog: ($) =>
			$.model.request === null
				? $.model
				: $.evolve({ request: null, remember: false }).run(
						AnswerAgentStep.make({ id: $.model.request.id, allow: false, remember: false }),
					),
	},
	view: (h, model) => {
		const request = model.request
		return Dialog(h, {
			open: request !== null,
			onOpenChange: () => AgentConfirmMessage.CancelledDialog(),
			size: "sm",
			alert: true,
			// the content draws its own heading under an eyebrow; the title names the dialog
			title: request === null ? "" : forPeople(request.description),
			hideTitle: true,
			children:
				request === null
					? []
					: Content(h, request, {
							remember: model.remember,
							timeLeft: model.now > 0 ? request.expiresAt - model.now : undefined,
							on: {
								deny: AgentConfirmMessage.ClickedDeny(),
								allow: AgentConfirmMessage.ClickedAllow(),
								remember: (remember) => AgentConfirmMessage.ToggledRemember({ remember }),
							},
						}),
		})
	},
})

/** The dialog's content: the live dialog's, with its ids and handlers, or a still picture's. */
const Content = <M>(
	h: Html.H<M>,
	request: ConfirmRequest,
	options: {
		readonly remember: boolean
		readonly timeLeft: number | undefined
		readonly on?: {
			readonly deny: M
			readonly allow: M
			readonly remember: (remember: boolean) => M
		}
	},
) => {
	const { on } = options
	const live = on !== undefined
	const box = h.input.attrs({ type: "checkbox", ...sx(styles.checkbox) }).checked(options.remember)
	const deny = Button(h, {}).attrs(live ? { autofocus: "" } : { tabindex: "-1" })
	// a step that can't be undone is a danger, not a routine yes
	const allow = Button(h, { tone: request.reversible ? "primary" : "danger" }).attrs(
		live ? {} : { tabindex: "-1" },
	)
	return [
		h.div.attrs(sx(styles.body)).children(
			h.p.attrs(sx(styles.eyebrow)).children(t(h, "agentConfirm.anAgentIsAsking")),
			h.p
				.attrs({ "aria-hidden": live ? "true" : undefined, ...sx(styles.title) })
				.children(forPeople(request.description)),
			h.p
				.attrs(sx(styles.where))
				.children(
					...tParts(
						h,
						request.reversible ? "agentConfirm.onLabel" : "agentConfirm.onLabelForGood",
						{ label: h.span.attrs(sx(styles.strong)).children(request.label) },
					),
				),
			Fields(h, "It applies to", request.target),
			Fields(h, "With", request.input),
			// only an action that can be undone may be allowed for the session
			request.reversible &&
				h.label
					.attrs(sx(styles.remember))
					.children(
						on === undefined
							? box.attrs({ tabindex: "-1" })
							: box.on("change", ({ checked }) => on.remember(checked)),
						h.span.children(t(h, "agentConfirm.donTAskAgain", { label: request.label })),
					),
			request.more > 0 &&
				h.p
					.attrs(sx(styles.more))
					.children(
						request.more === 1
							? t(h, "agentConfirm.moreStepIsWaiting")
							: t(h, "agentConfirm.moreMoreStepsAre", { more: request.more }),
					),
		),
		h.div.attrs(sx(styles.footer)).children(
			options.timeLeft !== undefined &&
				h.p.attrs(sx(styles.expires)).children(
					t(h, "agentConfirm.deniedInMinutesandsecondsWithout", {
						minutesAndSeconds: minutesAndSeconds(options.timeLeft),
					}),
				),
			(on === undefined ? deny : deny.on("click", on.deny)).children(t(h, "agentConfirm.deny")),
			(on === undefined ? allow : allow.on("click", on.allow)).children(t(h, "agentConfirm.allow")),
		),
	]
}

/**
 * The dialog as it looks open, drawn in place and inert: for docs, empty states and onboarding that
 * show what a person will be asked. `timeLeft` is in milliseconds.
 */
export const AgentConfirmPreview = <M>(
	h: Html.H<M>,
	options: {
		readonly request: Omit<ConfirmRequest, "id" | "expiresAt" | "more"> & { readonly more?: number }
		readonly remember?: boolean
		readonly timeLeft?: number
	},
) =>
	h.div
		.attrs({ inert: "", "aria-hidden": "true", ...sx(styles.preview) })
		.children(
			...Content(
				h,
				{ ...options.request, id: "preview", expiresAt: 0, more: options.request.more ?? 0 },
				{ remember: options.remember ?? false, timeLeft: options.timeLeft },
			),
		)

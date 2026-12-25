import { HostHookShown } from "@kira/board/HostHook"
import type { HookHearing } from "@kira/board/HostHook"
import { Effect, Option, Schema } from "effect"
import { Command, Query, UiSchema } from "effect/ui"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { AppCommand } from "../AppCommand.ts"
import { call } from "../CodeRun.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { localeSource } from "../ui/uicontext/components/locale/key.ts"
import { labels as wordsOf } from "../ui/uicontext/components/locale/labels.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { GetDoor } from "./Door.ts"
import { hostHookLabels } from "./locale/en/hostHook.ts"
import { failed, part, row } from "./parts.ts"

const { t: say } = wordsOf(hostHookLabels)

// Whether kira hears from the agent service as sessions move, or asks after each on a timer. A
// person presses once to register the service's webhook at this workspace's public address; nothing
// registers by itself, and a workspace with no public address (a local stage) cannot.

/** How kira stands with the service's webhook. */
export class HostHookOf extends Query.Service<HostHookOf>()("kira/HostHookOf", {
	success: HostHookShown,
	error: Schema.String,
	staleTime: "10 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) => () => call(http, HttpClientRequest.get("/api/code/host-hook"), HostHookShown),
		),
	)
}

/** Registers the webhook at the door's address: the person's press. */
export class RegisterHostHook extends AppCommand.Service<RegisterHostHook>()(
	"kira/RegisterHostHook",
	{
		args: { door: Schema.String },
		success: Schema.Void,
		/** the server's words for why not */
		error: Schema.String,
		invalidates: () => [HostHookOf.entry({})],
	},
) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ door }) =>
					call(
						http,
						HttpClientRequest.post("/api/code/host-hook").pipe(
							HttpClientRequest.bodyJsonUnsafe({ door }),
						),
						HostHookShown,
					).pipe(Effect.asVoid),
		),
	)
}

/** Takes the webhook away: kira asks on the timer again. */
export class ForgetHostHook extends AppCommand.Service<ForgetHostHook>()("kira/ForgetHostHook", {
	args: {},
	success: Schema.Void,
	error: Schema.String,
	invalidates: () => [HostHookOf.entry({})],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) => () =>
				call(http, HttpClientRequest.delete("/api/code/host-hook"), HostHookShown).pipe(
					Effect.asVoid,
				),
		),
	)
}

/** What each state says, under the row's name. */
const HOOK_WORDS = {
	off: "settings.hostHook.off",
	waiting: "settings.hostHook.waiting",
	hearing: "settings.hostHook.hearing",
	missed: "settings.hostHook.missed",
} as const satisfies Record<HookHearing, string>

const HookMessage = UiSchema.TaggedEnum({
	Pressed: { door: Schema.String },
	Stopped: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/** A row of Settings: hear from the agent service at once. */
export const HearFromHost = Html.component({
	name: "SettingsHostHook",
	reads: { locale: localeSource },
	model: Schema.Struct({ error: Schema.NullOr(Schema.String), busy: Schema.Boolean }),
	message: HookMessage,
	queries: {
		hook: { query: HostHookOf, args: () => ({}) },
		door: { query: GetDoor, args: () => ({}) },
	},
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({ ...model, busy: false }),
}).make({
	init: () => ({ error: null, busy: false }),
	update: ($, message) =>
		HookMessage.match(message, {
			Pressed: ({ door }) =>
				$.model.busy
					? $.model
					: $.evolve({ error: null, busy: true }).run(
							RegisterHostHook.make({ door }).pipe(
								Command.match({
									onSuccess: () => HookMessage.Settled({ reason: null }),
									onFailure: (reason: string) => HookMessage.Settled({ reason }),
								}),
							),
						),
			Stopped: () =>
				$.model.busy
					? $.model
					: $.evolve({ error: null, busy: true }).run(
							ForgetHostHook.make({}).pipe(
								Command.match({
									onSuccess: () => HookMessage.Settled({ reason: null }),
									onFailure: (reason: string) => HookMessage.Settled({ reason }),
								}),
							),
						),
			Settled: ({ reason }) => $.evolve({ error: reason, busy: false }),
		}),
	view: (h, model) => {
		const hook = Option.getOrUndefined(AsyncResult.value(h.queries.hook))
		const door = Option.getOrUndefined(AsyncResult.value(h.queries.door))?.url ?? null
		const state = hook?.state
		const on = state !== undefined && state !== "off"
		return h.div.attrs(sx(part.section)).children(
			row(
				h,
				say(h, "settings.hostHook.title"),
				h.span
					.attrs(sx(part.hint, part.hintWrap))
					.children(
						state === undefined
							? say(h, "settings.hostHook.reading")
							: state === "off" && door === null
								? `${say(h, "settings.hostHook.off")} ${say(h, "settings.hostHook.local")}`
								: say(h, HOOK_WORDS[state]),
					),
				on
					? Button(h, { size: "sm", emphasis: "outline" })
							.disabled(model.busy)
							.on("click", HookMessage.Stopped())
							.children(say(h, "settings.hostHook.stop"))
					: Button(h, { size: "sm", tone: "primary" })
							.disabled(model.busy || state === undefined || door === null)
							.on("click", HookMessage.Pressed({ door: door ?? "" }))
							.children(
								say(h, model.busy ? "settings.hostHook.registering" : "settings.hostHook.start"),
							),
			),
			failed(h, model.error),
			...(hook === undefined || hook.lacks.length === 0
				? []
				: [
						row(
							h,
							say(h, "settings.hostHook.lacks"),
							h.span
								.attrs(sx(part.hint, part.hintWrap))
								.children(`${hook.lacks.join(" ")} ${say(h, "settings.hostHook.lacksUntil")}`),
							null,
						),
					]),
		)
	},
})

import * as stylex from "@stylexjs/stylex"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import type { Automation } from "@kira/board/Automations"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { LIST_ROW } from "./Density.ts"
import { AutomationsOf, CreateAutomation, failureText, NOT_LOADED, readFailed } from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { AppRoute, automationHref } from "./routes.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import type { Item, Property } from "./ui/uicontext/components/domain/Record.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

// The workspace's automations, newest first: each a trigger and steps that run on Checkfu while
// it is on. A person or a bot starts one; only a person turns a version of it on.

const styles = stylex.create({
	list: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
})

const FIELDS: ReadonlyArray<Property> = [
	{ key: "state", label: "State", kind: "text", readOnly: "Whether it is on, and which version" },
	{ key: "draft", label: "Draft", kind: "text", readOnly: "Its newest version" },
]

/** On or off, in words: which version runs, or that none does. */
export const stateOf = (automation: Automation): string =>
	automation.on && automation.live !== null ? `On · version ${automation.live}` : "Off"

const itemOf = (automation: Automation): Item => ({
	id: automation.id,
	title: automation.title,
	note: automation.description,
	href: automationHref(automation.id),
	values: {
		state: stateOf(automation),
		draft:
			automation.latest === 0
				? "No draft yet"
				: automation.latestProblems > 0
					? `Version ${automation.latest} · ${automation.latestProblems} to fix`
					: `Version ${automation.latest}`,
	},
})

const AutomationsMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	Created: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	Went: {},
})

/** The automations, newest first. */
export const AutomationsPage = Html.component({
	name: "AutomationsPage",
	reads: { locale: localeSource },
	props: Schema.Struct({}),
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: AutomationsMessage,
	queries: { automations: { query: AutomationsOf, args: () => ({}) } },
}).make({
	init: () => ({ error: null }),
	update: ($, message) =>
		AutomationsMessage.match(message, {
			ClickedNew: () =>
				$.evolve({ error: null }).run(
					CreateAutomation.make({ automation: { title: "Untitled automation" } }).pipe(
						Command.match({
							onSuccess: (made) => AutomationsMessage.Created({ id: made.id, reason: null }),
							onFailure: (failure) =>
								AutomationsMessage.Created({ id: null, reason: failureText(failure) }),
						}),
					),
				),
			Created: ({ id, reason }) =>
				id === null
					? $.evolve({ error: reason })
					: $.run(
							Router.push(AppRoute, AppRoute.Automation({ params: { id } })).pipe(
								Command.as(AutomationsMessage.Went()),
							),
						),
			Went: () => $.model,
		}),
	head: () => [Head.title("Automations")],
	view: (h, model) => {
		const failed = readFailed(h.queries.automations)
		return Page(
			h,
			{
				trail: [{ label: "Automations" }],
				actions: Button(h, { size: "sm" })
					.on("click", AutomationsMessage.ClickedNew())
					.children("New automation"),
			},
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
			h.div.attrs(sx(styles.list)).children(
				RecordList(h, {
					props: {
						pageKeys: true,
						rowHeight: LIST_ROW,
						label: "Automations",
						heads: "Automation",
						records: AsyncResult.getOrElse(h.queries.automations, () => []).map(itemOf),
						loading: AsyncResult.isInitial(h.queries.automations),
						fields: FIELDS,
						columns: [{ key: "state" }, { key: "draft" }],
						barFields: false,
						noPeekButton: true,
						selectable: false,
						noun: { one: "automation", other: "automations" },
						empty: failed
							? { title: "Couldn't load the automations", hint: NOT_LOADED, art: "statuses" }
							: {
									title: "No automations yet",
									hint: "An automation is a trigger and steps: a schedule, a webhook or something in Kira starts a run, and its bot does the rest. Start one with New automation.",
									art: "statuses",
								},
					},
					slots: {
						empty: failed
							? NotLoaded(h, { key: "not-loaded", props: { what: "the automations" } })
							: null,
					},
				}),
			),
		)
	},
})

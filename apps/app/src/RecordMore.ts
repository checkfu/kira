import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Trigger } from "@kira/board/Automations"
import { SubjectType } from "@kira/board/Notices"
import { AUTOMATE, openAutomate } from "./AutomateLink.ts"
import { AskAutomationsOn, OnRecord, RUN_AUTOMATION } from "./AutomationsOnAsked.ts"
import { AskRepeat, REPEAT, RepeatedIssue } from "./RepeatAsked.ts"
import { FollowingOf, SetFollow, settledAs } from "./Kira.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

// A record's header, on every record's page alike: its star and Copy link as icons where it has
// them, then this one button for everything else, each named. Archive is in here, last. Follow,
// on a record one can follow, is first and kept here, as the bell kept it; every other pick is
// the page's, so it goes up.

/** One pick of More: what it tells the page, and its words. */
export const MoreItem = Schema.Struct({
	value: Schema.String,
	label: Schema.String,
	/**
	 * Where picking it goes without telling the page: a new automation begun from a trigger, or the
	 * dialog of the record's automations, or the one that makes an issue repeat.
	 */
	opens: Schema.optional(
		Schema.Union([
			Schema.TaggedStruct("Automate", { trigger: Trigger }),
			Schema.TaggedStruct("RunOn", { of: OnRecord }),
			Schema.TaggedStruct("Repeat", { issue: RepeatedIssue }),
		]),
	),
})
export type MoreItem = typeof MoreItem.Type

/** What a pick asks of the page: the item's value. */
export const RecordMoreEvents = UiSchema.TaggedEnum({
	Picked: { value: Schema.String },
})

const RecordMoreMessage = UiSchema.TaggedEnum({
	PickedItem: { value: Schema.String },
	ToggledFollow: { on: Schema.Boolean },
	FollowSettled: { reason: Schema.NullOr(Schema.String) },
})

const FOLLOW = "follow"

export const RecordMore = Html.component({
	name: "RecordMore",
	props: Schema.Struct({
		/** the record, where it can be followed: More holds Follow first */
		follow: Schema.NullOr(Schema.Struct({ type: SubjectType, id: Schema.String })),
		/** the picks, a separator between each group: Archive is the last group's */
		groups: Schema.Array(Schema.Array(MoreItem)),
	}),
	model: Schema.Struct({}),
	message: RecordMoreMessage,
	events: RecordMoreEvents,
	queries: {
		following: {
			query: FollowingOf,
			args: ({ props }) =>
				props.follow === null ? undefined : { type: props.follow.type, id: props.follow.id },
		},
	},
}).make({
	init: () => ({}),
	update: ($, message) =>
		RecordMoreMessage.match(message, {
			PickedItem: ({ value }) => {
				const opens = $.props.groups.flat().find((item) => item.value === value)?.opens
				switch (opens?._tag) {
					case undefined:
						return $.emit(RecordMoreEvents.Picked({ value }))
					case "Automate":
						return $.run(openAutomate(opens.trigger))
					case "RunOn":
						return $.run(Command.asNoop(AskAutomationsOn.make({ of: opens.of })))
					case "Repeat":
						return $.run(Command.asNoop(AskRepeat.make({ issue: opens.issue })))
				}
			},
			ToggledFollow: ({ on }) => {
				const follow = $.props.follow
				return follow === null
					? $.model
					: $.run(
							SetFollow.make({ type: follow.type, id: follow.id, on }).pipe(
								settledAs((reason) => RecordMoreMessage.FollowSettled({ reason })),
							),
						)
			},
			FollowSettled: ({ reason }) =>
				reason === null
					? $.model
					: $.send(
							ToastProvider,
							showToast({
								id: `follow:${$.props.follow?.id ?? ""}`,
								title: reason,
								variant: "danger",
							}),
						),
		}),
	view: (h) => {
		const on = Option.getOrElse(AsyncResult.value(h.queries.following), () => false)
		const groups = h.props.groups.filter((group) => group.length > 0)
		return Menu(h, {
			key: "more",
			props: {
				label: "More",
				iconOnly: true,
				emphasis: "ghost",
				size: "md",
				align: "end",
				entries: [
					...(h.props.follow === null
						? []
						: [
								{ _tag: "Checkbox" as const, value: FOLLOW, label: "Follow", checked: on },
								...(groups.length > 0 ? [{ _tag: "Separator" as const }] : []),
							]),
					...groups.flatMap((group, index) => [
						...(index > 0 ? [{ _tag: "Separator" as const }] : []),
						...group.map((item) => ({
							_tag: "Item" as const,
							value: item.value,
							label: item.label,
						})),
					]),
				],
			},
			onEmit: only({
				RequestedPick: ({ value }) => RecordMoreMessage.PickedItem({ value }),
				RequestedToggle: ({ checked }) => RecordMoreMessage.ToggledFollow({ on: checked }),
			}),
		})
	},
})

/**
 * A pick of More as a page gives it: its value, its words, and what it tells the page; or the
 * trigger its "Automate…" begins a new automation from, the record its "Run automation…" is of, or
 * the issue its "Repeat…" is for.
 */
export type MorePick<M> =
	| { readonly value: string; readonly label: string; readonly does: M }
	| { readonly automates: Trigger }
	| { readonly runsOn: OnRecord }
	| { readonly repeats: RepeatedIssue }

/** A record's More, its picks telling the page what each says it does. */
export const recordMore = <M>(
	h: Html.H<M>,
	options: {
		readonly key: string
		readonly follow: { readonly type: SubjectType; readonly id: string } | null
		readonly groups: ReadonlyArray<ReadonlyArray<MorePick<M>>>
	},
) =>
	RecordMore(h, {
		key: options.key,
		props: {
			follow: options.follow,
			groups: options.groups.map((group) =>
				group.map((pick) =>
					"automates" in pick
						? { ...AUTOMATE, opens: { _tag: "Automate" as const, trigger: pick.automates } }
						: "runsOn" in pick
							? { ...RUN_AUTOMATION, opens: { _tag: "RunOn" as const, of: pick.runsOn } }
							: "repeats" in pick
								? { ...REPEAT, opens: { _tag: "Repeat" as const, issue: pick.repeats } }
								: { value: pick.value, label: pick.label },
				),
			),
		},
		onEmit: ({ value }) =>
			options.groups
				.flat()
				.flatMap((pick) => ("does" in pick && pick.value === value ? [pick.does] : []))
				.at(0),
	})

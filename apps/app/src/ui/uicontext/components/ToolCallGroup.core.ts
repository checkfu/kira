import { Component, UiSchema } from "effect/ui"
import { Schema } from "effect"
import { middleTruncate } from "./domain/Format.ts"
import type { RunStatus } from "./domain/Run.ts"
import { ToolCall, ToolCallKind } from "./domain/ToolCall.ts"
import { countLabel, labels } from "./locale/labels.ts"
import { toolCallGroupLabels } from "./locale/en/toolCallGroup.ts"
import { localeSource } from "./locale/key.ts"
import { themeSource } from "./theme/key.ts"

const { t } = labels(toolCallGroupLabels)

// A tool-call group's core: an agent's calls, folded into one sentence, open while one of several runs unless
// the person chose. The browser draws it in ToolCallGroup.ts, a phone in native/ToolCallGroup.ts.

export { ToolCall, ToolCallKind }

// each kind's words: past, present, and the noun its count takes
export const words: Record<ToolCallKind, readonly [past: string, present: string, one: string, other: string]> = {
	read: ["Read", "Reading", "file", "files"],
	search: ["Searched", "Searching", "search", "searches"],
	list: ["Listed", "Listing", "folder", "folders"],
	edit: ["Edited", "Editing", "file", "files"],
	create: ["Created", "Creating", "file", "files"],
	delete: ["Deleted", "Deleting", "file", "files"],
	run: ["Ran", "Running", "command", "commands"],
	fetch: ["Fetched", "Fetching", "page", "pages"],
	browse: ["Opened", "Opening", "page", "pages"],
	think: ["Thought", "Thinking", "time", "times"],
	other: ["Called", "Calling", "tool", "tools"],
}

const order: ReadonlyArray<ToolCallKind> = ["read", "search", "list", "fetch", "browse", "edit", "create", "delete", "run", "think", "other"]

/** A call that hasn't finished. */
export const live = (status: RunStatus) => status === "running" || status === "queued"

// each kind's summary, and the noun its count takes
const summaries = {
	read: ["toolCallGroup.readCount", "file"],
	list: ["toolCallGroup.listedCount", "folder"],
	edit: ["toolCallGroup.editedCount", "file"],
	create: ["toolCallGroup.createdCount", "file"],
	delete: ["toolCallGroup.deletedCount", "file"],
	run: ["toolCallGroup.ranCount", "command"],
	fetch: ["toolCallGroup.fetchedCount", "page"],
	browse: ["toolCallGroup.openedCount", "page"],
	other: ["toolCallGroup.calledCount", "tool"],
} as const

/** "Read 4 files, edited 2 files, ran 3 commands": the calls in one sentence, by kind; in the reader's language when given `h`. */
export const toolCallSummary = (calls: ReadonlyArray<ToolCall>, locale?: string, from: object = {}) => {
	const parts = order.flatMap((kind) => {
		const n = calls.filter((c) => c.kind === kind).length
		if (n === 0) return []
		if (kind === "search" || kind === "think") {
			const [once, times] = kind === "search" ? (["toolCallGroup.searchedOnce", "toolCallGroup.searchedTimes"] as const) : (["toolCallGroup.thoughtOnce", "toolCallGroup.thoughtTimes"] as const)
			return [n === 1 ? t(from, once) : t(from, times, { times: countLabel(from, n, "time", locale) })]
		}
		const [key, noun] = summaries[kind]
		return [t(from, key, { count: countLabel(from, n, noun, locale) })]
	})
	return parts.map((p, i) => (i === 0 ? p : p.charAt(0).toLowerCase() + p.slice(1))).join(", ")
}

/** What a call did, or is doing while it runs. */
export const callWords = (call: ToolCall) => call.label ?? (call.status === "running" || call.status === "queued" ? words[call.kind][1] : words[call.kind][0])

export const ToolCallGroupProps = /* @__PURE__ */ Schema.Struct({
	/** names the group for agents */
	id: Schema.String,
	calls: Schema.Array(ToolCall),
	agentId: Schema.optional(Schema.String),
	locale: Schema.optional(Schema.String),
	/**
	 * Open or folded as the person last left it, when the app keeps that (from `Toggled`): a list
	 * that draws only the rows near the view hands it back as the group scrolls in again.
	 */
	open: Schema.optional(Schema.Boolean),
})
export type ToolCallGroupProps = typeof ToolCallGroupProps.Type

export const ToolCallGroupModel = /* @__PURE__ */ Schema.Struct({
	/** the person's choice; null follows the calls: open while one runs */
	open: Schema.NullOr(Schema.Boolean),
})
export type ToolCallGroupModel = typeof ToolCallGroupModel.Type

export const ToolCallGroupMessage = /* @__PURE__ */ UiSchema.TaggedEnum({ ClickedHeader: {} })

/** The person opened or folded the group. */
export const ToolCallGroupEvents = /* @__PURE__ */ UiSchema.TaggedEnum({ Toggled: { open: Schema.Boolean } })

/** Some call is still going. */
export const running = (props: ToolCallGroupProps) => props.calls.some((c) => live(c.status))
/** Open as the person left it, or while a call runs among others: a lone call's header already says it. */
export const isOpen = (model: ToolCallGroupModel, props: ToolCallGroupProps) => model.open ?? props.open ?? (running(props) && props.calls.length > 1)

/** A path reads best with its file name whole: the middle of a long one goes. */
export const shortTarget = (call: ToolCall) =>
	call.kind === "read" || call.kind === "edit" || call.kind === "create" || call.kind === "delete" || call.kind === "list" ? middleTruncate(call.target, 52) : call.target

const ToolCallGroupDefinition = /* @__PURE__ */ Component.define({
	name: "ToolCallGroup",
	props: ToolCallGroupProps,
	model: ToolCallGroupModel,
	message: ToolCallGroupMessage,
	events: ToolCallGroupEvents,
	reads: { locale: localeSource, theme: themeSource },
})

/** The group with no view: hosts finish it with `Html.component(ToolCallGroupLogic)` or `Native.component(ToolCallGroupLogic)`. */
export const ToolCallGroupLogic = /* @__PURE__ */ ToolCallGroupDefinition.logic({
	init: () => ({ open: null }),
	update: ($, message) =>
		ToolCallGroupMessage.match(message, {
			ClickedHeader: () => {
				const open = !isOpen($.model, $.props)
				return $.evolve({ open }).emit(ToolCallGroupEvents.Toggled({ open }))
			},
		}),
})

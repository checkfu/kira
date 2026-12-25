import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { keptDrawn } from "./Drawn.ts"
import { AutomationNewPage } from "./AutomationNewPage.ts"
import { lookingOf, lookingSource, membersOnly } from "./Looking.ts"
import { AutomationOf, RefreshAll, refusedAs } from "./Kira.ts"
import { automationNewHref, automationsHref } from "./routes.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { SkeletonList } from "./ui/uicontext/components/Skeleton.ts"

const Message = UiSchema.TaggedEnum({ Retry: {}, Retried: {} })

export const AutomationCopyPage = Html.component({
	name: "AutomationCopyPage",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({ retrying: Schema.Boolean }),
	message: Message,
	reads: { looking: lookingSource },
	queries: { detail: { query: AutomationOf, args: ({ props }) => ({ id: props.id }) } },
}).make({
	init: () => ({ retrying: false }),
	update: ($, message) =>
		Message.match(message, {
			Retry: () =>
				$.model.retrying
					? $.model
					: $.set({ retrying: true }).run(RefreshAll.make({}).pipe(Command.as(Message.Retried()))),
			Retried: () => ({ retrying: false }),
		}),
	view: keptDrawn((h, model) => {
		if (lookingOf(h)) {
			return membersOnly(h, "make an automation", {
				href: automationsHref(),
				label: "Back to Automations",
			})
		}
		const detail = h.queries.detail
		if (AsyncResult.isInitial(detail)) {
			return SkeletonList(h, { label: "Loading the automation to copy", count: 4 })
		}
		const found = AsyncResult.isSuccess(detail) ? detail.value : undefined
		const latest = found?.versions.find((version) => version.number === found.automation.latest)
		if (found === undefined || latest === undefined) {
			const retry = AsyncResult.isFailure(detail) && !refusedAs(detail, "NotFound")
			return EmptyState(h, {
				placement: "page",
				title: retry
					? "Couldn’t load the automation to copy"
					: found === undefined
						? "This automation could not be found"
						: "This automation has no draft to copy",
				hint: "Nothing has been copied.",
				actions: [
					retry &&
						Button(h, { size: "sm" })
							.on("click", Message.Retry())
							.children(model.retrying ? "Trying again…" : "Try again"),
					ButtonLink(h, automationNewHref(), { size: "sm" }).children("Start a blank draft"),
					ButtonLink(h, automationsHref(), { size: "sm" }).children("Back to Automations"),
				],
			})
		}
		return AutomationNewPage(h, {
			key: h.props.id,
			props: {
				copy: {
					of: h.props.id,
					title: `Copy of ${found.automation.title}`,
					definition: latest.definition,
				},
			},
		})
	}),
})

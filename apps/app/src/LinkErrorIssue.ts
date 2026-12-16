import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Menu } from "effect/ui/kit"
import { issueKey } from "./Issue.ts"
import { Issues, LinkError, loadedIssues, settledAs } from "./Kira.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { ChoicePicker, choicePickerStyle } from "./ui/uicontext/components/ChoicePicker.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"

// "Link an issue…", on an error's own page: a search for the issue filed for it. A bot says the same
// at the door (ErrorLinkIssue). Linked, Kira watches the issue's fix and resolves the error itself.

const LinkErrorIssueMessage = UiSchema.TaggedEnum({
	Opened: {},
	Closed: {},
	Typed: { query: Schema.String },
	Picked: { issue: Schema.String },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	positioner: { zIndex: 50 },
})

export const LinkErrorIssue = Html.component({
	name: "LinkErrorIssue",
	props: Schema.Struct({ id: Schema.String, prefix: Schema.String }),
	model: Schema.Struct({
		/** what is typed in the open search; null while it is closed */
		query: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: LinkErrorIssueMessage,
	queries: {
		issues: {
			query: Issues,
			args: ({ model }) =>
				model.query === null
					? undefined
					: { filter: { text: model.query }, order: "newest" as const },
		},
	},
	restore: false,
}).make({
	init: () => ({ query: null, error: null }),
	update: ($, message) =>
		LinkErrorIssueMessage.match(message, {
			Opened: () => $.set({ query: "", error: null }),
			Closed: () => $.evolve({ query: null }),
			Typed: ({ query }) => $.evolve({ query }),
			Picked: ({ issue }) =>
				$.set({ query: null, error: null }).run(
					LinkError.make({ id: $.props.id, issue }).pipe(
						settledAs((reason) => LinkErrorIssueMessage.Settled({ reason })),
					),
				),
			Settled: ({ reason }) => $.evolve({ error: reason }),
		}),
	view: (h, model) => {
		const open = model.query !== null
		const triggerId = h.id("link-issue")
		const items = open
			? loadedIssues(h.queries.issues).map((issue) => ({
					value: issue.id,
					label: `${issueKey(h.props.prefix, issue)} ${issue.title}`,
				}))
			: []
		const button = Button(h, { size: "sm", emphasis: "outline" }).attrs({
			"aria-haspopup": "menu",
			id: triggerId,
		})
		return Menu(h, {
			key: "issues",
			props: {
				open,
				triggerId: open ? triggerId : null,
				items,
				query: model.query ?? "",
				autoHighlight: "always",
				side: "bottom",
				align: "start",
				sideOffset: 4,
			},
			onEmit: only({
				RequestedClose: () => LinkErrorIssueMessage.Closed(),
				RequestedQuery: ({ query }) => LinkErrorIssueMessage.Typed({ query }),
				Picked: ({ value }) => LinkErrorIssueMessage.Picked({ issue: value }),
			}),
			view: (menu) =>
				h.div.children(
					(open
						? menu.trigger({ element: button })
						: button.on("click", LinkErrorIssueMessage.Opened())
					).children("Link an issue…"),
					model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
					menu
						.positioner(h.div)
						.attrs(sx(styles.positioner))
						.children(
							menu
								.popup(h.div)
								.attrs(sx(choicePickerStyle.popup))
								.children(
									...ChoicePicker(h, menu, {
										label: "Link an issue",
										placeholder: "Find an issue…",
										items,
										none: ":none",
										empty: "No matches",
									}),
								),
						),
				),
		})
	},
})

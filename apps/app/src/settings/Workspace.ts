import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Schema } from "effect"
import { issueKey } from "../Issue.ts"
import { GetMe, prefixShown } from "../Kira.ts"
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { header, part, row } from "./parts.ts"

/** The workspace's name, until it is chosen at claim. */
const WORKSPACE_NAME = "Kira"

/** The workspace everyone here works in: its name and the prefix of its issues. */
export const Workspace = Html.component({
	name: "SettingsWorkspace",
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ Noop: {} }),
	queries: { me: { query: GetMe, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const prefix = prefixShown(h.queries.me)
		return h.div
			.attrs(sx(part.section))
			.children(
				...header(
					h,
					"Workspace",
					"The workspace everyone here works in. Its prefix is chosen when it is claimed.",
				),
				h.div
					.attrs(sx(part.card))
					.children(
						row(
							h,
							"Name",
							null,
							h.div
								.attrs(sx(part.named))
								.children(
									Avatar(h, { id: "workspace", name: WORKSPACE_NAME, app: true }, 20),
									h.span.attrs(sx(part.value)).children(WORKSPACE_NAME),
								),
						),
						row(
							h,
							"Issue prefix",
							h.span
								.attrs(sx(part.hint))
								.children(`Before each issue's number, as in ${issueKey(prefix, { number: 12 })}`),
							h.span.attrs(sx(part.value)).children(prefix),
						),
					),
			)
	},
})

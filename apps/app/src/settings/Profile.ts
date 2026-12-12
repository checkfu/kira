import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { GetMe, People, peopleOf } from "../Kira.ts"
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { header, part, row } from "./parts.ts"

/** Who the reader is here: their name and the address they sign in with. */
export const Profile = Html.component({
	name: "SettingsProfile",
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ Noop: {} }),
	queries: {
		me: { query: GetMe, args: () => ({}) },
		directory: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const name =
			me === undefined
				? ""
				: (peopleOf(h.queries.directory).find((p) => p.email === me.email)?.name ?? me.name)
		return h.div
			.attrs(sx(part.section))
			.children(
				...header(h, "Profile", "You sign in to Kira with Cloudflare Access."),
				h.div
					.attrs(sx(part.card))
					.children(
						row(
							h,
							"Name",
							null,
							me === undefined
								? null
								: h.div
										.attrs(sx(part.named))
										.children(
											Avatar(h, { id: me.email, name }, 20),
											h.span.attrs(sx(part.value)).children(name),
										),
						),
						row(h, "Email", null, h.span.attrs(sx(part.value)).children(me?.email ?? "")),
					),
			)
	},
})

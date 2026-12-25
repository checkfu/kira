import type { LinkItem } from "@kira/board/PublicLinks"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { askAnAdmin, GetMe, isAdmin, People, peopleOf } from "../Kira.ts"
import { lookingOf, lookingSource } from "../Looking.ts"
import { nowOf, nowSource } from "../Now.ts"
import { AllowPublicLinks, linkRow, PublicLinksOf, TurnOffPublicLink } from "../PublicLinks.ts"
import { localeSource } from "../ui/uicontext/components/locale/key.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { labels as wordsOf } from "../ui/uicontext/components/locale/labels.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { publicLinksLabels } from "./locale/en/publicLinks.ts"
import { failed, part, row } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

const { t: say } = wordsOf(publicLinksLabels)

/** A link whose design or doc was deleted, which has no title to show. */
const GONE = {
	design: "settings.publicLinks.goneDesign",
	doc: "settings.publicLinks.goneDoc",
} as const satisfies Readonly<Record<LinkItem["kind"], keyof typeof publicLinksLabels>>

const Message = UiSchema.TaggedEnum({
	Allowed: { on: Schema.Boolean },
	PressedTurnOff: { id: Schema.String },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/**
 * Every link that opens something here without a sign-in, and the switch that stops them all. Drawn
 * only where something can be shared so, or was.
 */
export const PublicLinks = Html.component({
	name: "SettingsPublicLinks",
	reads: { locale: localeSource, looking: lookingSource, now: nowSource },
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: Message,
	queries: {
		links: { query: PublicLinksOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ error: null }),
	update: ($, message) => {
		const settled = Command.match({
			onSuccess: () => Message.Settled({ reason: null }),
			onFailure: (reason: string) => Message.Settled({ reason }),
		})
		return Message.match(message, {
			Allowed: ({ on }) => $.set({ error: null }).run(AllowPublicLinks.make({ on }).pipe(settled)),
			PressedTurnOff: ({ id }) =>
				$.set({ error: null }).run(TurnOffPublicLink.make({ id }).pipe(settled)),
			Settled: ({ reason }) => $.set({ error: reason }),
		})
	},
	view: (h, model) => {
		const listed = Option.getOrUndefined(stillOpen(h.queries.links))
		if (listed === undefined || (listed.offers.length === 0 && listed.links.length === 0)) {
			return h.span.attrs({ hidden: "" })
		}
		const people = peopleOf(h.queries.people)
		return h.div.attrs(sx(part.section)).children(
			h.h3.attrs(sx(part.heading)).children(say(h, "settings.publicLinks.title")),
			h.div.attrs(sx(part.card, part.afterHeading)).children(
				row(
					h,
					say(h, "settings.publicLinks.allow"),
					h.span
						.attrs(sx(part.hint, part.hintWrap))
						.children(
							[say(h, "settings.publicLinks.allowHint"), askAnAdmin(h.queries.me, h.queries.people)]
								.filter((each) => each !== null)
								.join(" "),
						),
					Switch(h, {
						key: "allow-links",
						checked: listed.on,
						disabled: !isAdmin(h.queries.me, h.queries.people),
						ariaLabel: say(h, "settings.publicLinks.allow"),
						onToggle: (on) => Message.Allowed({ on }),
					}),
				),
				...listed.links.map((link) =>
					linkRow(h, link, {
						label: link.title ?? say(h, GONE[link.item.kind]),
						people,
						now: nowOf(h),
						turnOff: lookingOf(h) ? null : Message.PressedTurnOff({ id: link.id }),
					}),
				),
			),
			failed(h, model.error),
		)
	},
})

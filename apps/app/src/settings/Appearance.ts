import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Effect, Option, Schema } from "effect"
import { AppCommand } from "../AppCommand.ts"
import { ChangeScheme, currentScheme, SchemeChoice } from "../ui/uicontext/components/AppTheme.ts"
import { SegmentedControl } from "../ui/uicontext/components/SegmentedControl.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { header, part, row } from "./parts.ts"

/** Reads the theme the page has on. */
const ReadScheme = AppCommand.make("settings/ReadScheme", {}, () => Effect.sync(currentScheme))

const AppearanceMessage = UiSchema.TaggedEnum({
	ReadScheme: { scheme: SchemeChoice },
	PickedScheme: { scheme: SchemeChoice },
})

/** How Kira looks on this device: the system's theme, light, or dark. */
export const Appearance = Html.component({
	name: "SettingsAppearance",
	model: Schema.Struct({ scheme: SchemeChoice }),
	message: AppearanceMessage,
}).make({
	init: ($) =>
		$.set({ scheme: "system" }).run(
			ReadScheme.make({}).pipe(Command.map((scheme) => AppearanceMessage.ReadScheme({ scheme }))),
		),
	update: ($, message) =>
		AppearanceMessage.match(message, {
			ReadScheme: ({ scheme }) => $.evolve({ scheme }),
			PickedScheme: ({ scheme }) =>
				$.evolve({ scheme }).run(ChangeScheme.make({ scheme }).pipe(Command.asNoop)),
		}),
	view: (h, model) =>
		h.div.attrs(sx(part.section)).children(
			...header(h, "Appearance", "How kira looks on this device."),
			h.div.attrs(sx(part.card)).children(
				row(
					h,
					"Interface theme",
					h.span
						.attrs(sx(part.hint, part.hintWrap))
						.children("Follow your system, or pick light or dark"),
					SegmentedControl(h, {
						label: "Interface theme",
						size: "sm",
						value: model.scheme,
						options: [
							{ value: "system", label: "System" },
							{ value: "light", label: "Light" },
							{ value: "dark", label: "Dark" },
						],
						onChange: (value) =>
							Option.match(Schema.decodeUnknownOption(SchemeChoice)(value), {
								// a value it does not offer leaves the theme as it is
								onNone: () => AppearanceMessage.PickedScheme({ scheme: model.scheme }),
								onSome: (picked) => AppearanceMessage.PickedScheme({ scheme: picked }),
							}),
					}),
				),
			),
		),
})

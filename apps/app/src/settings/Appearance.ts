import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Option, Schema } from "effect"
import { ChangeScheme, currentScheme, SchemeChoice } from "../ui/uicontext/components/AppTheme.ts"
import { SegmentedControl } from "../ui/uicontext/components/SegmentedControl.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { header, part, row } from "./parts.ts"

const AppearanceMessage = UiSchema.TaggedEnum({
	PickedScheme: { scheme: SchemeChoice },
	Noop: {},
})

/** How Kira looks on this device: the system's theme, light, or dark. */
export const Appearance = Html.component({
	name: "SettingsAppearance",
	model: Schema.Struct({ scheme: SchemeChoice }),
	message: AppearanceMessage,
}).make({
	init: () => ({ scheme: currentScheme() }),
	update: ($, message) =>
		AppearanceMessage.match(message, {
			PickedScheme: ({ scheme }) =>
				$.evolve({ scheme }).run(
					ChangeScheme.make({ scheme }).pipe(Command.as(AppearanceMessage.Noop())),
				),
			Noop: () => $.model,
		}),
	view: (h, model) =>
		h.div.attrs(sx(part.section)).children(
			...header(h, "Appearance", "How Kira looks on this device."),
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
								onNone: () => AppearanceMessage.Noop(),
								onSome: (picked) => AppearanceMessage.PickedScheme({ scheme: picked }),
							}),
					}),
				),
			),
		),
})

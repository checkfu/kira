import { Effect, Schema } from "effect"
import type { Html } from "effect/ui/html"
import { AppCommand } from "../AppCommand.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { FormField, Input, InputGroup } from "../ui/uicontext/components/FormControls.ts"

// How far an arrow with shift moves or sizes a layer: eight pixels, or as far as this person says.
// An arrow alone goes one.

/** How far it goes until this person says otherwise. */
export const FAR_NUDGE = 8

/** The furthest one press goes. */
const MOST = 1000

/** A typed distance: whole pixels from one up; undefined for anything else. */
export const nudgeTyped = (typed: string): number | undefined => {
	const px = Number(typed.trim().replace(/px$/u, ""))
	return typed.trim() !== "" && Number.isInteger(px) && px >= 1 && px <= MOST ? px : undefined
}

/** The File menu's Nudge settings: how far, kept as it is typed. */
export const NudgeSettings = <M>(
	h: Html.H<M>,
	options: {
		readonly far: number
		readonly set: (px: number) => M
		readonly closed: M
	},
) =>
	Dialog(h, {
		key: "nudge-settings",
		open: true,
		onOpenChange: (open) => (open ? undefined : options.closed),
		title: "Nudge settings",
		size: "sm",
		onSubmit: options.closed,
		children: DialogBody(
			h,
			FormField(
				h,
				{
					id: "far-nudge",
					label: "Arrow with shift",
					description: "How far it moves or sizes the layers picked. An arrow alone goes 1 px.",
				},
				(attrs) =>
					InputGroup(
						h,
						{ end: "px" },
						Input(h, { size: "sm" })
							.key(`far:${options.far}`)
							.attrs({ ...attrs, inputmode: "numeric", value: String(options.far) })
							.on("change", ({ value }) => {
								const px = nudgeTyped(value)
								return px === undefined ? undefined : options.set(px)
							}),
					),
			),
		),
		footer: Button(h, { size: "sm", tone: "primary", type: "submit" }).children("Done"),
	})

// ---- Kept in this browser ---------------------------------------------------------------------

const KEY = "design-far-nudge"

/** Reads how far this person's goes. A browser that refuses storage: as far as it does at first. */
export const readFarNudge = Effect.sync(() => {
	try {
		return nudgeTyped(localStorage.getItem(KEY) ?? "") ?? FAR_NUDGE
	} catch {
		return FAR_NUDGE
	}
})

/** Keeps the distance for every design opened in this browser. */
export const KeepFarNudge = AppCommand.make(
	"design/KeepFarNudge",
	{ args: { px: Schema.Finite } },
	({ px }) =>
		Effect.sync(() => {
			try {
				localStorage.setItem(KEY, String(px))
			} catch {
				// private browsing: the distance holds on this page
			}
		}),
)

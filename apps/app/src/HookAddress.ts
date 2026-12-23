import * as stylex from "@stylexjs/stylex"
import type { Html } from "effect/ui/html"
import { CopyButton } from "./ui/uicontext/components/CopyButton.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"

const styles = stylex.create({
	row: { display: "flex", alignItems: "center", gap: space.sm },
})

/** An address that starts a run, shown once and too long to see whole: with a button that copies it. */
export const HookAddress = <M>(h: Html.H<M>, label: string, address: string) =>
	h.div.attrs(sx(styles.row)).children(
		Input(h).attrs({ "aria-label": label, readonly: "" }).value(address),
		CopyButton(h, {
			key: "copy-address",
			props: { value: address, label: "Copy", accessibleName: `Copy ${label.toLowerCase()}` },
		}),
	)

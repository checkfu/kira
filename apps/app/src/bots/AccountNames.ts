import { AccountLabel, appNameOf, WORKSPACE } from "@kira/board/Connections"
import type { Connection } from "@kira/board/Connections"
import { Schema } from "effect"
import type { Html } from "effect/ui/html"
import { FormField, Input } from "../ui/uicontext/components/FormControls.ts"

// One app connected twice is two accounts, and their address is the same: as the second is
// connected, a person says what to call each, so they are told apart wherever an app is picked and
// by the bot that has both.

/** An app's words with what its account is called, where it is called anything. */
export const withAccount = (words: string, label: string | null): string =>
	label === null ? words : `${words} · ${label}`

/** What a form for a new connection holds of the names typed in it. */
export const TypedNames = Schema.Struct({
	/** the account being connected */
	label: Schema.String,
	/** the one already connected, where it has no name yet */
	other: Schema.String,
})
export type TypedNames = typeof TypedNames.Type
export const NO_NAMES: TypedNames = { label: "", other: "" }

/** The workspace's connections at an address, that a new one there is to be told apart from. */
const beside = (connections: ReadonlyArray<Connection>, server: string) =>
	connections.filter(
		(each) =>
			each.owner === WORKSPACE &&
			each.state !== "disconnected" &&
			URL.parse(each.server)?.href === URL.parse(server)?.href,
	)

/** The one of them with no name, if this person may name it: someone's own account is theirs to. */
const unnamed = (others: ReadonlyArray<Connection>, me: string | null) =>
	others.find((each) => each.label === null && (each.ownAccount === null || each.ownAccount === me))

const isLabel = Schema.is(AccountLabel)

/** What the names typed come to for a new connection at `server`: what is sent, or why not yet. */
export const namesGiven = (
	names: TypedNames,
	connections: ReadonlyArray<Connection>,
	server: string,
	me: string | null,
):
	| { readonly _tag: "Named"; readonly label: string | null; readonly other: Named | null }
	| { readonly _tag: "Unnamed"; readonly why: string } => {
	const others = beside(connections, server)
	if (others.length === 0) {
		return { _tag: "Named", label: null, other: null }
	}
	const label = names.label.trim()
	const other = unnamed(others, me)
	const otherLabel = names.other.trim()
	if (!isLabel(label) || (other !== undefined && !isLabel(otherLabel))) {
		return { _tag: "Unnamed", why: "Say what to call each account, in up to 60 characters." }
	}
	if (label === otherLabel || others.some((each) => each.label === label)) {
		return {
			_tag: "Unnamed",
			why: `Another account here is called ${label}: call this one something else.`,
		}
	}
	return {
		_tag: "Named",
		label,
		other: other === undefined ? null : { id: other.id, label: otherLabel },
	}
}
interface Named {
	readonly id: string
	readonly label: string
}

/** The fields for them: none for an address nothing is connected at. */
export const nameFields = <M>(
	h: Html.H<M>,
	options: {
		readonly names: TypedNames
		readonly connections: ReadonlyArray<Connection>
		readonly server: string
		readonly me: string | null
		readonly typed: (names: TypedNames) => M
	},
) => {
	const { names, typed } = options
	const others = beside(options.connections, options.server)
	const [first] = others
	if (first === undefined) {
		return []
	}
	const field = (id: string, label: string, key: keyof TypedNames, placeholder: string) =>
		FormField(h, { id, label }, (attrs) =>
			Input(h, { size: "sm" })
				.attrs({ ...attrs, placeholder })
				.value(names[key])
				.on("input", ({ value }) => typed({ ...names, [key]: value })),
		)
	return [
		field("account-name", "Name this account", "label", "Personal"),
		...(unnamed(others, options.me) === undefined
			? []
			: [
					field(
						"account-name-other",
						`Name the ${appNameOf({ server: first.server, label: null })} account connected before`,
						"other",
						"Work",
					),
				]),
	]
}

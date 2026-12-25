import { CONNECTOR } from "@kira/wire/ConnectorInstall"
import { Component, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import * as stylex from "@stylexjs/stylex"
import { CopyText } from "../Clipboard.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { localeSource } from "../ui/uicontext/components/locale/key.ts"
import { labels as wordsOf } from "../ui/uicontext/components/locale/labels.ts"
import type { LabelSource } from "../ui/uicontext/components/locale/labels.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { GetDoor, sayDoor } from "./Door.ts"
import { mcpClientsLabels } from "./locale/en/mcpClients.ts"
import { sharedLabels } from "./locale/en/shared.ts"
import { part, row } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

const { t: say } = wordsOf({ ...sharedLabels, ...mcpClientsLabels })

// How each common AI app is given this workspace's address: one entry for each, written from that
// app's own documentation (the comment on an entry names its page). A new app is one entry in
// clientsOf; McpClients.test.ts makes every entry's text for a sample address and reads the JSON and
// TOML ones back.

/**
 * What an entry's text is, so a test knows how to read it:
 * - command: lines to run in a terminal.
 * - json, toml: the contents, or the entry, of the app's own settings file.
 * - steps: what to click and fill in, one numbered line each.
 */
type TextKind = "command" | "json" | "toml" | "steps"

interface McpClient {
	readonly name: string
	/** one line: where this goes, and what to do once it is there */
	readonly how: string
	readonly kind: TextKind
	/** the text for the workspace's MCP address */
	readonly text: (mcp: string) => string
}

/** The name this workspace goes by in an app's list. */
const NAME = "kira"

const json = (value: unknown): string => JSON.stringify(value, null, 2)

/** The command that adds the door to Claude Code. */
export const connectCommand = (mcp: string): string =>
	`claude mcp add --transport http ${NAME} ${mcp}`

/** How many of them are shown first: the ones most people use. The rest are one press away. */
export const COMMON_CLIENTS = 2

/** Where an app is added by address: every entry here is one of the apps people use today. */
export const clientsOf = (from: LabelSource): ReadonlyArray<McpClient> => [
	{
		// code.claude.com/docs/en/mcp
		name: "Claude Code",
		how: say(from, "settings.mcpClients.claudeCode"),
		kind: "command",
		text: connectCommand,
	},
	{
		// developers.openai.com/codex/mcp
		name: "Codex",
		how: say(from, "settings.mcpClients.codex"),
		kind: "command",
		text: (mcp) => `codex mcp add ${NAME} --url ${mcp}\ncodex mcp login ${NAME}`,
	},
	{
		// developers.openai.com/codex/mcp: the file the command writes, ~/.codex/config.toml
		name: say(from, "settings.mcpClients.codexFileName"),
		how: say(from, "settings.mcpClients.codexFile"),
		kind: "toml",
		text: (mcp) => `[mcp_servers.${NAME}]\nurl = ${JSON.stringify(mcp)}`,
	},
	{
		// cursor.com/docs/mcp
		name: "Cursor",
		how: say(from, "settings.mcpClients.cursor"),
		kind: "json",
		text: (mcp) => json({ mcpServers: { [NAME]: { url: mcp } } }),
	},
	{
		// code.visualstudio.com/docs/copilot/reference/mcp-configuration
		name: "VS Code",
		how: say(from, "settings.mcpClients.vsCode"),
		kind: "json",
		text: (mcp) => json({ servers: { [NAME]: { type: "http", url: mcp } } }),
	},
	{
		// geminicli.com/docs/tools/mcp-server
		name: "Gemini CLI",
		how: say(from, "settings.mcpClients.gemini"),
		kind: "command",
		text: (mcp) => `gemini mcp add --scope user --transport http ${NAME} ${mcp}`,
	},
	{
		// claude.com/docs/connectors/custom/add-unlisted
		name: say(from, "settings.mcpClients.claudeName"),
		how: say(from, "settings.mcpClients.claude"),
		kind: "steps",
		text: (mcp) => say(from, "settings.mcpClients.claudeSteps", { address: mcp }),
	},
	{
		// developers.openai.com/api/docs/guides/developer-mode
		name: "ChatGPT",
		how: say(from, "settings.mcpClients.chatGpt"),
		kind: "steps",
		text: (mcp) => say(from, "settings.mcpClients.chatGptSteps", { address: mcp }),
	},
	{
		name: say(from, "settings.mcpClients.anyName"),
		how: say(from, "settings.mcpClients.any"),
		kind: "steps",
		text: (mcp) => say(from, "settings.mcpClients.anySteps", { address: mcp }),
	},
	{
		name: say(from, "settings.mcpClients.localName"),
		how: say(from, "settings.mcpClients.local"),
		kind: "command",
		text: (mcp) => `${CONNECTOR} mcp ${mcp}`,
	},
]

/** What the blocks say in place of an address this page does not know. */
export const MCP_GAP = "<door address>/mcp"

/**
 * Where an AI app connects, as far as the page knows: still reading; the read failed; the door's
 * MCP address; or this kira does not say (the door answered no address).
 */
export type Address =
	| { readonly _tag: "Reading" }
	| { readonly _tag: "Unread" }
	| { readonly _tag: "Known"; readonly mcp: string }
	| { readonly _tag: "Unknown" }
	/** a run on this machine that was not told its door: its person is whoever started it */
	| { readonly _tag: "Local" }

export const addressOf = (
	door: AsyncResult.AsyncResult<
		{ readonly url: string | null; readonly local?: boolean | undefined },
		unknown
	>,
): Address =>
	AsyncResult.isFailure(door)
		? { _tag: "Unread" }
		: Option.match(stillOpen(door), {
				onNone: () => ({ _tag: "Reading" }),
				onSome: ({ url, local }) =>
					url !== null
						? { _tag: "Known", mcp: `${url}/mcp` }
						: local === true
							? { _tag: "Local" }
							: { _tag: "Unknown" },
			})

/** What a run on this machine that was not told its door shows as the command: the gap is the person's to fill. */
export const DOOR_LOCAL_COMMAND = connectCommand(MCP_GAP)

const McpClientsMessage = UiSchema.TaggedEnum({
	ClickedCopy: { text: Schema.String, title: Schema.String },
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
	ClickedOtherApps: {},
})
type McpClientsMessage = typeof McpClientsMessage.Type

const styles = stylex.create({
	block: {
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		paddingBlock: space.lg,
		paddingInline: space.lg,
		borderBlockStartWidth: { default: 1, ":first-child": 0 },
		borderBlockStartStyle: "solid",
		borderBlockStartColor: color.line,
	},
	once: { marginBlockStart: 12 },
	head: { display: "flex", alignItems: "center", gap: space.lg },
	name: { display: "flex", flexDirection: "column", flexGrow: 1, minWidth: 0, gap: 2 },
	label: { fontSize: font.base, fontWeight: 500, color: color.fg },
	how: { fontSize: font.base, color: color.muted, lineHeight: 1.45 },
	text: {
		margin: 0,
		fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
		fontSize: font.meta,
		color: color.fg,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		userSelect: "all",
	},
})

/**
 * Where this workspace's address is, and one block for each app in clientsOf: its setup with the
 * address filled in and a Copy that puts that block's text on the clipboard. Settings and the
 * setup after starting the workspace both place it. With no address known it says why, and a run on
 * this machine shows the blocks with a gap where it goes and nothing to copy: a text with a gap in
 * it is not one to paste.
 */
export const ConnectClients = Html.component({
	name: "SettingsConnectClients",
	reads: { locale: localeSource },
	model: Schema.Struct({
		/** whether the less used apps are shown too; a page kept in the browser's history by an earlier build says nothing of it */
		all: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	}),
	message: McpClientsMessage,
	queries: { door: { query: GetDoor, args: () => ({}) } },
})
	.make({
		init: () => ({ all: false }),
		update: ($, message) =>
			McpClientsMessage.match(message, {
				ClickedOtherApps: () => $.evolve({ all: !$.model.all }),
				ClickedCopy: ({ text, title }) => $.run(CopyText.make({ text, title })),
				CopySettled: ({ title, copied }) =>
					$.send(
						ToastProvider,
						showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
					),
			}),
		view: (h, model) => {
			const copyButton = (label: string, text: string, title: string) =>
				Button(h, { size: "sm", emphasis: "outline" })
					.attrs({ "aria-label": label })
					.on("click", McpClientsMessage.ClickedCopy({ text, title }))
					.children(say(h, "settings.copy"))
			const said = (words: string) =>
				h.p.attrs({ role: "status", ...sx(part.empty) }).children(words)
			const card = (...children: Array<View.Input<McpClientsMessage>>) =>
				h.div.attrs(sx(part.card)).children(...children)
			const clients = clientsOf(h)
			const blocks = (mcp: string | null) =>
				card(
					(model.all ? clients : clients.slice(0, COMMON_CLIENTS)).map((client) => {
						const text = client.text(mcp ?? MCP_GAP)
						return h.section
							.key(client.name)
							.attrs({ "aria-label": client.name, ...sx(styles.block) })
							.children(
								h.div
									.attrs(sx(styles.head))
									.children(
										h.div
											.attrs(sx(styles.name))
											.children(
												h.span.attrs(sx(styles.label)).children(client.name),
												h.span.attrs(sx(styles.how)).children(client.how),
											),
										mcp === null
											? null
											: copyButton(
													say(h, "settings.mcpClients.copyFor", { name: client.name }),
													text,
													say(h, "settings.mcpClients.copiedFor", { name: client.name }),
												),
									),
								h.pre.attrs(sx(styles.text)).children(text),
							)
					}),
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", McpClientsMessage.ClickedOtherApps())
						.children(
							say(h, model.all ? "settings.mcpClients.fewer" : "settings.mcpClients.others"),
						),
				)
			const at = addressOf(h.queries.door)
			switch (at._tag) {
				case "Reading": {
					return card(said(sayDoor(h, "settings.door.reading")))
				}
				case "Unread": {
					return card(said(sayDoor(h, "settings.door.unread")))
				}
				case "Unknown": {
					return card(said(sayDoor(h, "settings.door.unknown")))
				}
				case "Local": {
					return h.div.children(
						card(said(sayDoor(h, "settings.door.localPrinted"))),
						blocks(null),
						said(sayDoor(h, "settings.door.localSets")),
					)
				}
				case "Known": {
					return h.div.children(
						card(
							row(
								h,
								say(h, "settings.mcpClients.url"),
								h.span.attrs(sx(part.code)).children(at.mcp),
								copyButton(
									say(h, "settings.copy"),
									at.mcp,
									say(h, "settings.mcpClients.urlCopied"),
								),
							),
						),
						h.p.attrs(sx(part.lede, styles.once)).children(say(h, "settings.mcpClients.once")),
						blocks(at.mcp),
					)
				}
			}
		},
	})
	.pipe(Component.provide(CopyText.layer))

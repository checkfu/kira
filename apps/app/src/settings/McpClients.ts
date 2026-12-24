import { CONNECTOR } from "@kira/wire/ConnectorInstall"
import { Component, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import * as stylex from "@stylexjs/stylex"
import { CopyText } from "../Clipboard.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { DOOR_UNREAD, GetDoor } from "./Door.ts"
import { part, row } from "./parts.ts"

// How each common AI app is given this workspace's address: one entry for each, written from that
// app's own documentation (the comment on an entry names its page). A new app is one entry in
// CLIENTS; McpClients.test.ts makes every entry's text for a sample address and reads the JSON and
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

/** How many of CLIENTS are shown first: the ones most people use. The rest are one press away. */
export const COMMON_CLIENTS = 2

/** Where an app is added by address: every entry here is one of the apps people use today. */
export const CLIENTS: ReadonlyArray<McpClient> = [
	{
		// code.claude.com/docs/en/mcp
		name: "Claude Code",
		how: "Run it in a terminal. Inside Claude Code, /mcp signs in.",
		kind: "command",
		text: connectCommand,
	},
	{
		// developers.openai.com/codex/mcp
		name: "Codex",
		how: "Run both in a terminal: the first adds it, the second signs in.",
		kind: "command",
		text: (mcp) => `codex mcp add ${NAME} --url ${mcp}\ncodex mcp login ${NAME}`,
	},
	{
		// developers.openai.com/codex/mcp: the file the command writes, ~/.codex/config.toml
		name: "Codex, config file",
		how: "Add it to ~/.codex/config.toml, then run codex mcp login kira.",
		kind: "toml",
		text: (mcp) => `[mcp_servers.${NAME}]\nurl = ${JSON.stringify(mcp)}`,
	},
	{
		// cursor.com/docs/mcp
		name: "Cursor",
		how: "Add it to ~/.cursor/mcp.json (or .cursor/mcp.json in one project).",
		kind: "json",
		text: (mcp) => json({ mcpServers: { [NAME]: { url: mcp } } }),
	},
	{
		// code.visualstudio.com/docs/copilot/reference/mcp-configuration
		name: "VS Code",
		how: "Add it to .vscode/mcp.json in a project, or run MCP: Open User Configuration for every project.",
		kind: "json",
		text: (mcp) => json({ servers: { [NAME]: { type: "http", url: mcp } } }),
	},
	{
		// geminicli.com/docs/tools/mcp-server
		name: "Gemini CLI",
		how: "Run it in a terminal. Inside Gemini CLI, /mcp auth kira signs in.",
		kind: "command",
		text: (mcp) => `gemini mcp add --scope user --transport http ${NAME} ${mcp}`,
	},
	{
		// claude.com/docs/connectors/custom/add-unlisted
		name: "Claude on the web and desktop",
		how: "Add it as a custom connector.",
		kind: "steps",
		text: (mcp) =>
			[
				"1. Open Customize, then Connectors (claude.ai/customize/connectors).",
				"2. Select Add, then Add custom connector.",
				`3. Enter the address ${mcp} and the name kira, then Continue.`,
				"4. Keep the sign-in settings Claude detects, then Add.",
				"5. Select Connect, and sign in.",
			].join("\n"),
	},
	{
		// developers.openai.com/api/docs/guides/developer-mode
		name: "ChatGPT",
		how: "Add it as a custom MCP server.",
		kind: "steps",
		text: (mcp) =>
			[
				"1. Open chatgpt.com/plugins, select the plus button, then Add custom MCP server.",
				`2. Enter the name kira and, under Connection, the Server URL ${mcp}.`,
				"3. Choose OAuth for authentication, confirm the warning, then Create as a plugin.",
				"4. Install it, and sign in when asked.",
			].join("\n"),
	},
	{
		name: "Any other app",
		how: "Anything that adds a remote MCP server by address.",
		kind: "steps",
		text: (mcp) =>
			`Address: ${mcp}\nIt is a remote MCP server over streamable HTTP that signs in by OAuth: the app opens your browser to sign in as you.`,
	},
	{
		name: "An app that only starts local programs",
		how: "Run it in a clone of kira, as Machines in Code shows. It signs you in, then prints the command for the app to start.",
		kind: "command",
		text: (mcp) => `${CONNECTOR} mcp ${mcp}`,
	},
]

/** What the blocks say in place of an address this page does not know. */
export const MCP_GAP = "<door address>/mcp"

/** What the page says where this workspace has not said where AI apps connect: nothing to run or read. */
export const DOOR_UNKNOWN =
	"This workspace hasn't said where AI apps connect. Ask whoever set it up for the address."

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
		: Option.match(AsyncResult.value(door), {
				onNone: () => ({ _tag: "Reading" }),
				onSome: ({ url, local }) =>
					url !== null
						? { _tag: "Known", mcp: `${url}/mcp` }
						: local === true
							? { _tag: "Local" }
							: { _tag: "Unknown" },
			})

/**
 * What a run on this machine says where it was not told its door: the address is in what it printed
 * as it started, and a setting makes this page say it from then on. The blocks below it have a gap
 * where the address goes, which is the person's to fill.
 */
export const DOOR_LOCAL_PRINTED =
	'This kira runs on this machine. "bun run dev" printed a line with app and door: the door address in it is where AI apps connect.'
export const DOOR_LOCAL_COMMAND = connectCommand(MCP_GAP)
export const DOOR_LOCAL_SETS =
	'Set KIRA_DOOR_URL to that address and start "bun run dev" again, and this page shows it from then on.'

/** Said once above the blocks: the sign-in is the same for every app. */
export const SIGN_IN_ONCE =
	"Each app signs in as you, in your browser, the first time it connects. Pick yours and paste the address in."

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
 * Where this workspace's address is, and one block for each app in CLIENTS: its setup with the
 * address filled in and a Copy that puts that block's text on the clipboard. Settings and the
 * setup after starting the workspace both place it. With no address known it says why, and a run on
 * this machine shows the blocks with a gap where it goes and nothing to copy: a text with a gap in
 * it is not one to paste.
 */
export const ConnectClients = Html.component({
	name: "SettingsConnectClients",
	model: Schema.Struct({ showing: Schema.Literals(["Common", "All"]) }),
	message: McpClientsMessage,
	queries: { door: { query: GetDoor, args: () => ({}) } },
})
	.make({
		init: () => ({ showing: "Common" as const }),
		update: ($, message) =>
			McpClientsMessage.match(message, {
				ClickedOtherApps: () =>
					$.evolve({ showing: $.model.showing === "Common" ? "All" : "Common" }),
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
					.children("Copy")
			const said = (words: string) =>
				h.p.attrs({ role: "status", ...sx(part.empty) }).children(words)
			const card = (...children: Array<View.Input<McpClientsMessage>>) =>
				h.div.attrs(sx(part.card)).children(...children)
			const blocks = (mcp: string | null) =>
				card(
					(model.showing === "All" ? CLIENTS : CLIENTS.slice(0, COMMON_CLIENTS)).map((client) => {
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
											: copyButton(`Copy for ${client.name}`, text, `${client.name} setup copied`),
									),
								h.pre.attrs(sx(styles.text)).children(text),
							)
					}),
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", McpClientsMessage.ClickedOtherApps())
						.children(model.showing === "All" ? "Fewer apps" : "Other apps"),
				)
			const at = addressOf(h.queries.door)
			switch (at._tag) {
				case "Reading": {
					return card(said("Reading this workspace's address…"))
				}
				case "Unread": {
					return card(said(DOOR_UNREAD))
				}
				case "Unknown": {
					return card(said(DOOR_UNKNOWN))
				}
				case "Local": {
					return h.div.children(card(said(DOOR_LOCAL_PRINTED)), blocks(null), said(DOOR_LOCAL_SETS))
				}
				case "Known": {
					return h.div.children(
						card(
							row(
								h,
								"Server URL",
								h.span.attrs(sx(part.code)).children(at.mcp),
								copyButton("Copy", at.mcp, "Server URL copied"),
							),
						),
						h.p.attrs(sx(part.lede, styles.once)).children(SIGN_IN_ONCE),
						blocks(at.mcp),
					)
				}
			}
		},
	})
	.pipe(Component.provide(CopyText.layer))

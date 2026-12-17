import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Schema } from "effect"
import * as stylex from "@stylexjs/stylex"
import { CopyText } from "../Clipboard.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { part } from "./parts.ts"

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
				`3. Enter the address ${mcp} and the name Kira, then Continue.`,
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
				`2. Enter the name Kira and, under Connection, the Server URL ${mcp}.`,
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
]

/** What the blocks say in place of an address this page does not know. */
export const MCP_GAP = "<door address>/mcp"

const McpClientsMessage = UiSchema.TaggedEnum({
	ClickedCopy: { text: Schema.String, title: Schema.String },
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
})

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
 * One block for each app in CLIENTS, with the address filled in and a Copy button that puts that
 * block's text on the clipboard. With no address (`mcp` null) each block shows a gap where it goes,
 * and nothing to copy: a text with a gap in it is not one to paste.
 */
export const ConnectClients = Html.component({
	name: "SettingsConnectClients",
	props: Schema.Struct({ mcp: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({}),
	message: McpClientsMessage,
})
	.make({
		init: () => ({}),
		update: ($, message) =>
			McpClientsMessage.match(message, {
				ClickedCopy: ({ text, title }) => $.run(CopyText.make({ text, title })),
				CopySettled: ({ title, copied }) =>
					$.send(
						ToastProvider,
						showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
					),
			}),
		view: (h) => {
			const { mcp } = h.props
			return h.div.attrs(sx(part.card)).children(
				CLIENTS.map((client) => {
					const text = client.text(mcp ?? MCP_GAP)
					return h.section
						.key(client.name)
						.attrs({ "aria-label": client.name, ...sx(styles.block) })
						.children(
							h.div.attrs(sx(styles.head)).children(
								h.div
									.attrs(sx(styles.name))
									.children(
										h.span.attrs(sx(styles.label)).children(client.name),
										h.span.attrs(sx(styles.how)).children(client.how),
									),
								mcp === null
									? null
									: Button(h, { size: "sm", emphasis: "outline" })
											.attrs({ "aria-label": `Copy for ${client.name}` })
											.on(
												"click",
												McpClientsMessage.ClickedCopy({
													text,
													title: `${client.name} setup copied`,
												}),
											)
											.children("Copy"),
							),
							h.pre.attrs(sx(styles.text)).children(text),
						)
				}),
			)
		},
	})
	.pipe(Component.provide(CopyText.layer))

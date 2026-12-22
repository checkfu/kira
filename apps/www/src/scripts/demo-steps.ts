export type ToolId =
	| "issues"
	| "docs"
	| "designs"
	| "whiteboards"
	| "chat"
	| "code"
	| "automations"
	| "bots"

export type McpCall = (
	| { readonly fn: "UI demo"; readonly args: string }
	| { readonly fn: "get" | "search" | "act" | "activity"; readonly args: object }
) & {
	readonly lines: ReadonlyArray<readonly ["ok" | "r", string]>
}

export interface McpStep {
	readonly label: string
	readonly call: McpCall
	readonly then?: McpCall
	readonly go: string
	readonly after: boolean
}

const ATLAS_CHAT = `/bots/chats/chat_${"1".repeat(32)}`

export const APP_MCP_STEPS: ReadonlyMap<ToolId, ReadonlyArray<McpStep>> = new Map([
	[
		"issues",
		[
			{
				label: "File issue",
				call: {
					fn: "act",
					args: {
						command: "IssueFile",
						input: { title: "Fix mobile tab overflow on iOS Safari", project: "Website" },
					},
					lines: [["ok", "✓ Filed KIR-12"]],
				},
				go: "/issues",
				after: true,
			},
			{
				label: "Inspect KIR-12",
				call: {
					fn: "get",
					args: { issue: "KIR-12" },
					lines: [["r", "KIR-12  Fix mobile tab overflow on iOS Safari"]],
				},
				go: "/issue/KIR-12",
				after: true,
			},
			{
				label: "Board view",
				call: {
					fn: "search",
					args: { status: "open" },
					lines: [["ok", "✓ 11 open issues"]],
				},
				go: "/issues?view=board",
				after: false,
			},
		],
	],
	[
		"docs",
		[
			{
				label: "Suggest edit",
				call: {
					fn: "act",
					args: {
						command: "DocSuggest",
						input: {
							doc: "doc_notes",
							summary: "Add launch checks",
							edits: [{ insert: "- Verify Safari", after: null }],
						},
					},
					lines: [["ok", "✓ Proposed inline edit on Changelog 1.0 · Accept or reject"]],
				},
				go: "/doc/doc_notes",
				after: true,
			},
			{
				label: "Read guide",
				call: {
					fn: "get",
					args: { doc: "doc_runbook" },
					lines: [["ok", "✓ Self-hosting guide · git clone → bun install → bun run deploy"]],
				},
				go: "/doc/doc_runbook",
				after: false,
			},
			{
				label: "MCP spec",
				call: {
					fn: "get",
					args: { doc: "doc_mcp" },
					lines: [["ok", "✓ <door URL>/mcp · scoped per agent · one-click undo"]],
				},
				go: "/doc/doc_mcp",
				after: false,
			},
		],
	],
	[
		"designs",
		[
			{
				label: "Redesign hero",
				call: {
					fn: "act",
					args: {
						command: "DesignDraw",
						input: {
							design: "doc_design",
							html: '<div style="width:960px"><h1>Own your context</h1></div>',
						},
					},
					lines: [["ok", "✓ Drew updated hero on Landing hero"]],
				},
				then: {
					fn: "act",
					args: {
						command: "DesignChange",
						input: { design: "doc_design", layer: "title", styles: { "font-size": "48px" } },
					},
					lines: [["ok", "✓ Updated title size · change 42"]],
				},
				go: "/design/doc_design",
				after: true,
			},
			{
				label: "Undo edit",
				call: {
					fn: "act",
					args: { command: "Undo", input: { change: 42 } },
					lines: [["ok", "✓ Undid title size change"]],
				},
				go: "/design/doc_design",
				after: false,
			},
		],
	],
	[
		"whiteboards",
		[
			{
				label: "Add check",
				call: {
					fn: "act",
					args: {
						command: "WhiteboardDraw",
						input: {
							whiteboard: "wb_launch",
							shapes: [{ kind: "sticky", x: 240, y: 80, text: "CI green ✓" }],
						},
					},
					lines: [["ok", "✓ Added CI green ✓ to Launch flow"]],
				},
				go: "/whiteboard/wb_launch",
				after: true,
			},
			{
				label: "MCP diagram",
				call: {
					fn: "get",
					args: { doc: "wb_mcp" },
					lines: [["ok", "✓ MCP architecture · Agent → Door Worker → SQLite DO"]],
				},
				go: "/whiteboard/wb_mcp",
				after: false,
			},
			{
				label: "Launch flow",
				call: {
					fn: "get",
					args: { doc: "wb_launch" },
					lines: [["ok", "✓ Launch flow · Freeze 1.0 → Green CI? → Ship 1.0"]],
				},
				go: "/whiteboard/wb_launch",
				after: false,
			},
		],
	],
	[
		"chat",
		[
			{
				label: "Post update",
				call: {
					fn: "act",
					args: {
						command: "MessagePost",
						input: { channel: "launch", body: "Hero + Changelog + KIR-12 ready" },
					},
					lines: [["ok", "✓ Posted in #launch as Claude (for Ana)"]],
				},
				go: "/chat/c_launch",
				after: true,
			},
			{
				label: "Read #support",
				call: {
					fn: "get",
					args: { channel: "support", limit: 10 },
					lines: [["r", "Theo: Safari redirect fix verified · kira/s_fix ready"]],
				},
				go: "/chat/c_support",
				after: false,
			},
			{
				label: "Back to #launch",
				call: {
					fn: "get",
					args: { channel: "launch", limit: 10 },
					lines: [["ok", "✓ #launch · 6 messages · 9 of 11 complete"]],
				},
				go: "/chat/c_launch",
				after: false,
			},
		],
	],
	[
		"code",
		[
			{
				label: "Inspect session",
				call: {
					fn: "get",
					args: { code: "s_fix" },
					lines: [["ok", "✓ kira/s_fix · apps/app/worker.ts +3 -1 · 4 tests passing"]],
				},
				go: "/code/s_fix",
				after: true,
			},
			{
				label: "Rate limit",
				call: {
					fn: "get",
					args: { code: "s_rate" },
					lines: [["ok", "✓ kira/s_rate · 60 req/min limit · 6 tests passing"]],
				},
				go: "/code/s_rate",
				after: false,
			},
			{
				label: "CSV export",
				call: {
					fn: "get",
					args: { code: "s_csv" },
					lines: [["ok", "✓ kira/s_csv · RFC 4180 export · 5 tests passing"]],
				},
				go: "/code/s_csv",
				after: false,
			},
		],
	],
	[
		"automations",
		[
			{
				label: "Run triage",
				call: {
					fn: "act",
					args: { command: "AutomationRun", input: { automation: "auto_triage" } },
					lines: [["ok", "✓ Started triage · run #4"]],
				},
				go: "/automations/runs",
				after: true,
			},
			{
				label: "Inspect rules",
				call: {
					fn: "search",
					args: { text: "Triage" },
					lines: [["ok", "✓ Triage new bug reports · auto_triage"]],
				},
				go: "/automations",
				after: false,
			},
		],
	],
	[
		"bots",
		[
			{
				label: "Ask Atlas",
				call: {
					fn: "UI demo",
					args: "Ask Atlas about blockers for 1.0",
					lines: [["ok", "✓ Atlas checked 3 blockers: KIR-11, KIR-2, KIR-3"]],
				},
				go: ATLAS_CHAT,
				after: false,
			},
			{
				label: "Audit log",
				call: {
					fn: "activity",
					args: { take: 5 },
					lines: [["ok", "✓ 5 recent workspace changes"]],
				},
				go: "/bots",
				after: false,
			},
			{
				label: "Your bots",
				call: {
					fn: "UI demo",
					args: "Open Your bots",
					lines: [["ok", "✓ Atlas, Standup, Triage, Docs Writer · Ready"]],
				},
				go: "/bots/yours",
				after: false,
			},
		],
	],
])

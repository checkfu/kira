export const mcpClientsLabels = {
	"settings.mcpClients.url": "Server URL",
	"settings.mcpClients.urlCopied": "Server URL copied",
	"settings.mcpClients.once":
		"Each app signs in as you, in your browser, the first time it connects. Pick yours and paste the address in.",
	"settings.mcpClients.others": "Other apps",
	"settings.mcpClients.fewer": "Fewer apps",
	"settings.mcpClients.copyFor": "Copy for {name}",
	"settings.mcpClients.copiedFor": "{name} setup copied",
	"settings.mcpClients.claudeCode": "Run it in a terminal. Inside Claude Code, /mcp signs in.",
	"settings.mcpClients.codex": "Run both in a terminal: the first adds it, the second signs in.",
	"settings.mcpClients.codexFileName": "Codex, config file",
	"settings.mcpClients.codexFile": "Add it to ~/.codex/config.toml, then run codex mcp login kira.",
	"settings.mcpClients.cursor":
		"Add it to ~/.cursor/mcp.json (or .cursor/mcp.json in one project).",
	"settings.mcpClients.vsCode":
		"Add it to .vscode/mcp.json in a project, or run MCP: Open User Configuration for every project.",
	"settings.mcpClients.gemini": "Run it in a terminal. Inside Gemini CLI, /mcp auth kira signs in.",
	"settings.mcpClients.claudeName": "Claude on the web and desktop",
	"settings.mcpClients.claude": "Add it as a custom connector.",
	"settings.mcpClients.claudeSteps":
		"1. Open Customize, then Connectors (claude.ai/customize/connectors).\n2. Select Add, then Add custom connector.\n3. Enter the address {address} and the name kira, then Continue.\n4. Keep the sign-in settings Claude detects, then Add.\n5. Select Connect, and sign in.",
	"settings.mcpClients.chatGpt": "Add it as a custom MCP server.",
	"settings.mcpClients.chatGptSteps":
		"1. Open chatgpt.com/plugins, select the plus button, then Add custom MCP server.\n2. Enter the name kira and, under Connection, the Server URL {address}.\n3. Choose OAuth for authentication, confirm the warning, then Create as a plugin.\n4. Install it, and sign in when asked.",
	"settings.mcpClients.anyName": "Any other app",
	"settings.mcpClients.any": "Anything that adds a remote MCP server by address.",
	"settings.mcpClients.anySteps":
		"Address: {address}\nIt is a remote MCP server over streamable HTTP that signs in by OAuth: the app opens your browser to sign in as you.",
	"settings.mcpClients.localName": "An app that only starts local programs",
	"settings.mcpClients.local":
		"Run it in a clone of kira, as Machines in Code shows. It signs you in, then prints the command for the app to start.",
} as const

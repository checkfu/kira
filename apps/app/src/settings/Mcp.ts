import { Schema } from "effect"
import { Html } from "effect/ui/html"
import { ConnectedBots } from "../ConnectedBots.ts"
import { localeSource } from "../ui/uicontext/components/locale/key.ts"
import { labels as wordsOf } from "../ui/uicontext/components/locale/labels.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { DesignSkill } from "./DesignSkill.ts"
import { mcpLabels } from "./locale/en/mcp.ts"
import { skillLabels } from "./locale/en/skill.ts"
import { ConnectClients } from "./McpClients.ts"
import { header, part } from "./parts.ts"
import { ScriptKeys } from "./ScriptKeys.ts"

const { t: say } = wordsOf({ ...mcpLabels, ...skillLabels })

/** Where a bot connects to this workspace, how each common app is connected, and who is. */
export const Mcp = Html.component({
	name: "SettingsMcp",
	reads: { locale: localeSource },
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.div
			.attrs(sx(part.section))
			.children(
				...header(h, say(h, "settings.mcp.title"), say(h, "settings.mcp.lede")),
				ConnectClients(h, { key: "clients" }),
				h.h3.attrs(sx(part.heading)).children(say(h, "settings.skill.title")),
				h.p.attrs(sx(part.lede, part.afterHeading)).children(say(h, "settings.skill.lede")),
				DesignSkill(h, { key: "design-skill" }),
				ScriptKeys(h, { key: "script-keys" }),
				h.h3.attrs(sx(part.heading)).children(say(h, "settings.mcp.connected")),
				h.p.attrs(sx(part.lede, part.afterHeading)).children(say(h, "settings.mcp.connectedLede")),
				h.div.attrs(sx(part.sections)).children(ConnectedBots(h, { key: "connected" })),
			),
})

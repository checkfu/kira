import { Schema } from "effect"
import { Html } from "effect/ui/html"
import { ConnectedBots } from "../ConnectedBots.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { DesignSkill } from "./DesignSkill.ts"
import { ConnectClients } from "./McpClients.ts"
import { header, part } from "./parts.ts"

/** Where a bot connects to this workspace, how each common app is connected, and who is. */
export const Mcp = Html.component({
	name: "SettingsMcp",
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.div
			.attrs(sx(part.section))
			.children(
				...header(
					h,
					"Connect an AI app",
					"Let an AI app read and change this workspace as you. It signs in as you and everything it does is recorded and can be undone.",
				),
				ConnectClients(h, { key: "clients" }),
				h.h3.attrs(sx(part.heading)).children("Design skill"),
				h.p
					.attrs(sx(part.lede, part.afterHeading))
					.children(
						"With it, a coding agent works by the design guide without being told to: it looks first, says a brief and checks what it drew. Download it, then run your agent's command.",
					),
				DesignSkill(h, { key: "design-skill" }),
				h.h3.attrs(sx(part.heading)).children("Connected apps"),
				h.p
					.attrs(sx(part.lede, part.afterHeading))
					.children(
						"The apps connected as bots. Pause one and its calls are refused while it stays signed in; disconnect ends its access. What a bot you don't trust writes is marked as from outside.",
					),
				h.div.attrs(sx(part.sections)).children(ConnectedBots(h, { key: "connected" })),
			),
})

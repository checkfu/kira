import { Schema } from "effect"

// Where an agent's workspace stands, with no host.

export const WorkspaceStatus = /* @__PURE__ */ Schema.Literals([
	"setup",
	"running",
	"waiting",
	"checks",
	"failed",
	"conflicts",
	"ready",
	"merged",
	"idle",
	"stopped",
	"queued",
	"rested",
	"done",
])
export type WorkspaceStatus = typeof WorkspaceStatus.Type

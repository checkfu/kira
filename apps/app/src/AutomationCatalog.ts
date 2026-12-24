import type { CatalogAppKey } from "@kira/board/ActCatalog"
import type { IconName } from "./ui/uicontext/components/icons/paths.ts"

// The marks of the apps whose actions an automation can take: what the words of an action are
// (ActCatalog.ts, in the board, so a run's trace says them too) and how its app is drawn.

export const APP_ICONS = {
	issues: "issues",
	projects: "cube",
	docs: "doc",
	tables: "table",
	chat: "chat",
	designs: "palette",
	whiteboards: "shapes",
	code: "branch",
} as const satisfies Readonly<Record<CatalogAppKey, IconName>>

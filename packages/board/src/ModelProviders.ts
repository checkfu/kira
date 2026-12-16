// The model providers a workspace may keep a key for, and where a key of each is made. The ids
// are the agent service's own, which a model's name begins with ("openai/gpt-…") and what a key
// is saved under; the table is shared by the page that keeps the keys (Settings → AI models) and
// by whatever names a provider beside a model. A key's value never passes through here.

/**
 * One provider's row on the page: its id on the agent service, its name, where its key is made,
 * and what such a key begins with. The beginning is a soft warning while typing, never a rule:
 * the agent service's own check of the key is the one that counts.
 */
export const MODEL_PROVIDERS = [
	{
		id: "openai",
		label: "OpenAI",
		keyUrl: "https://platform.openai.com/api-keys",
		hint: "sk-",
	},
	{
		id: "anthropic",
		label: "Anthropic",
		keyUrl: "https://console.anthropic.com/settings/keys",
		hint: "sk-ant-",
	},
	{
		id: "google-gemini",
		label: "Google Gemini",
		keyUrl: "https://aistudio.google.com/apikey",
		hint: "AIza",
	},
	{
		id: "zai",
		label: "Z.ai",
		keyUrl: "https://z.ai/manage-apikey/apikey-list",
		hint: "",
		// one key is saved under each of these: the general API and the coding plan's
		variants: ["zai", "zai-coding-plan"],
	},
	{
		id: "openrouter",
		label: "OpenRouter",
		keyUrl: "https://openrouter.ai/keys",
		hint: "sk-or-",
	},
] as const

/** The rows' ids, and the coding plan's beside Z.ai's. */
export type ListedProviderId = (typeof MODEL_PROVIDERS)[number]["id"] | "zai-coding-plan"

/** Whether an id is one the page lists: a row's own, or one of its variants'. */
export const isListed = (id: string): boolean =>
	MODEL_PROVIDERS.some(
		(each) => each.id === id || ("variants" in each && each.variants.includes(id)),
	)

/** The row an id is saved under: its own row, or the one whose variant it is. */
export const rowOf = (id: string): (typeof MODEL_PROVIDERS)[number] | undefined =>
	MODEL_PROVIDERS.find(
		(each) => each.id === id || ("variants" in each && each.variants.includes(id)),
	)

/** The provider ids one row stands for: its own, and its variants'. */
export const idsOf = (row: (typeof MODEL_PROVIDERS)[number]): ReadonlyArray<string> =>
	"variants" in row ? row.variants : [row.id]

/** A provider's name, or its id when it is one the table doesn't list (a workspace's own). */
export const labelOf = (id: string): string => rowOf(id)?.label ?? id

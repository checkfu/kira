// The model providers a workspace may keep a key for, and where a key of each is made. The ids
// are the agent service's own, which a model's name begins with ("openai/gpt-…") and what a key
// is saved under; the table is shared by the page that keeps the keys (Settings → AI models) and
// by whatever names a provider beside a model. A key's value never passes through here.

/**
 * One provider's row on the page: its id on the agent service, its name, where its key is made,
 * and what such a key begins with. The beginning is a soft warning while typing, never a rule:
 * the agent service's own check of the key is the one that counts.
 */
export interface ModelProvider {
	readonly id: string
	readonly label: string
	/** Where a key of this provider's is made, linked from the sheet that asks for one. */
	readonly keyUrl: string
	/** What a key of this provider's begins with; none when its keys begin different ways. */
	readonly hint: string
	/** The ids a key is saved under beside the row's own: the general API and the coding plan's. */
	readonly variants: ReadonlyArray<string>
}

export const MODEL_PROVIDERS: ReadonlyArray<ModelProvider> = [
	{
		id: "openai",
		label: "OpenAI",
		keyUrl: "https://platform.openai.com/api-keys",
		hint: "sk-",
		variants: [],
	},
	{
		id: "anthropic",
		label: "Anthropic",
		keyUrl: "https://console.anthropic.com/settings/keys",
		hint: "sk-ant-",
		variants: [],
	},
	{
		id: "google-gemini",
		label: "Google Gemini",
		keyUrl: "https://aistudio.google.com/apikey",
		hint: "AIza",
		variants: [],
	},
	{
		id: "zai",
		label: "Z.ai",
		keyUrl: "https://z.ai/manage-apikey/apikey-list",
		hint: "",
		variants: ["zai-coding-plan"],
	},
	{
		id: "openrouter",
		label: "OpenRouter",
		keyUrl: "https://openrouter.ai/keys",
		hint: "sk-or-",
		variants: [],
	},
]

/** Whether an id is one the page lists: a row's own, or one of its variants'. */
export const isListed = (id: string): boolean =>
	MODEL_PROVIDERS.some((each) => each.id === id || each.variants.includes(id))

/** The row an id is saved under: its own row, or the one whose variant it is. */
export const rowOf = (id: string): ModelProvider | undefined =>
	MODEL_PROVIDERS.find((each) => each.id === id || each.variants.includes(id))

/** The provider ids one row stands for: its own, and its variants'. */
export const idsOf = (row: ModelProvider): ReadonlyArray<string> => [row.id, ...row.variants]

/** A provider's name, or its id when it is one the table doesn't list (a workspace's own). */
export const labelOf = (id: string): string => rowOf(id)?.label ?? id

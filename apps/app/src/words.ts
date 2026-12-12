// The words Kira gives uicontext's pieces where their own don't fit: Code's list holds sessions,
// not workspaces, and a session starts in a project until environments come.

export const KIRA_WORDS = {
	// the inbox's sidebar already has "All": its own switch is about read and unread
	"inbox.all": "Everything",
	"workspaceList.newWorkspace": "New session",
	"workspaceList.noWorkspacesYet": "No sessions yet",
	"workspaceList.all": "Sessions",
	"environmentPicker.environment": "Project",
	"environmentPicker.none": "No project",
	"environmentPicker.noneHint": "A session on its own",
	"environmentPicker.find": "Find a project…",
	"environmentPicker.noMatch": "No project matches",
} satisfies Readonly<Record<string, string>>

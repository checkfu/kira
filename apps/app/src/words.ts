// The words kira gives uicontext's pieces where their own don't fit: Code's list holds sessions,
// not workspaces, and a session starts in a project until environments come.

export const KIRA_WORDS = {
	"workspaceList.newWorkspace": "New session",
	"workspaceList.noWorkspacesYet": "No sessions yet",
	"workspaceList.all": "Sessions",
	// what the Display menu's switch does: a group's still-working sessions fold into one line
	"workspaceList.foldWorking": "Collapse sessions that are still working",
	"workspaceList.whose": "Show",
	"workspaceList.whoseMine": "My sessions",
	"workspaceList.whoseEveryone": "Everyone’s sessions",
	// a list's nested rows are issues' sub-issues, the only ones a record list nests
	"recordList.hideSubItems": "Hide sub-issues ({count})",
	"recordList.showSubItems": "Show sub-issues ({count})",
	// a table's columns are called columns in its every menu
	"table.hideField": "Hide column",
	"environmentPicker.environment": "Project",
	"environmentPicker.none": "No project",
	"environmentPicker.noneHint": "A session on its own",
	"environmentPicker.find": "Find a project…",
	"environmentPicker.noMatch": "No project matches",
} satisfies Readonly<Record<string, string>>

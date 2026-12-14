// The words Kira gives uicontext's pieces where their own don't fit: Code's list holds sessions,
// not workspaces, and a session starts in a project until environments come.

export const KIRA_WORDS = {
	// the inbox's sidebar already has "All": its own switch is about read and unread
	"inbox.all": "Everything",
	"workspaceList.newWorkspace": "New session",
	"workspaceList.noWorkspacesYet": "No sessions yet",
	"workspaceList.all": "Sessions",
	// what the Display menu's switch does: a group's still-working sessions fold into one line
	"workspaceList.foldWorking": "Collapse sessions that are still working",
	"workspaceList.whose": "Show",
	"workspaceList.whoseMine": "My sessions",
	"workspaceList.whoseEveryone": "Everyone’s sessions",
	"environmentPicker.environment": "Project",
	"environmentPicker.none": "No project",
	"environmentPicker.noneHint": "A session on its own",
	"environmentPicker.find": "Find a project…",
	"environmentPicker.noMatch": "No project matches",
	// the frame's ⌘B, as its ⌘/ list and the ? sheet both say it: in a text editor, the editor's bold
	"appShell.showOrHideTheSidebar": "Show or hide the sidebar; in a text editor, bold",
} satisfies Readonly<Record<string, string>>

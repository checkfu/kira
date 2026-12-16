import * as stylex from "@stylexjs/stylex"

// Which of light and dark an element shows, and everything inside it follows. (The kit's themes
// were once listed here, one per language; an app sets its own with defineTheme in AppTheme.ts.)

/** Which of light and dark to show. "system" follows the person's setting. */
export const scheme = stylex.create({
	system: { colorScheme: "light dark" },
	light: { colorScheme: "light" },
	dark: { colorScheme: "dark" },
})

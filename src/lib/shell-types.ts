/** Shared suite shell contracts. Adapters provide data, translated labels and application operations. */
export interface ShellLabels {
  profile: string;
  settings: string;
  star: string;
  reportIssue: string;
  help: string;
  language: string;
  signOut: string;
  navigation: string;
  theme: string;
  lightTheme: string;
  darkTheme: string;
  systemTheme: string;
  project: string;
  updateAvailable: string;
  loading: string;
  error: string;
  documentation: string;
  helpNavigation: string;
  helpActions: string;
  paletteShortcut: string;
  helpShortcut: string;
  closeShortcut: string;
  notifications: string;
  emptyNotifications: string;
  readAll: string;
  retry: string;
  birthdays: string;
  settingsHint: string;
  footerNote: string;
}
export function shellLabels(translate: (key: keyof ShellLabels) => string): ShellLabels {
  const keys: (keyof ShellLabels)[] = [
    "profile",
    "settings",
    "star",
    "reportIssue",
    "help",
    "language",
    "signOut",
    "navigation",
    "theme",
    "lightTheme",
    "darkTheme",
    "systemTheme",
    "project",
    "updateAvailable",
    "loading",
    "error",
    "documentation",
    "helpNavigation",
    "helpActions",
    "paletteShortcut",
    "helpShortcut",
    "closeShortcut",
    "notifications",
    "emptyNotifications",
    "readAll",
    "retry",
    "birthdays",
    "settingsHint",
    "footerNote",
  ];
  return Object.fromEntries(keys.map((key) => [key, translate(key)])) as unknown as ShellLabels;
}
export interface LocaleOption {
  code: string;
  name: string;
}
export interface LocaleControl {
  locale: string;
  locales: readonly LocaleOption[];
  onLocaleChange: (locale: string) => Promise<void>;
}
export interface HelpGroup {
  title: string;
  items: readonly { keys: string; description: string }[];
}
export function defaultHelpGroups(labels: ShellLabels): readonly HelpGroup[] {
  return [
    {
      title: labels.helpNavigation,
      items: [
        { keys: "Ctrl / Cmd + K", description: labels.paletteShortcut },
        { keys: "?", description: labels.helpShortcut },
        { keys: "Esc", description: labels.closeShortcut },
      ],
    },
  ];
}

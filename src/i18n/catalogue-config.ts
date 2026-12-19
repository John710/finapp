/** Application identity and compatible URL representation; shared runtime lives in routing/client/core. */
export const locales: string[] = JSON.parse(process.env.FINAPP_LOCALES ?? '["en","ru"]');
export const defaultLocale: string = "ru";
export const localeCookieName = "finapp.locale";
export const localePrefix: "never" | "as-needed" = "never";
export const legacyLocaleKey: string | null = "lang";

"use client";

/**
 * FinApp web — everything the interface needs around the tree: the theme, the language, the toasts,
 * the confirmation windows and the session. Mounted once by the root layout.
 */

import { ThemeProvider } from "next-themes";
import type { ReactNode } from "react";
import { AuthProvider } from "@/components/providers/auth-provider";
import { ConfirmProvider } from "@/components/providers/confirm-provider";
import { ToastProvider } from "@/components/providers/toast-provider";

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    // next-themes puts two markers on <html> at once: class="dark" for Tailwind's dark: variants
    // and data-theme="dark" for daisyUI, which is what actually swaps the palette.
    <ThemeProvider
      attribute={["class", "data-theme"]}
      defaultTheme="system"
      themes={["light", "dark"]}
      enableSystem
      disableTransitionOnChange
    >
      <ToastProvider>
        <ConfirmProvider>
          <AuthProvider>{children}</AuthProvider>
        </ConfirmProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

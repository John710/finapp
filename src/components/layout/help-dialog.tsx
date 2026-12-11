"use client";

/**
 * FinApp web — the help window.
 *
 * A short list of the keyboard shortcuts, opened from the account menu and by the `?` key. The
 * listener lives here (the window is always mounted inside the account menu), but the open state
 * belongs to the menu, so both ways of opening it meet in one place.
 */

import { useEffect } from "react";
import { Modal } from "@/components/modal";
import { useT } from "@/lib/i18n";

interface HelpGroup {
  title: string;
  items: { keys: string; desc: string }[];
}

export function HelpDialog({
  open,
  onOpen,
  onClose,
}: {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const t = useT();

  // The `?` key (Shift + /) opens the window anywhere, except while typing in a field.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const isHelpKey = event.key === "?" || (event.code === "Slash" && event.shiftKey);
      if (!isHelpKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable === true
      ) {
        return;
      }
      event.preventDefault();
      onOpen();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onOpen]);

  const groups: HelpGroup[] = [
    {
      title: t("help.navigation"),
      items: [
        { keys: "Ctrl + Shift + K", desc: t("help.cmd_palette") },
        { keys: "?", desc: t("help.show_help") },
        { keys: "Esc", desc: t("help.close_modal") },
      ],
    },
    {
      title: t("help.actions"),
      items: [
        { keys: "Ctrl + Enter", desc: t("help.save_form") },
        { keys: "Ctrl + Shift + N", desc: t("help.new_transaction") },
      ],
    },
  ];

  return (
    <Modal open={open} title={t("help.title")} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {groups.map((group) => (
          <div key={group.title} className="flex flex-col gap-2">
            <h3 className="font-medium text-base-content/60 text-xs uppercase tracking-wider">
              {group.title}
            </h3>
            <ul className="flex flex-col gap-1.5">
              {group.items.map((item) => (
                <li key={item.keys} className="flex items-center justify-between gap-3">
                  <span className="text-sm">{item.desc}</span>
                  <kbd className="rounded-selector bg-base-200 px-2 py-0.5 font-mono text-xs">
                    {item.keys}
                  </kbd>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Modal>
  );
}

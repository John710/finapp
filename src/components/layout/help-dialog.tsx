"use client";

/** Shared suite help: the same keyboard behavior and rows, with domain descriptions as data. */
import { useEffect } from "react";
import { Modal } from "@/components/modal";
import type { HelpGroup, ShellLabels } from "@/lib/shell-types";
export function HelpDialog({
  open,
  onOpen,
  onClose,
  labels,
  groups,
  documentationHref,
}: {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  labels: ShellLabels;
  groups: readonly HelpGroup[];
  documentationHref: string;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "?" && !(event.code === "Slash" && event.shiftKey)) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (
        target?.matches("input,textarea,select") ||
        target?.isContentEditable ||
        target?.closest(
          '[contenteditable="true"],[contenteditable=""],[contenteditable="plaintext-only"]',
        )
      )
        return;
      event.preventDefault();
      onOpen();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onOpen]);
  return (
    <Modal open={open} title={labels.help} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {groups.map((group) => (
          <section key={group.title} className="flex flex-col gap-2">
            <h3 className="text-base-content/60 text-xs font-medium tracking-wide uppercase">
              {group.title}
            </h3>
            <ul className="flex flex-col gap-1.5">
              {group.items.map((item) => (
                <li key={item.keys} className="flex items-center justify-between gap-3">
                  <span className="text-sm">{item.description}</span>
                  <kbd className="rounded-selector bg-base-200 px-2 py-0.5 font-mono text-xs">
                    {item.keys}
                  </kbd>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <a href={documentationHref} target="_blank" rel="noreferrer" className="link text-sm">
          {labels.documentation}
        </a>
      </div>
    </Modal>
  );
}

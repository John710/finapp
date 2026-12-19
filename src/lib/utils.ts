import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/** Merges classes and resolves Tailwind conflicts (the last one in a group wins). */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

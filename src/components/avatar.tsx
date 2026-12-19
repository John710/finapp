"use client";

/**
 * FinApp web — a person's picture.
 *
 * The backend answers `/users/me/avatar` with the image itself and an ETag, so the element is a
 * plain image; the first letter of the login stands in while there is none. `stamp` changes when a
 * new picture is uploaded, which is what makes the browser fetch it instead of the cached one.
 */

import { API_BASE } from "@/lib/api";
import { cn } from "@/lib/utils";

export function Avatar({
  login,
  hasAvatar,
  stamp,
  className,
}: {
  login: string;
  hasAvatar: boolean;
  /** Any value that changes with the picture (a timestamp). */
  stamp?: number;
  className?: string;
}) {
  if (hasAvatar) {
    return (
      // biome-ignore lint/performance/noImgElement: the image comes from the API, not from a build
      <img
        src={`${API_BASE}/users/me/avatar${stamp ? `?v=${stamp}` : ""}`}
        alt={login}
        className={cn("rounded-full bg-base-200 object-cover", className)}
      />
    );
  }

  return (
    <span
      className={cn(
        "flex items-center justify-center rounded-full bg-base-200 text-xs uppercase",
        className,
      )}
      aria-hidden
    >
      {login.slice(0, 1) || "?"}
    </span>
  );
}

"use client";

/**
 * FinApp web — the icon of a category.
 *
 * A category carries either a preset name (`icon`) or an uploaded SVG (`icon_custom`). The SVG is
 * drawn through an <img> data URI: scripts and external references are disabled in that context, so
 * nothing the file contains can run, on top of the sanitizing the backend already does.
 */

import {
  Baby,
  Banknote,
  BookOpen,
  Briefcase,
  Car,
  Coffee,
  Dumbbell,
  Film,
  Fuel,
  Gift,
  GraduationCap,
  HeartPulse,
  Music,
  PawPrint,
  Pill,
  Plane,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Tag,
  Utensils,
  Wrench,
  Zap,
} from "lucide-react";
import type { IconMap } from "@/components/icon-picker";

export const CATEGORY_ICONS: IconMap = {
  tag: Tag,
  "shopping-cart": ShoppingCart,
  "shopping-bag": ShoppingBag,
  utensils: Utensils,
  car: Car,
  zap: Zap,
  "heart-pulse": HeartPulse,
  plane: Plane,
  gift: Gift,
  "book-open": BookOpen,
  dumbbell: Dumbbell,
  coffee: Coffee,
  shirt: Shirt,
  smartphone: Smartphone,
  wrench: Wrench,
  baby: Baby,
  "paw-print": PawPrint,
  "graduation-cap": GraduationCap,
  banknote: Banknote,
  briefcase: Briefcase,
  music: Music,
  film: Film,
  fuel: Fuel,
  pill: Pill,
};

/** The order the picker shows the presets in. */
export const CATEGORY_ICON_NAMES = [
  "tag",
  "shopping-cart",
  "shopping-bag",
  "utensils",
  "car",
  "zap",
  "heart-pulse",
  "plane",
  "gift",
  "book-open",
  "dumbbell",
  "coffee",
  "shirt",
  "smartphone",
  "wrench",
  "baby",
  "paw-print",
  "graduation-cap",
  "banknote",
  "briefcase",
  "music",
  "film",
  "fuel",
  "pill",
];

export function CategoryIcon({
  icon,
  iconCustom,
  className,
}: {
  icon?: string | null;
  iconCustom?: string | null;
  className?: string;
}) {
  if (iconCustom) {
    return (
      // biome-ignore lint/performance/noImgElement: the owner's own SVG, sanitized on the server
      <img
        src={`data:image/svg+xml;utf8,${encodeURIComponent(iconCustom)}`}
        alt=""
        className={className}
      />
    );
  }
  const Icon = (icon ? CATEGORY_ICONS[icon] : undefined) ?? Tag;
  return <Icon className={className} />;
}

"use client";

/** Shared suite visual levels and activation scopes for modal and dropdown keyboard ownership. */
import { createContext, useContext, useMemo, useRef } from "react";

export const UI_LAYERS = { dialog: 70, palette: 80, confirm: 90, tooltip: 100 } as const;

export interface OverlayScope {
  level: number;
  order: number;
}
export const OverlayLayerContext = createContext<OverlayScope>({ level: 0, order: 0 });
let activationOrder = 0;

/** A container gets a new activation order only when it opens, never when its labels rerender. */
export function useOverlayLayer(open: boolean, baseLevel: number): OverlayScope {
  const parent = useContext(OverlayLayerContext);
  const activation = useRef({ open: false, order: 0 });
  if (open && !activation.current.open) activation.current.order = ++activationOrder;
  activation.current.open = open;
  const level = Math.max(baseLevel, parent.level + 1);
  const order = activation.current.order;
  return useMemo(() => ({ level, order }), [level, order]);
}

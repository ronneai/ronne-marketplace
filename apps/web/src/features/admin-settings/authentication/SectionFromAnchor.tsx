"use client";

import { useEffect } from "react";
import { anchorTarget } from "./sections";

/**
 * An address from before the sub-tabs (192) that points at a panel by its anchor
 * (`?tab=authentication#self-registration`) lands on Overview, as the anchor never reaches the
 * server: this moves it on to the sub-tab that holds the panel. Nothing without JavaScript, where
 * Overview's links still lead there.
 */
export const SectionFromAnchor = () => {
  useEffect(() => {
    const target = anchorTarget(window.location.hash);
    if (target) window.location.replace(target);
  }, []);
  return null;
};

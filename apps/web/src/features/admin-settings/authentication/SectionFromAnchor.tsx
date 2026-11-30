"use client";

import { useEffect } from "react";
import { authHref, sectionOfPanel } from "./sections";

/**
 * An address from before the sub-tabs (192) that points at a panel by its anchor
 * (`?tab=authentication#self-registration`) lands on Overview, as the anchor never reaches the
 * server: this moves it on to the sub-tab that holds the panel. Nothing without JavaScript, where
 * Overview's links still lead there.
 */
export const SectionFromAnchor = () => {
  useEffect(() => {
    const panel = window.location.hash.slice(1);
    const section = panel ? sectionOfPanel(panel) : null;
    if (section && section !== "overview") window.location.replace(authHref(section, panel));
  }, []);
  return null;
};

"use client";

import { useEffect } from "react";

/** Name-scoped branding only; never changes organisation membership or records. */
export function organisationTheme(groupName: string): "dive-bars" | "amber" {
  const name = groupName.trim().toLowerCase();
  return ["world famous dive bars", "world famous dive bars pubs"].includes(name) ? "dive-bars" : "amber";
}

export default function OrganisationTheme({ groupName, children }: { groupName: string; children: React.ReactNode }) {
  const theme = organisationTheme(groupName);
  useEffect(() => {
    // Dialogs, menus and mobile sheets portal to body, outside the workspace.
    const previous = document.body.getAttribute("data-cellar-theme");
    document.body.setAttribute("data-cellar-theme", theme);
    return () => {
      if (previous === null) document.body.removeAttribute("data-cellar-theme");
      else document.body.setAttribute("data-cellar-theme", previous);
    };
  }, [theme]);

  return <div data-cellar-theme={theme} className="min-h-dvh bg-background text-foreground">{children}</div>;
}

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({ path: "/", search: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => navigation.path,
  useSearchParams: () => new URLSearchParams(navigation.search),
}));
// The theme switch posts to a server action; the render only needs a reference to it.
vi.mock("@/features/theme/actions", () => ({ setThemeFromForm: vi.fn() }));
// The bell's panel marks notifications read through server actions (139).
vi.mock("@/features/notifications/actions", () => ({ markRead: vi.fn(), markAllRead: vi.fn() }));

const { AppShell } = await import("./AppShell");
const { inLocale } = await import("@/test/intl");
const { Sidebar } = await import("./Sidebar");
const { WorkspaceSwitcher } = await import("./WorkspaceSwitcher");
const { MobileMenu } = await import("./MobileMenu");

import en from "../../../messages/en/shell.json";
import {
  canPropose,
  canViewSystem,
  groupNav,
  isCurrent,
  NAV,
  type NavItem,
  navFor,
  type ShellUser,
} from "./nav";
import { parseFolded, sidebarCookie } from "./sidebar-cookie";

const GLOBAL = "00000000000000000000000000";

const ROOT: ShellUser = { name: "R", email: "r@example.com", role: "root" };
const member = (workspaces: Record<string, "admin" | "moderator" | "user">): ShellUser => ({
  name: "U",
  email: "u@example.com",
  role: "user",
  workspaces,
});
/** What the sidebar says for an item in English, from the message files (129). */
const nameOf = (item: NavItem) => en.nav[item.key];
const labels = (user: ShellUser | null, counts?: Record<string, number>) =>
  navFor(user, counts).map(nameOf);

describe("navFor", () => {
  it("gives a member Discover's links, Submissions and the Tools; nothing signed out", () => {
    expect(navFor(null)).toEqual([]);
    expect(labels(member({ [GLOBAL]: "user" }))).toEqual([
      "Home",
      "Catalogue",
      "Workspaces",
      "Submissions",
      "Documentation",
      "Send feedback",
    ]);
    // In no workspace at all (not reachable while everyone is in global): nothing to submit to.
    expect(labels({ name: "N", email: "n@example.com", role: "user" })).toEqual([
      "Home",
      "Catalogue",
      "Workspaces",
      "Documentation",
      "Send feedback",
    ]);
  });

  it("adds Reviews for a moderator anywhere, and no Admin pages for a workspace's admin (091, 115)", () => {
    const reviewer = [
      "Home",
      "Catalogue",
      "Workspaces",
      "Reviews",
      "Submissions",
      "Documentation",
      "Send feedback",
    ];
    expect(labels(member({ [GLOBAL]: "moderator" }))).toEqual(reviewer);
    expect(labels(member({ [GLOBAL]: "user", acme: "moderator" }))).toEqual(reviewer);
    expect(labels(member({ [GLOBAL]: "user", acme: "admin" }))).toEqual(reviewer);
  });

  it("gives root Admin's three pages instead of one Admin link (119)", () => {
    expect(labels(ROOT)).toEqual([
      "Home",
      "Catalogue",
      "Workspaces",
      "Reviews",
      "Submissions",
      "Documentation",
      "Send feedback",
      // In the Admin group, after Tools (166).
      "Users",
      "Audit log",
      "Settings",
      "Feedback",
      "System",
    ]);
    expect(navFor(ROOT).map((item) => item.href)).toEqual(
      expect.arrayContaining(["/admin/users", "/admin/audit", "/admin/settings", "/admin/system"]),
    );
  });

  it("puts nothing in it for owning a personal workspace (114)", () => {
    const owner = { ...member({ mine: "admin", g: "user" }), personal: "mine" };
    const counts = { "/reviews": 1, "/workspaces/requests": 1 };
    for (const label of ["Reviews", "Requests", "Users"])
      expect(labels(owner, counts)).not.toContain(label);
    expect(
      labels({ ...owner, workspaces: { ...owner.workspaces, team: "admin" } }, counts),
    ).toEqual(expect.arrayContaining(["Reviews", "Requests"]));
  });

  it("opens Documentation, the website (088), in a new tab", () => {
    const docs = NAV.find((item) => nameOf(item) === "Documentation");
    expect(docs?.href).toBe("https://www.ronne.ai/marketplace/docs");
    expect(docs?.external).toBe(true);
  });
});

describe("Requests in the nav (094)", () => {
  const moderator = member({ [GLOBAL]: "user", acme: "moderator" });

  it("shows Requests under Discover only while some wait for someone who can answer", () => {
    expect(labels(moderator)).not.toContain("Requests");
    expect(labels(moderator, { "/workspaces/requests": 0 })).not.toContain("Requests");
    expect(labels(moderator, { "/workspaces/requests": 2 }).slice(0, 4)).toEqual([
      "Home",
      "Catalogue",
      "Workspaces",
      "Requests",
    ]);
    expect(labels(ROOT, { "/workspaces/requests": 1 })).toContain("Requests");
  });

  it("never shows it to someone who answers nowhere, whatever the count", () => {
    expect(labels(member({ [GLOBAL]: "user" }), { "/workspaces/requests": 3 })).not.toContain(
      "Requests",
    );
  });
});

describe("Sources in the nav (201)", () => {
  it("is under Governance & reviews, after Submissions, only when the shell says imports allow it", () => {
    const governance = (user: ShellUser, shown?: { sources?: boolean }) =>
      groupNav(navFor(user, {}, shown))
        .find((group) => group.id === "governance")
        ?.items.map(nameOf);
    expect(governance(ROOT)).toEqual(["Reviews", "Submissions"]);
    expect(governance(ROOT, { sources: false })).toEqual(["Reviews", "Submissions"]);
    expect(governance(ROOT, { sources: true })).toEqual([
      "Reviews",
      "Submissions",
      "External sources",
    ]);
    expect(governance(member({ [GLOBAL]: "user" }), { sources: true })).toEqual([
      "Submissions",
      "External sources",
    ]);
    expect(navFor(null, {}, { sources: true })).toEqual([]);
    const sources = NAV.find((item) => item.href === "/sources");
    expect(sources && isCurrent(sources, "/sources/01ABC")).toBe(true);
  });
});

describe("groupNav", () => {
  it("keeps the groups in order and leaves out an empty one", () => {
    const grouped = (user: ShellUser) =>
      groupNav(navFor(user)).map((group) => [en.groups[group.id], group.items.map(nameOf)]);
    // Root's pages in a group of their own, after Tools (166).
    expect(grouped(ROOT)).toEqual([
      ["Discover", ["Home", "Catalogue", "Workspaces"]],
      ["Governance & reviews", ["Reviews", "Submissions"]],
      ["Tools", ["Documentation", "Send feedback"]],
      ["Admin", ["Users", "Audit log", "Settings", "Feedback", "System"]],
    ]);
    expect(grouped({ name: "N", email: "n@example.com", role: "user" })).toEqual([
      ["Discover", ["Home", "Catalogue", "Workspaces"]],
      ["Tools", ["Documentation", "Send feedback"]],
    ]);
    // A member and a moderator (of global, a shared workspace): no Admin group.
    expect(grouped(member({ [GLOBAL]: "user" }))).toEqual([
      ["Discover", ["Home", "Catalogue", "Workspaces"]],
      ["Governance & reviews", ["Submissions"]],
      ["Tools", ["Documentation", "Send feedback"]],
    ]);
    expect(grouped(member({ [GLOBAL]: "moderator" }))).toEqual([
      ["Discover", ["Home", "Catalogue", "Workspaces"]],
      ["Governance & reviews", ["Reviews", "Submissions"]],
      ["Tools", ["Documentation", "Send feedback"]],
    ]);
    // A moderator with requests waiting sees Requests, in Discover as before.
    expect(
      groupNav(navFor(member({ [GLOBAL]: "moderator" }), { "/workspaces/requests": 2 })).map(
        (group) => group.id,
      ),
    ).toEqual(["discover", "governance", "tools"]);
  });
});

describe("canPropose", () => {
  it("is for those who can submit", () => {
    expect(canPropose(null)).toBe(false);
    expect(canPropose({ name: "N", email: "n@example.com", role: "user" })).toBe(false);
    expect(canPropose(member({ [GLOBAL]: "user" }))).toBe(true);
    expect(canPropose(ROOT)).toBe(true);
  });
});

describe("the fold cookie", () => {
  it("is folded only when it says so, and is set for the whole site for a year", () => {
    expect(parseFolded("folded")).toBe(true);
    for (const value of [undefined, "open", "FOLDED", ""]) expect(parseFolded(value)).toBe(false);
    expect(sidebarCookie(true)).toBe(
      "ronne-sidebar=folded; path=/; max-age=31536000; samesite=lax",
    );
    expect(sidebarCookie(false)).toMatch(/^ronne-sidebar=open;/);
  });
});

describe("isCurrent", () => {
  const find = (name: string) => {
    const item = navFor(ROOT).find((i) => nameOf(i) === name);
    if (!item) throw new Error(name);
    return item;
  };

  it("marks Catalogue on the catalogue and on item pages, and Home only on the home page", () => {
    const catalogue = find("Catalogue");
    expect(isCurrent(catalogue, "/catalogue")).toBe(true);
    expect(isCurrent(catalogue, "/items/team/fmt/versions")).toBe(true);
    expect(isCurrent(catalogue, "/itemsx")).toBe(false);
    // A workspace's item pages are the catalogue's too; its join page isn't (118).
    expect(isCurrent(catalogue, "/workspaces/acme/items/team/fmt")).toBe(true);
    expect(isCurrent(catalogue, "/workspaces/acme/join")).toBe(false);
    expect(isCurrent(find("Home"), "/")).toBe(true);
    expect(isCurrent(find("Home"), "/catalogue")).toBe(false);
  });

  it("marks Workspaces on the list and a workspace's pages (115), not on Requests or its items", () => {
    const workspaces = find("Workspaces");
    for (const [path, current] of [
      ["/workspaces", true],
      ["/workspaces/acme", true],
      ["/workspaces/acme/join", true],
      ["/workspaces/requests", false],
      ["/workspaces/acme/items/team/fmt", false],
      ["/workspacesx", false],
    ] as const)
      expect(isCurrent(workspaces, path), path).toBe(current);
  });

  it("marks each Admin page on its own pages only", () => {
    expect(isCurrent(find("Users"), "/admin/users")).toBe(true);
    // One user's page (123) is under Users.
    expect(isCurrent(find("Users"), "/admin/users/01K6BZ3W1D8J9Q2R4T6V8X0Y2Z")).toBe(true);
    expect(isCurrent(find("Audit log"), "/admin/users/01K6BZ3W1D8J9Q2R4T6V8X0Y2Z")).toBe(false);
    expect(isCurrent(find("Users"), "/admin/audit")).toBe(false);
    expect(isCurrent(find("Audit log"), "/admin/audit")).toBe(true);
    expect(isCurrent(find("Settings"), "/admin/settings")).toBe(true);
    // Access tokens are a tab of Account (162): no link of their own to mark.
    expect(navFor(ROOT).some((item) => item.href === "/account/tokens")).toBe(false);
  });

  it("marks Requests on its page, and nothing else there", () => {
    const items = navFor(ROOT, { "/workspaces/requests": 1 });
    expect(items.filter((item) => isCurrent(item, "/workspaces/requests")).map(nameOf)).toEqual([
      "Requests",
    ]);
  });
});

describe("WorkspaceSwitcher", () => {
  const workspaces = [
    { name: "ana", role: "admin" as const, personal: true },
    { name: "global", role: "user" as const, personal: false },
    { name: "acme", role: "moderator" as const, personal: false },
  ];
  const render = (current: string | null, folded = false) =>
    renderToStaticMarkup(
      <WorkspaceSwitcher workspaces={workspaces} current={current} folded={folded} />,
    );
  const summary = (html: string) =>
    html.slice(html.indexOf("<summary"), html.indexOf("</summary>"));
  const hrefs = (html: string) =>
    [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((match) =>
      match[1]?.replaceAll("&amp;", "&"),
    );

  it("shows the current workspace, or All workspaces (120)", () => {
    expect(summary(render(null))).toContain(">All workspaces<");
    expect(summary(render("acme"))).toContain(">acme<");
    expect(summary(render("ana"))).toContain("Personal workspace");
    // A name it isn't offered (stale) shows as all.
    expect(summary(render("gone"))).toContain(">All workspaces<");
  });

  it("offers All workspaces, then each workspace as a choice and its page, then Manage workspaces", () => {
    navigation.path = "/catalogue";
    navigation.search = "q=lint&workspace=acme";
    const html = render("acme");
    navigation.path = "/";
    navigation.search = "";
    const here = encodeURIComponent("/catalogue?q=lint&workspace=acme");
    expect(hrefs(html)).toEqual([
      `/current-workspace?set=&next=${here}`,
      `/current-workspace?set=ana&next=${here}`,
      "/workspaces/ana",
      `/current-workspace?set=global&next=${here}`,
      "/workspaces/global",
      `/current-workspace?set=acme&next=${here}`,
      "/workspaces/acme",
      "/workspaces",
    ]);
    expect(html).toContain('aria-label="Open acme&#x27;s page"');
    expect(html).toContain(">Manage workspaces");
    expect(html).toMatch(/>acme<\/span><span[^>]*>moderator</);
    expect(html).toMatch(/>ana<\/span><span[^>]*>personal</);
  });

  it("marks the current choice, and only it", () => {
    const current = (html: string) =>
      [...html.matchAll(/<a [^>]*aria-current="true"[^>]*>[\s\S]*?<\/a>/g)].map((m) => m[0]);
    expect(current(render("acme"))).toHaveLength(1);
    expect(current(render("acme"))[0]).toContain("set=acme");
    expect(current(render(null))[0]).toContain("All workspaces");
  });

  it("is named by the current workspace when folded", () => {
    expect(render("ana", true)).toContain('aria-label="Workspace: ana (personal workspace)"');
    expect(render(null, true)).toContain('aria-label="Workspace: All workspaces"');
  });

  it("puts each full name in a title, since a long one is cut, and encodes names in links", () => {
    expect(render(null)).toContain('title="acme"');
    expect(render("ana")).toContain('title="ana (personal workspace)"');
    const html = renderToStaticMarkup(
      <WorkspaceSwitcher workspaces={[{ name: "a b", role: "user", personal: false }]} />,
    );
    expect(html).toContain('href="/workspaces/a%20b"');
    expect(html).toContain("set=a+b");
  });
});

describe("Sidebar", () => {
  const sidebar = (props: Partial<Parameters<typeof Sidebar>[0]> = {}) =>
    renderToStaticMarkup(
      <Sidebar
        user={ROOT}
        items={navFor(ROOT, { "/reviews": 3 })}
        counts={{ "/reviews": 3 }}
        workspaces={[{ name: "r", role: "admin", personal: true }]}
        propose
        appearance={<span>THEME</span>}
        signOutAction={async () => {}}
        version="1.2.3"
        {...props}
      />,
    );

  it("opens every group at first, and closes the ones its cookie names (166)", () => {
    const groups = (html: string) =>
      [...html.matchAll(/<details([^>]*)>\s*<summary[^>]*>(?:<span[^>]*>)([^<]+)</g)].map((m) => [
        m[2],
        / open=""/.test(m[1] ?? ""),
      ]);
    expect(groups(sidebar())).toEqual([
      ["Discover", true],
      ["Governance &amp; reviews", true],
      ["Tools", true],
      ["Admin", true],
    ]);
    expect(groups(sidebar({ closedGroups: ["tools", "admin"] }))).toEqual([
      ["Discover", true],
      ["Governance &amp; reviews", true],
      ["Tools", false],
      ["Admin", false],
    ]);
    // A closed group's links are still in the page, inside it (the browser hides them).
    expect(sidebar({ closedGroups: ["admin"] })).toContain('href="/admin/audit"');
    // Folded, every group is open, whatever the cookie says.
    expect(
      groups(sidebar({ closedGroups: ["tools", "admin"], folded: true })).every(([, open]) => open),
    ).toBe(true);
  });

  it("puts a dot on a closed group's heading while a count waits in it, and says so (166)", () => {
    const closed = sidebar({ closedGroups: ["governance"] });
    expect(closed).toMatch(
      /<summary[^>]* aria-label="Governance &amp; reviews \(something waiting\)"[^>]*><span[^>]*>Governance &amp; reviews<\/span><span aria-hidden="true" class="size-2[^"]*bg-accent"/,
    );
    // Open, or with nothing waiting, or folded (where the link has its own dot): no group dot.
    const dots = (html: string) =>
      (
        html.match(/<summary[^>]*>(?:(?!<\/summary>).)*size-2 shrink-0 rounded-full bg-accent/g) ??
        []
      ).length;
    expect(dots(closed)).toBe(1);
    expect(dots(sidebar())).toBe(0);
    expect(dots(sidebar({ closedGroups: ["tools"] }))).toBe(0);
    expect(dots(sidebar({ closedGroups: ["governance"], folded: true }))).toBe(0);
    expect(sidebar()).not.toContain("(something waiting)");
  });

  it("shows the groups' headings, the links, Propose item and the count", () => {
    const html = sidebar();
    const at = (text: string) => html.indexOf(text);
    expect(at(">Discover<")).toBeLessThan(at(">Home<"));
    expect(at(">Home<")).toBeLessThan(at(">Governance &amp; reviews<"));
    expect(at(">Governance &amp; reviews<")).toBeLessThan(at(">Reviews<"));
    expect(at(">Reviews<")).toBeLessThan(at(">Tools<"));
    // Root's pages under Admin, after Tools (166).
    expect(at(">Tools<")).toBeLessThan(at(">Admin<"));
    expect(at(">Admin<")).toBeLessThan(at(">Users<"));
    expect(html).toMatch(/href="\/submissions\/new"[^>]*>.*Propose item<\/span><\/a>/);
    expect(html).toMatch(/Reviews<\/span><span[^>]*><span[^>]*>3<span class="sr-only"> waiting/);
    expect(html).toContain('<nav aria-label="Main"');
  });

  it("marks an available update beside the version, leading to Settings › Updates (140)", () => {
    const html = sidebar({ updateAvailable: "1.3.0" });
    expect(html).toMatch(/href="\/admin\/settings\?tab=updates"[^>]*>Update available<\/a>/);
    expect(html).toContain('title="Version 1.3.0 is out"');
    expect(html.indexOf("v1.2.3")).toBeLessThan(html.indexOf("Update available"));
  });

  it("shows no update mark without a newer version, or without a version", () => {
    expect(sidebar()).not.toContain("Update available");
    expect(sidebar({ updateAvailable: null })).not.toContain("Update available");
    expect(sidebar({ updateAvailable: "1.3.0", version: undefined })).not.toContain(
      "Update available",
    );
  });

  it("hides the update mark from view and from screen readers when folded", () => {
    const html = sidebar({ updateAvailable: "1.3.0", folded: true });
    expect(html).toMatch(/<a[^>]*tabindex="-1"[^>]*aria-hidden="true"[^>]*>Update available<\/a>/);
  });

  it("leaves out Propose item for those who can't submit", () => {
    expect(sidebar({ propose: false })).not.toContain("Propose item");
  });

  it("marks the current link from the live path", () => {
    navigation.path = "/admin/audit";
    const html = sidebar();
    navigation.path = "/";
    expect(html).toMatch(/aria-current="page"[^>]*>.*?Audit log</);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });

  it("opens Documentation in a new tab", () => {
    const docs = /<a [^>]*href="https:\/\/www\.ronne\.ai[^"]*"[^>]*>[\s\S]*?<\/a>/.exec(sidebar());
    expect(docs?.[0]).toContain('target="_blank" rel="noopener noreferrer"');
    expect(docs?.[0]).toContain("(opens in a new tab)");
    expect(docs?.[0]).not.toContain("aria-current");
  });

  it("puts the person, their menu, the appearance switch and the version at the foot", () => {
    const html = sidebar();
    const summary = html.slice(html.lastIndexOf("<summary"), html.lastIndexOf("</summary>"));
    expect(summary).toContain(">R<");
    expect(summary).not.toContain("r@example.com");
    expect(html).toMatch(/<summary [^>]*title="R"/);
    expect(summary).toMatch(/rounded-full[^>]*>root</);
    const menu = html.slice(html.lastIndexOf("</summary>"));
    expect(menu).toContain("r@example.com");
    expect(menu).toContain('href="/account/password"');
    expect(menu).toContain(">Sign out</button>");
    expect(menu).toContain("THEME");
    expect(menu).toContain("ronne marketplace v1.2.3");
  });

  it("gives plain users no role badge", () => {
    const user = member({ [GLOBAL]: "user" });
    expect(sidebar({ user, items: navFor(user) })).not.toMatch(/>user</);
  });

  it("has a round chevron button on the sidebar's edge, half over the page, at the logo's height", () => {
    const button = (html: string) =>
      html.match(/<button[^>]*aria-controls="sidebar"[^>]*>.*?<\/button>/)?.[0] ?? "";
    const open = button(sidebar());
    // A circle on the right edge (the row of the logo is its box), half out: not flat in the row.
    for (const cls of [
      "rounded-full",
      "absolute",
      "-right-3",
      "translate-x-1/2",
      "top-1/2",
      "-translate-y-1/2",
      "z-40",
      "touch-hit",
    ])
      expect(open, cls).toContain(cls);
    // Fold points left, unfold points right; no panel icon.
    expect(open).toContain("lucide-chevron-left");
    expect(open).not.toContain("lucide-panel-left");
    const folded = button(sidebar({ folded: true }));
    expect(folded).toContain("lucide-chevron-right");
    expect(folded).toContain('aria-label="Unfold the sidebar"');
    // Flat, in the design's tokens: a hairline border on the surface, never a shadow.
    expect(open).toMatch(/border-hairline/);
    expect(open).toMatch(/bg-surface/);
    expect(open).not.toMatch(/shadow/);
    // The logo and the button share one row, so the button follows the logo or the monogram.
    const row = sidebar().match(/<div class="relative flex h-\[30px\] items-center[^"]*">/)?.[0];
    expect(row).toBeTruthy();
  });

  it("animates its width, and not for people who ask for less motion", () => {
    const aside = (html: string) => html.match(/<aside[^>]*>/)?.[0] ?? "";
    for (const html of [sidebar(), sidebar({ folded: true })]) {
      expect(aside(html)).toContain("transition-[width]");
      expect(aside(html)).toContain("duration-200");
      expect(aside(html)).toContain("ease-out");
      expect(aside(html)).toContain("motion-reduce:transition-none");
    }
    // The width is where it is going; both states render the same wide or narrow box.
    expect(aside(sidebar())).toContain("w-64");
    expect(aside(sidebar({ folded: true }))).toContain("w-16");
  });

  it("keeps the count readable when open and hides it only when folded", () => {
    const open = sidebar();
    // Open: Reviews' count is part of its name, "Reviews 3 waiting".
    const reviews = /<a [^>]*href="\/reviews"[\s\S]*?<\/a>/.exec(open)?.[0] ?? "";
    expect(reviews).toContain('sr-only"> waiting');
    expect(reviews).not.toMatch(/<span aria-hidden="true" class="shrink-0[^"]*">\s*<span[^>]*>3/);
    // Folded: the count's badge is hidden, and the link's own name says it.
    const folded =
      /<a [^>]*href="\/reviews"[\s\S]*?<\/a>/.exec(sidebar({ folded: true }))?.[0] ?? "";
    expect(folded).toContain('aria-label="Reviews (3 waiting)"');
    expect(folded).toMatch(/<span aria-hidden="true" class="shrink-0[^"]*max-w-0 opacity-0[^"]*">/);
  });

  it("unfolded, offers to fold; folded, names every icon and puts a dot where a count waits", () => {
    expect(sidebar()).toContain('aria-label="Fold the sidebar"');
    expect(sidebar()).toMatch(/aria-expanded="true" aria-controls="sidebar"/);
    const html = sidebar({ folded: true });
    expect(html).toContain('aria-label="Unfold the sidebar"');
    expect(html).toContain("w-16");
    // Folding is a morph, not a swap: the group headings, labels and counts are still there, faded
    // out and hidden from screen readers, and the names are on the links.
    // The heading is the group's `<summary>` (166): faded out, out of the tab order, and the group
    // open whatever its cookie says, so every link shows.
    expect(html).toMatch(
      /<summary aria-hidden="true" tabindex="-1"[^>]*max-h-0[^>]*opacity-0[^>]*><span[^>]*>Discover<\/span>/,
    );
    expect(html).toMatch(
      /<span aria-hidden="true" class="min-w-0 flex-1 truncate[^"]*opacity-0[^"]*">Catalogue<\/span>/,
    );
    expect(sidebar()).not.toMatch(/<summary aria-hidden="true"[^>]*><span[^>]*>Discover</);
    for (const name of [
      "Home",
      "Catalogue",
      "Reviews (3 waiting)",
      "Users",
      "Documentation (opens in a new tab)",
      "Propose item",
      "R, your account",
    ])
      expect(html, name).toContain(`aria-label="${name}"`);
    // The logo stays and its wordmark is wiped away (clipped), not swapped for the monogram.
    expect(html).toContain('aria-label="Ronne AI"');
    expect(html).not.toContain('aria-label="Ronne"');
    expect(html).toMatch(/clip-path:inset\(0 [\d.]+px 0 0\)/);
    expect(sidebar()).toMatch(/clip-path:inset\(0 0px 0 0\)/);
    // The version collapses away rather than leaving: hidden from screen readers and from view.
    expect(html).toMatch(
      /<p aria-hidden="true"[^>]*max-h-0[^>]*opacity-0[^>]*>ronne marketplace v1\.2\.3/,
    );
    expect(sidebar()).not.toMatch(/<p aria-hidden="true"[^>]*>ronne marketplace v1/);
    // The workspace switcher keeps its text, faded and hidden, and grows its icon in.
    expect(html).toMatch(
      /<span aria-hidden="true" class="grid min-w-0 flex-1[^"]*max-w-0 opacity-0/,
    );
    // The dot: on Reviews, which has a count, and on no other link.
    const dot = /<span aria-hidden="true" class="[^"]*\brounded-full bg-accent\b/g;
    const reviews = /<a [^>]*aria-label="Reviews \(3 waiting\)"[\s\S]*?<\/a>/.exec(html)?.[0] ?? "";
    expect(reviews).toMatch(dot);
    expect(html.match(dot)).toHaveLength(1);
  });
});

describe("AppShell", () => {
  const render = (user: ShellUser | null, props: Partial<Parameters<typeof AppShell>[0]> = {}) =>
    renderToStaticMarkup(
      <AppShell user={user} signOutAction={async () => {}} {...props}>
        <p>content</p>
      </AppShell>,
    );

  it("gives the System link (202) to root alone, whatever a person's workspace roles", () => {
    expect(canViewSystem(ROOT)).toBe(true);
    for (const role of ["user", "moderator", "admin"] as const)
      expect(canViewSystem(member({ [GLOBAL]: role }))).toBe(false);
    expect(canViewSystem({ ...member({ mine: "admin" }), personal: "mine" })).toBe(false);
    expect(canViewSystem(null)).toBe(false);
  });

  it("puts the System link (202) in the top bar, beside the bell, only when it's asked for", () => {
    const withLink = render(ROOT, { systemLink: true });
    const link = /<a [^>]*aria-label="System status"[^>]*>/;
    expect(link.exec(withLink)?.[0]).toContain('href="/admin/system"');
    // Before the bell, in the header, not only in the sidebar's Admin group.
    const header = /<header[\s\S]*<\/header>/.exec(withLink)?.[0] ?? "";
    expect(header.indexOf('aria-label="System status"')).toBeGreaterThan(-1);
    expect(header.indexOf('aria-label="System status"')).toBeLessThan(
      header.indexOf("Notifications"),
    );
    // Not for anyone it isn't passed for: no sign that the page exists.
    expect(render(member({ [GLOBAL]: "user" }))).not.toContain('aria-label="System status"');
    expect(render(ROOT)).not.toContain('aria-label="System status"');
    expect(render(null, { systemLink: true })).not.toContain('aria-label="System status"');
  });

  it("keeps the header, content and footer clear of a phone's notch and home indicator (065)", () => {
    const html = render(null);
    expect(html).toMatch(/<header class="[^"]*\bpt-safe px-safe\b/);
    expect(html).toMatch(/<div class="flex flex-1 flex-col px-safe"><main /);
    expect(html).toMatch(/<footer class="[^"]*\bpb-safe px-safe\b/);
    expect(html).toContain("min-h-dvh");
  });

  it("signed out: the brand, the appearance switch, the content and the footer, and no sidebar", () => {
    const html = render(null);
    expect(html).toContain('aria-label="Ronne AI"');
    expect(html).toContain("<p>content</p>");
    expect(html).toContain("open source (MIT)");
    expect(html).toContain('name="theme"');
    expect(html).not.toContain("<aside");
    expect(html).not.toContain("<details");
    expect(html).not.toContain("<dialog");
    // The header stays from lg: there's no sidebar to take its place.
    expect(html).toMatch(/<header class="[^"]*"/);
    expect(/<header class="([^"]*)"/.exec(html)?.[1]).not.toContain("lg:hidden");
  });

  it("signed in: the sidebar from lg, the slim header below it, and content that fills the rest", () => {
    const html = render(ROOT, { theme: "dark", version: "1.2.3", folded: true });
    expect(html).toMatch(
      /<aside id="sidebar" aria-label="Sidebar" class="[^"]*\bhidden\b[^"]*\blg:flex\b/,
    );
    // The header stays from lg as the top bar over the content (139): the logo and the Menu go,
    // the bell stays. It comes after the sidebar, so it never covers it.
    expect(html).toMatch(/<header class="[^"]*\bsticky\b[^"]*\btop-0\b/);
    // The fold button sits half over the page, on the sidebar's edge: the sidebar must be above the
    // top bar (z-40 over z-30), or the bar hides it (owner, 2026-10-31).
    const zOf = (tag: string) =>
      Number(new RegExp(`<${tag}[^>]*class="[^"]*\\bz-(\\d+)\\b`).exec(html)?.[1]);
    expect(zOf("aside")).toBeGreaterThan(zOf("header"));
    const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
    expect(html.indexOf("<header")).toBeGreaterThan(html.indexOf("</aside>"));
    expect(header).toContain("Notifications, none unread");
    expect(header).toMatch(/<a class="[^"]*\blg:hidden\b[^"]*" href="\/">/);
    // The Menu is in a wrapper that hides it from lg; the bell is outside it.
    expect(header).toMatch(/<div class="lg:hidden"><a [^>]*href="\/menu"/);
    expect(header.indexOf("Notifications, none unread")).toBeLessThan(
      header.indexOf('<div class="lg:hidden">'),
    );
    expect(html).toMatch(/<main class="w-full flex-1 [^"]*\bsm:px-6\b/);
    expect(/<main class="([^"]*)"/.exec(html)?.[1]).not.toMatch(/max-w|mx-auto/);
    const aside = html.slice(html.indexOf("<aside"), html.indexOf("</aside>"));
    expect(aside).toContain("Switch to the light theme");
    expect(aside).toContain('aria-label="Unfold the sidebar"');
  });

  it("gives the switcher the current workspace in the sidebar, the folded rail and the Menu (120)", () => {
    const workspaces = [{ name: "ada", role: "admin" as const, personal: true }];
    const summaries = (html: string) =>
      [...html.matchAll(/<summary [^>]*>[\s\S]*?<\/summary>/g)].map((m) => m[0]);
    const open = render(ROOT, { workspaces, current: "ada" });
    const aside = open.slice(open.indexOf("<aside"), open.indexOf("</aside>"));
    expect(summaries(aside)[0]).toContain(">ada<");
    const sheet = open.slice(open.indexOf("<dialog"), open.indexOf("</dialog>"));
    expect(summaries(sheet)[0]).toContain(">ada<");
    expect(sheet).toMatch(/aria-current="true"[^>]*>[\s\S]*?>ada</);
    const folded = render(ROOT, { workspaces, current: "ada", folded: true });
    expect(folded).toContain('aria-label="Workspace: ada (personal workspace)"');
    expect(render(ROOT, { workspaces })).toContain(">All workspaces<");
  });

  describe("below lg, the Menu (066)", () => {
    const sheet = (html: string) => html.slice(html.indexOf("<dialog"), html.indexOf("</dialog>"));
    // Each link's text, its icons and spans flattened; icon-only links (Open … page) are skipped.
    const links = (html: string) =>
      [...sheet(html).matchAll(/<a [^>]*>([\s\S]*?)<\/a>/g)]
        .map((match) =>
          (match[1] ?? "")
            .replace(/<span class="sr-only">[^<]*<\/span>/g, "")
            .replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " ")
            .replace("&amp;", "&")
            .trim(),
        )
        .filter(Boolean);
    const shell = (role: "user" | "moderator" | "root", counts?: Record<string, number>) =>
      render(
        {
          name: "Ada",
          email: "ada@example.com",
          role: role === "root" ? "root" : "user",
          workspaces: { [GLOBAL]: role === "moderator" ? "moderator" : "user" },
        },
        {
          navCounts: counts,
          workspaces: [{ name: "ada", role: "admin", personal: true }],
        },
      );

    it("links Menu to /menu until the script runs", () => {
      expect(shell("user")).toMatch(/<\/svg><span class="max-\[359px\]:sr-only">Menu<\/span><\/a>/);
      expect(shell("user")).toContain('href="/menu"');
    });

    it("lists the switcher, Propose item, the groups, then the account, the appearance switch and Sign out", () => {
      const html = shell("user");
      expect(sheet(html)).toContain('href="/workspaces/ada"');
      expect(sheet(html)).toContain("set=ada");
      expect(links(html)).toEqual([
        "All workspaces",
        "ada personal",
        "Manage workspaces",
        "Propose item",
        "Home",
        "Catalogue",
        "Workspaces",
        "Submissions",
        "Documentation",
        "Send feedback",
        "Account",
      ]);
      expect(sheet(html)).toContain(">Discover<");
      expect(sheet(html)).toContain("ada@example.com");
      expect(sheet(html)).toContain("Appearance");
      expect(sheet(html)).toContain('name="theme"');
      expect(sheet(html)).toContain(">Sign out</button>");
      expect(sheet(html)).not.toMatch(/>user</);
    });

    it("gives a moderator Reviews with its count, on the Menu button too; the badge is root's only (091)", () => {
      const html = shell("moderator", { "/reviews": 3 });
      expect(links(html)).toContain("Reviews 3");
      expect(sheet(html)).toMatch(/>Reviews<span[^>]*>3<span class="sr-only"> waiting/);
      expect(html).toMatch(
        /Menu<\/span><span[^>]*>3<span class="sr-only"> waiting<\/span><\/span><\/a>/,
      );
      expect(sheet(html)).not.toMatch(/>moderator</);
    });

    it("gives root Admin's pages, and marks the current page", () => {
      navigation.path = "/admin/audit";
      const html = shell("root");
      navigation.path = "/";
      // The Menu has the sidebar's groups (166): root's pages under Admin, after Tools.
      const at = (text: string) => sheet(html).indexOf(text);
      expect(at(">Tools<")).toBeGreaterThan(-1);
      expect(at(">Tools<")).toBeLessThan(at(">Admin<"));
      expect(at(">Admin<")).toBeLessThan(at("Users<"));
      expect(at("Users<")).toBeLessThan(at("Feedback<"));
      expect(sheet(shell("moderator"))).not.toContain(">Admin<");
      expect(sheet(shell("user"))).not.toContain(">Admin<");
      expect(links(html)).toEqual(expect.arrayContaining(["Users", "Audit log", "Settings"]));
      expect(sheet(html)).toMatch(/aria-current="page"[^>]*>(?:<svg[\s\S]*?<\/svg>)?Audit log</);
    });

    it("says '/ marketplace' beside the logo, in mono and muted grey (158)", () => {
      const open = shell("user");
      expect(open).toMatch(/text-muted\/70[^>]*ml-1\.5 max-w-28[^>]*>\/ marketplace</);
      expect(open).toContain("font-mono");
    });

    it("shows 99 as it is and anything above as 99+ (158)", () => {
      expect(shell("moderator", { "/reviews": 99 })).toMatch(/>99<span class="sr-only"> waiting/);
      expect(shell("moderator", { "/reviews": 100 })).toMatch(
        />99\+<span class="sr-only"> waiting/,
      );
      expect(shell("moderator", { "/reviews": 100 })).not.toContain(">100<");
    });

    it("shows no count on the Menu button when nothing waits", () => {
      expect(shell("moderator", { "/reviews": 0 })).not.toContain("waiting");
    });
  });
});

describe("the shell in three languages (129)", () => {
  type L = "en" | "pt" | "fr";
  const view = (locale: L, node: React.ReactElement) =>
    inLocale(locale, () => renderToStaticMarkup(node));
  const expectAll = (cases: Record<L, string[]>, render: (locale: L) => string) => {
    for (const [locale, expected] of Object.entries(cases) as [L, string[]][]) {
      const html = render(locale);
      for (const text of expected) expect(html, `${locale}: ${text}`).toContain(text);
    }
  };
  const sidebar = (locale: L, folded = false) =>
    view(
      locale,
      <Sidebar
        user={ROOT}
        items={navFor(ROOT, { "/reviews": 3 })}
        counts={{ "/reviews": 3 }}
        workspaces={[{ name: "r", role: "admin", personal: true }]}
        propose
        appearance={<span>THEME</span>}
        signOutAction={async () => {}}
        version="1.2.3"
        folded={folded}
      />,
    );

  it("root's Admin links read in each language (132)", () => {
    expectAll(
      {
        en: ["Users", "Audit log", "Settings"],
        pt: ["Usuários", "Registro de auditoria", "Configurações"],
        fr: ["Utilisateurs", "Journal d’audit", "Réglages"],
      },
      (locale) => sidebar(locale),
    );
  });

  it("the desktop sidebar: landmarks, groups, links, account menu and version", () => {
    expectAll(
      {
        en: [
          "Sidebar",
          "Discover",
          "Governance &amp; reviews",
          "Catalogue",
          "Propose item",
          "Sign out",
        ],
        pt: [
          'aria-label="Barra lateral"',
          'aria-label="Principal"',
          "Descobrir",
          "Governança e revisões",
          "Ferramentas",
          "Catálogo",
          "Espaços de trabalho",
          "Revisões",
          "Registro de auditoria",
          "Configurações",
          "Documentação",
          "Propor item",
          "Recolher a barra lateral",
          "Conta",
          "Sair",
          "ronne marketplace v1.2.3",
        ],
        fr: [
          'aria-label="Barre latérale"',
          'aria-label="Principal"',
          "Explorer",
          "Gouvernance et révisions",
          "Outils",
          "Catalogue",
          "Espaces de travail",
          "Révisions",
          "Journal d’audit",
          "Réglages",
          "Proposer un élément",
          "Réduire la barre latérale",
          "Compte",
          "Se déconnecter",
        ],
      },
      (l) => sidebar(l),
    );
  });

  it("the Documentation link opens the website in the language", () => {
    for (const locale of ["en", "pt", "fr"] as const)
      expect(sidebar(locale)).toContain(`href="https://www.ronne.ai/${locale}/marketplace/docs"`);
  });

  it("the folded rail names each link, with how many are waiting", () => {
    expectAll(
      {
        en: ['aria-label="Reviews (3 waiting)"', 'aria-label="Unfold the sidebar"'],
        pt: ['aria-label="Revisões (3 aguardando)"', 'aria-label="Expandir a barra lateral"'],
        fr: ['aria-label="Révisions (3 en attente)"', 'aria-label="Développer la barre latérale"'],
      },
      (l) => sidebar(l, true),
    );
    expectAll(
      {
        en: ['aria-label="Documentation (opens in a new tab)"'],
        pt: ['aria-label="Documentação (abre em uma nova aba)"'],
        fr: ['aria-label="Documentation (s’ouvre dans un nouvel onglet)"'],
      },
      (l) => sidebar(l, true),
    );
  });

  it("the phone's Menu: the button, and the sheet's account part", () => {
    const menu = (l: L) =>
      view(
        l,
        <MobileMenu
          user={ROOT}
          items={navFor(ROOT, { "/reviews": 3 })}
          counts={{ "/reviews": 3 }}
          propose
          appearance={<span>THEME</span>}
          signOutAction={async () => {}}
        />,
      );
    expectAll(
      {
        en: ["Menu", "Appearance", "Sign out", "Propose item", "waiting"],
        pt: ["Menu", "Aparência", "Sair", "Propor item", "aguardando", "Revisões"],
        fr: [
          "Menu",
          "Apparence",
          "Se déconnecter",
          "Proposer un élément",
          "en attente",
          "Révisions",
        ],
      },
      menu,
    );
  });

  it("the role badge and the workspace switcher", () => {
    expect(sidebar("pt")).toContain(">root<");
    const switcher = (l: L, current: string | null, folded = false) =>
      view(
        l,
        <WorkspaceSwitcher
          workspaces={[
            { name: "ana", role: "admin", personal: true },
            { name: "acme", role: "moderator", personal: false },
          ]}
          current={current}
          folded={folded}
        />,
      );
    expectAll(
      {
        en: [
          "All workspaces",
          ">Show<",
          "Open acme&#x27;s page",
          "Manage workspaces",
          ">moderator<",
        ],
        pt: [
          "Todos os espaços de trabalho",
          ">Mostrar<",
          "Abrir a página de acme",
          "Gerenciar espaços de trabalho",
          ">moderador<",
          ">pessoal<",
          "Todos os espaços",
        ],
        fr: [
          "Tous les espaces de travail",
          ">Afficher<",
          "Ouvrir la page de acme",
          "Gérer les espaces de travail",
          ">modérateur<",
          ">personnel<",
        ],
      },
      (l) => switcher(l, null),
    );
    expectAll(
      {
        en: ['aria-label="Workspace: ana (personal workspace)"'],
        pt: ['aria-label="Espaço de trabalho: ana (espaço de trabalho pessoal)"'],
        fr: ['aria-label="Espace de travail : ana (espace de travail personnel)"'],
      },
      (l) => switcher(l, "ana", true),
    );
  });

  it("the footer", () => {
    const shell = (l: L) => view(l, <AppShell user={null}>x</AppShell>);
    expectAll(
      {
        en: ["open source (MIT)"],
        pt: ["código aberto (MIT)"],
        fr: ["code source ouvert (MIT)"],
      },
      shell,
    );
  });
});

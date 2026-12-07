import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseListQuery } from "@/components/ui/data-table/list-query";
import type { UserSummary } from "@/server/domains/identity/models/user";
import { checkedUsersState, USERS_LIST, usersQueryOf } from "./list";

const session = vi.hoisted(() => ({ getCurrentUser: vi.fn(), PATH_HEADER: "x-ronne-path" }));
const admin = vi.hoisted(() => ({
  adminListUsers: vi.fn(),
  blockedDomainsForCreate: vi.fn(async () => []),
}));
vi.mock("@/server/domains/identity/actions/session", () => session);
vi.mock("@/server/domains/identity/actions/user-admin", () => admin);
// The page lists every workspace for the Workspaces dialog (092).
vi.mock("@/server/domains/workspaces/actions/workspaces", () => ({
  listWorkspaces: vi.fn(async () => []),
}));
vi.mock("@/server/http/request-headers", () => ({
  requestHeaders: async () => new Headers({ "x-ronne-path": "/admin/users?q=x" }),
}));
const navigation = vi.hoisted(() => ({ path: "/admin/users" }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  usePathname: () => navigation.path,
  useRouter: () => ({ refresh: () => {} }),
}));

const { UsersPage } = await import("./UsersPage");
const { default: UsersRoute } = await import("@/app/(app)/admin/users/page");
const { default: AdminLayout } = await import("@/app/(app)/admin/layout");

const ULID = "01K6BZ3W1D8J9Q2R4T6V8X0Y2Z";
const user = (overrides: Partial<UserSummary> = {}): UserSummary => ({
  id: ULID,
  email: "alex@example.com",
  name: "Alex",
  role: "user",
  disabledAt: null,
  erasedAt: null,
  createdAt: new Date("2026-09-20T10:00:00Z"),
  ...overrides,
});
const _noFilters = { q: "", role: "", status: "" };

const state = (params: Record<string, string> = {}) =>
  checkedUsersState(parseListQuery(USERS_LIST, params));

describe("the users list's URL (061)", () => {
  it("turns a view into the server query", () => {
    expect(
      usersQueryOf(state({ q: "Alex", role: "user", status: "disabled", sort: "email" })),
    ).toEqual({
      sort: "email",
      dir: "asc",
      size: 50,
      cursor: undefined,
      search: "Alex",
      role: "user",
      status: "disabled",
    });
  });

  it("keeps the Awaiting approval status (190)", () => {
    expect(usersQueryOf(state({ status: "awaiting" }))).toMatchObject({ status: "awaiting" });
  });

  it("drops a role or status it doesn't know", () => {
    expect(state({ role: "admin", status: "gone" }).filters).toEqual({
      q: "",
      role: "",
      status: "",
    });
  });
});

const page = (props: Partial<Parameters<typeof UsersPage>[0]> = {}) =>
  renderToStaticMarkup(
    <UsersPage
      state={state()}
      users={[
        user(),
        user({
          id: "01K6BZ3W1D8J9Q2R4T6V8X0Y30",
          email: "old@example.com",
          role: "user",
          disabledAt: new Date(),
        }),
        user({ id: "01K6BZ3W1D8J9Q2R4T6V8X0Y31", email: "root@example.com", role: "root" }),
      ]}
      page={{ next: "c2", previous: null }}
      total={{ count: 3, capped: false }}
      {...props}
    />,
  );

describe("UsersPage (061)", () => {
  it("offers the Awaiting approval status, and says it of an account that waits (190)", () => {
    const html = page({
      users: [
        {
          id: "01WAIT",
          email: "ana@acme.com",
          name: "Ana",
          role: "user",
          disabledAt: null,
          erasedAt: null,
          createdAt: new Date("2026-11-20T10:00:00Z"),
          approvalPendingAt: new Date("2026-11-20T10:00:00Z"),
          workspaces: [],
          lastSignInAt: null,
        },
      ],
    });
    expect(html).toContain('<option value="awaiting">awaiting approval</option>');
    expect(html).toContain(">awaiting approval</span>");
  });

  it("shows root, or a badge per workspace role with how many workspaces (091, 092)", () => {
    const html = page({
      users: [
        user({ id: "01K6BZ3W1D8J9Q2R4T6V8X0Y21", email: "r@example.com", role: "root" }),
        user({
          id: "01K6BZ3W1D8J9Q2R4T6V8X0Y22",
          email: "m@example.com",
          workspaces: [
            // A lower role first, so taking the first workspace's role would fail.
            { name: "global", role: "user" },
            { name: "acme", role: "moderator" },
            { name: "ops", role: "admin" },
            { name: "beta", role: "moderator" },
          ],
        }),
        user({
          id: "01K6BZ3W1D8J9Q2R4T6V8X0Y23",
          email: "p@example.com",
          workspaces: [{ name: "global", role: "user" }],
        }),
      ],
    });
    expect(html).toContain(">root<");
    expect(html).not.toContain("All workspaces");
    // A badge per role, highest first, each with its count; names only on hover (092).
    expect(html).toMatch(
      /gap-1\.5"><span>admin<\/span><span class="tabular-nums font-normal">1<\/span>.*<span>moderator<\/span><span[^>]*>2<.*<span>user<\/span><span[^>]*>1</,
    );
    expect(html).toContain('title="global: user, acme: moderator, ops: admin, beta: moderator"');
    // Three badges are wider than the Role column: they wrap rather than run into Status.
    const badges = html.slice(html.lastIndexOf("<span", html.indexOf('title="global: user')));
    expect(badges).toMatch(/^<span class="[^"]*\bflex-wrap\b/);
    // In no workspace (not reachable while everyone is in global): "none".
    expect(page({ users: [user({ workspaces: [] })] })).toContain(">none<");
  });

  it("lists users with their role, status, last sign-in and a way in, sortable by email, name and created", () => {
    const html = page();
    for (const text of [
      "Users",
      "alex@example.com",
      ">user<",
      ">disabled<",
      ">active<",
      "2026-09-20",
      "Last sign-in",
      "3 users",
      'href="/admin/users?cursor=c2"',
      'href="/admin/users?sort=email"',
      'href="/admin/users?sort=name"',
      'href="/admin/users?dir=asc"',
      'aria-sort="descending"',
    ]) {
      expect(html, text).toContain(text);
    }
    // No action buttons on a row: they are on the user's page (123).
    for (const label of [
      "Change role",
      "Reset password",
      "Disable",
      "Erase",
      "Download their data",
    ])
      expect(html, label).not.toContain(label);
  });

  it("lists the name first, then the email, and opens the user's page from each way in (123)", () => {
    const html = page();
    const headers = [...html.matchAll(/<th\s[^>]*>(?:<a[^>]*>)?([^<]*)/g)].map((m) => m[1]?.trim());
    expect(headers.slice(0, 7)).toEqual([
      "Name",
      "Email",
      "Role",
      "Status",
      "Last sign-in",
      "Created",
      "",
    ]);
    const href = "/admin/users/01K6BZ3W1D8J9Q2R4T6V8X0Y2Z";
    // From `sm` up the name is the link, and Open is at the end of the row.
    expect(html).toMatch(new RegExp(`<a[^>]*href="${href}"[^>]*>Alex</a>`));
    // Open is an icon (123, decision 6): named for screen readers and as its tooltip, with no word.
    const open = html.match(/<a[^>]*aria-label="Open alex@example\.com"[^>]*>.*?<\/a>/)?.[0] ?? "";
    expect(open).toContain(`href="${href}"`);
    expect(open).toContain('title="Open alex@example.com"');
    expect(open).toContain("<svg");
    expect(open).toContain('aria-hidden="true"');
    expect(open.replace(/<svg.*<\/svg>/, "")).not.toMatch(/>Open</);
    // On a phone the name is hidden: the email is the link, covering the row (which is `relative`).
    expect(html).toMatch(
      new RegExp(
        `<a[^>]*class="[^"]*after:absolute after:inset-0 sm:hidden[^"]*"[^>]*href="${href}"[^>]*>alex@example\\.com</a>`,
      ),
    );
    expect(html).toMatch(
      /<span[^>]*class="hidden min-w-0 truncate sm:inline"[^>]*>alex@example\.com<\/span>/,
    );
  });

  it("puts an icon-only copy button beside each email (123)", () => {
    const html = page();
    const button =
      html.match(/<button[^>]*aria-label="Copy alex@example\.com"[^>]*>.*?<\/button>/)?.[0] ?? "";
    expect(button).toContain('title="Copy alex@example.com"');
    expect(button).toContain("<svg");
    expect(button).not.toMatch(/>\s*Copy\s*</);
    // Above the phone's row-wide link, which is the email's.
    expect(button).toContain("z-10");
    expect((html.match(/aria-label="Copy /g) ?? []).length).toBe(3);
  });

  it("keeps every cell on one line (123)", () => {
    const html = page();
    const body = html.slice(html.indexOf("<tbody"));
    const cells = body.match(/<td[^>]*>/g) ?? [];
    expect(cells.length).toBeGreaterThan(10);
    // Name and email are cut with an ellipsis; the rest don't wrap.
    for (const cell of cells) expect(cell, cell).toMatch(/\b(truncate|whitespace-nowrap)\b/);
  });

  it("shows the last web sign-in, Never when there is none, and a dash for an erased account (123)", () => {
    const html = page({
      users: [
        user({ id: "01K6BZ3W1D8J9Q2R4T6V8X0Y41", lastSignInAt: new Date("2026-10-19T14:30:00Z") }),
        user({ id: "01K6BZ3W1D8J9Q2R4T6V8X0Y42", email: "n@example.com", lastSignInAt: null }),
        user({
          id: "01K6BZ3W1D8J9Q2R4T6V8X0Y43",
          email: "deleted-user-x@ronne.invalid",
          erasedAt: new Date("2026-10-10T10:00:00Z"),
          lastSignInAt: null,
        }),
      ],
    });
    expect(html).toContain("2026-10-19 14:30 UTC");
    expect(html).toMatch(/<span class="text-muted">Never<\/span>/);
    expect(html).toMatch(/<span class="text-muted">–<\/span>/);
    // Hidden on a phone with Status and Created, and not a sortable column.
    const header = html.slice(html.indexOf("Last sign-in") - 300, html.indexOf("Last sign-in"));
    expect(header).toContain("hidden sm:table-cell");
    expect(html).not.toContain('href="/admin/users?sort=lastSignIn"');
  });

  it("keeps the role badges at their own width, root's too, above any SCIM badge", () => {
    // The Role cell is a grid (role, then SCIM badges): its items must not stretch to the column.
    const html = page({ users: [user({ role: "root" })] });
    const at = html.indexOf(">root</span>");
    const cell = html.slice(html.lastIndexOf("<td", at), at);
    expect(cell).toContain("justify-items-start");
  });

  it("shows an account's SCIM link: managed, adopted, or deprovisioned (108)", () => {
    const scim = (state: Partial<NonNullable<UserSummary["scim"]>>) => ({
      providerId: "acme",
      providerName: "Acme SSO",
      managed: true,
      adoptedAt: null,
      deprovisionedAt: null,
      ...state,
    });
    const managed = page({ users: [user({ scim: scim({}) })] });
    expect(managed).toContain("Managed by Acme SSO");
    expect(managed).not.toContain("Adopted by");
    expect(managed).not.toContain("Deprovisioned by");
    const adopted = page({
      users: [user({ scim: scim({ adoptedAt: new Date("2026-10-18T12:00:00Z") }) })],
    });
    expect(adopted).toContain("Managed by Acme SSO");
    expect(adopted).toMatch(/Adopted by Acme SSO on(&nbsp;|\u00a0)?.*2026-10-18/);
    const gone = page({
      users: [
        user({
          disabledAt: new Date("2026-10-18T13:00:00Z"),
          scim: scim({ managed: false, deprovisionedAt: new Date("2026-10-18T13:00:00Z") }),
        }),
      ],
    });
    expect(gone).toContain("Deprovisioned by Acme SSO on");
    expect(gone).not.toContain("Managed by");
    // The Erase link beside it is gone: erasing is on the user's page (123).
    expect(gone).not.toContain("Erase");
    expect(page()).not.toContain("Managed by");
    // In a cell phones show (the Status column is hidden below sm).
    const at = managed.indexOf("Managed by Acme SSO");
    const cell = managed.slice(managed.lastIndexOf("<td", at), at);
    expect(cell).not.toContain("hidden sm:table-cell");
  });

  it("shows an erased account (103): the badge with the date, the status, no SCIM badge", () => {
    const erasedAt = new Date("2026-10-19T12:00:00Z");
    const html = page({
      users: [
        user({
          email: "deleted-user-01ULID@ronne.invalid",
          name: "deleted-user-01ULID",
          disabledAt: erasedAt,
          erasedAt,
          scim: {
            providerId: "acme",
            providerName: "Acme SSO",
            managed: false,
            adoptedAt: null,
            deprovisionedAt: erasedAt,
          },
        }),
      ],
    });
    expect(html).toMatch(/Erased on(&nbsp;|\u00a0)?.*2026-10-19/);
    // The Status cell (the filter's option says "erased" too, so the cell's span is what's pinned).
    expect(html).toMatch(/<span class="text-muted">erased<\/span>/);
    expect(html).not.toContain("Deprovisioned by");
    expect(html).not.toContain(">Erase<");
    expect(html).toMatch(/<option value="erased"/);
  });

  it("shows active filters as chips, and says when nothing matches", () => {
    const html = page({ state: state({ q: "zzz", role: "root" }), users: [] });
    expect(html).toContain("No users match these filters.");
    expect(html).toMatch(
      /aria-label="Remove the search filter"[^>]*href="\/admin\/users\?role=root"/,
    );
    expect(html).toMatch(/aria-label="Remove the role filter"[^>]*href="\/admin\/users\?q=zzz"/);
  });
});

describe("root only", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    navigation.path = "/admin/users";
    admin.adminListUsers.mockResolvedValue({
      users: [user()],
      next: null,
      previous: null,
      total: { count: 1, capped: false },
    });
  });

  it("the admin layout and the users page are a 404 for anyone but root", async () => {
    for (const current of [
      null,
      { role: "user" },
      { role: "user", workspaces: { global: "moderator" } },
      // A workspace's admin, and a personal workspace's owner: Admin is root's (115).
      { role: "user", workspaces: { w1: "admin" } },
      { role: "user", workspaces: { mine: "admin" }, personal: "mine" },
    ]) {
      session.getCurrentUser.mockResolvedValue(current);
      await expect(AdminLayout({ children: null })).rejects.toThrow("NEXT_NOT_FOUND");
      await expect(UsersRoute({ searchParams: Promise.resolve({}) })).rejects.toThrow(
        "NEXT_NOT_FOUND",
      );
    }
    expect(admin.adminListUsers).not.toHaveBeenCalled();
  });

  it("root gets the page alone, with no tabs (the sidebar links to each, 119), and the list", async () => {
    session.getCurrentUser.mockResolvedValue({ role: "root" });
    const layout = renderToStaticMarkup(await AdminLayout({ children: <p>inside</p> }));
    expect(layout).toBe("<p>inside</p>");
    const page = renderToStaticMarkup(
      await UsersRoute({ searchParams: Promise.resolve({ q: "alex", role: "root" }) }),
    );
    expect(page).toContain("alex@example.com");
    expect(admin.adminListUsers).toHaveBeenCalledWith(
      expect.any(Headers),
      expect.objectContaining({ search: "alex", role: "root", sort: "created", size: 50 }),
    );
  });
});

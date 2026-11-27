const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { transformSync } = require("esbuild");
function load(file, mocks, globals = {}) {
  const moduleObject = { exports: {} };
  const code = transformSync(fs.readFileSync(file, "utf8"), {
    loader: "tsx",
    format: "cjs",
    jsx: "automatic",
    target: "es2022",
  }).code;
  vm.runInNewContext(code, {
    module: moduleObject,
    exports: moduleObject.exports,
    ...globals,
    require: (name) => mocks[name] ?? require(name),
  });
  return moduleObject.exports;
}
const calls = [];
const navigation = load("src/lib/navigation.tsx", {
  react: { useMemo: (fn) => fn() },
  "react-router-dom": {
    useNavigate:
      () =>
      (...args) =>
        calls.push(args),
    useLocation: () => ({ pathname: "/posts" }),
  },
});
assert.equal(navigation.adminPath("/admin"), "/");
assert.equal(navigation.adminPath("/admin/posts/42/edit?from=list"), "/posts/42/edit?from=list");
assert.equal(navigation.adminPath("/administrator"), "/administrator");
// biome-ignore lint/correctness/useHookAtTopLevel: This VM replaces React hooks with deterministic test doubles.
assert.equal(navigation.usePathname(), "/admin/posts");
// biome-ignore lint/correctness/useHookAtTopLevel: This VM replaces React hooks with deterministic test doubles.
const router = navigation.useRouter();
router.push("/admin/posts");
router.replace("/admin/profile");
assert.equal(calls[0][0], "/posts");
assert.equal(calls[1][0], "/profile");
assert.equal(calls[1][1].replace, true);
for (const site of ["zh-CN", "zh-TW", "en"]) {
  for (const admin of [undefined, "invalid", "zh-CN", "zh-TW", "en"]) {
    const jar = new Map([["SITE_LOCALE", site]]);
    if (admin) jar.set("ADMIN_LOCALE", admin);
    const doc = { documentElement: { lang: "" } };
    Object.defineProperty(doc, "cookie", {
      get: () => [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
      set: (value) => {
        const [key, val] = value.split(";")[0].split("=");
        jar.set(key, val);
      },
    });
    const locale = load(
      "src/lib/locale.tsx",
      {
        react: {
          createContext: () => ({ Provider: "provider" }),
          useContext: () => {},
          useEffect: (fn) => fn(),
          useState: (init) => [init(), () => {}],
        },
        "use-intl": { IntlProvider: "intl" },
        "@/lib/admin-messages": { setAdminMessageLocale: () => {} },
        "@/messages/en.json": {},
        "@/messages/zh-CN.json": {},
        "@/messages/zh-TW.json": {},
      },
      { document: doc },
    );
    const provider = locale.AdminLocaleProvider({ children: null });
    const expected = admin === "en" || admin === "zh-TW" ? admin : "zh-CN";
    assert.equal(provider.props.value.locale, expected);
    assert.equal(doc.documentElement.lang, expected);
    provider.props.value.setLocale("en");
    assert.equal(jar.get("ADMIN_LOCALE"), "en");
    assert.equal(jar.get("SITE_LOCALE"), site);
    provider.props.value.setLocale("invalid");
    assert.equal(jar.get("ADMIN_LOCALE"), "en");
  }
}
console.log(
  "Admin boundaries passed: basename navigation, initial language, isolated preference writes and invalid values.",
);

const React = require("react");
let guardPath = "/admin";
let session = {};
const { AdminAuthGate } = load("src/components/admin/auth-gate.tsx", {
  swr: (key) => {
    assert.equal(key, "admin-me");
    return session;
  },
  "react-router-dom": { Navigate: "redirect", Outlet: "route" },
  "@/components/admin/admin-route-loading": { AdminRouteLoading: "route-loading" },
  "@/lib/api": { getMe: () => {} },
  "@/lib/navigation": { usePathname: () => guardPath },
});
assert.equal(AdminAuthGate().type, "route");
guardPath = "/admin/reset-password";
assert.equal(AdminAuthGate().type, "route");
guardPath = "/admin/dashboard";
const pendingSession = AdminAuthGate();
assert.equal(pendingSession.type, "route-loading");
assert.equal(pendingSession.props.fullPage, true);
session = { data: { must_change_password: false } };
assert.equal(AdminAuthGate().type, "route");
session = { error: new Error("Unauthorized") };
assert.equal(AdminAuthGate().props.to, "/");
session = { data: { must_change_password: true } };
assert.equal(AdminAuthGate().props.to, "/require-password-change");
guardPath = "/admin/require-password-change";
assert.equal(AdminAuthGate().type, "route");
session = { data: { must_change_password: false } };
assert.equal(AdminAuthGate().props.to, "/dashboard");
console.log("Admin session passed: public forms, protected refresh loading and password-change redirects.");

// UI adapters must preserve compact controls, accessible names and table layout.
const buttonNavigations = [];
const { Button } = load("src/components/ui/button.tsx", {
  antd: { Button: "button" },
  "react-router-dom": { useNavigate: () => (path) => buttonNavigations.push(path) },
  "@/lib/navigation": navigation,
  "@/lib/utils": { cn: (...classes) => classes.filter(Boolean).join(" ") },
});
const editButton = Button({
  asChild: true,
  variant: "ghost",
  size: "sm",
  children: React.createElement("a", { href: "/admin/posts/42/edit", "aria-label": "编辑文章" }, "编辑"),
});
assert.equal(editButton.props.type, "text");
assert.equal(editButton.props.size, "small");
assert.equal(editButton.props["aria-label"], "编辑文章");
function click(overrides = {}) {
  return {
    button: 0,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    ...overrides,
  };
}
const modifiedClick = click({ ctrlKey: true });
editButton.props.onClick(modifiedClick);
assert.equal(modifiedClick.defaultPrevented, false);
assert.equal(buttonNavigations.length, 0);
editButton.props.onClick(click());
assert.equal(buttonNavigations[0], "/posts/42/edit");
const disabledButton = Button({
  asChild: true,
  disabled: true,
  children: React.createElement("a", { href: "/admin/posts" }, "文章"),
});
assert.equal(disabledButton.props.href, undefined);
disabledButton.props.onClick(click());
assert.equal(buttonNavigations.length, 1);
const tableParts = load("src/components/ui/table.tsx", { antd: { Table: "table" } });
const { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } = tableParts;
const element = React.createElement;
const table = Table({
  children: [
    element(
      TableHeader,
      { key: "header" },
      element(TableRow, null, element(TableHead, null, "名称"), element(TableHead, null, "状态")),
    ),
    element(TableBody, { key: "body" }, [
      element(
        TableRow,
        { key: "record" },
        element(TableCell, { className: "max-w-40", style: { width: 160 } }, "长标题"),
        element(TableCell, { className: "hidden sm:table-cell" }, "草稿"),
      ),
      element(TableRow, { key: "empty" }, element(TableCell, { colSpan: 2 }, "暂无数据")),
    ]),
  ],
});
const { columns, dataSource } = table.props;
assert.equal(columns[0].onCell(dataSource[0]).className, "max-w-40");
assert.equal(columns[1].onCell(dataSource[0]).className, "hidden sm:table-cell");
assert.equal(columns[0].onCell(dataSource[1]).colSpan, 2);
assert.equal(columns[1].onCell(dataSource[1]).colSpan, 0);
console.log(
  "Admin UI adapters passed: button variants, accessible links, navigation and responsive table cells.",
);
const { hslChannelsToHex } = load("src/lib/theme-color.ts", {});
assert.equal(hslChannelsToHex("0 0% 100%"), "#ffffff");
assert.equal(hslChannelsToHex("0 0% 0%"), "#000000");
assert.equal(hslChannelsToHex("215.156 61.905% 40.784%"), "#285da8");
assert.equal(hslChannelsToHex("24.6 95% 53.1%"), "#f97316");
assert.throws(() => hslChannelsToHex(""), /Invalid theme color/);
console.log("Theme color conversion passed: neutral, blue, orange and invalid channels.");

// Check the rendered geometry, not just the rotation angle: a wrong translation
// can swap the strokes while leaving the expanded arrow pointing down.
const arrowCss = fs.readFileSync("src/components/admin/admin-menu-arrow.css", "utf8");
const arrowTransforms = [
  ...arrowCss.matchAll(
    /transform: rotate\((-?[\d.]+)deg\) translateX\(calc\(var\(--admin-arrow-size\) \* (-?[\d.]+)\)\)/g,
  ),
];
assert.equal(arrowTransforms.length, 4);
function strokeEndpoints(match, size) {
  const angle = (Number(match[1]) * Math.PI) / 180;
  const offset = Number(match[2]) * size;
  const halfWidth = size * 0.3;
  return [-halfWidth, halfWidth].map((x) => ({
    x: halfWidth + (x + offset) * Math.cos(angle),
    y: (x + offset) * Math.sin(angle),
  }));
}
for (const size of [10, 12, 14]) {
  for (const [state, transforms] of [
    ["closed", arrowTransforms.slice(0, 2)],
    ["open", arrowTransforms.slice(2)],
  ]) {
    const [a, b] = transforms.map((match) => strokeEndpoints(match, size));
    const pairs = [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ];
    const [i, j] = pairs.sort(
      ([ai, bi], [aj, bj]) =>
        Math.hypot(a[ai].x - b[bi].x, a[ai].y - b[bi].y) - Math.hypot(a[aj].x - b[bj].x, a[aj].y - b[bj].y),
    )[0];
    const tipY = (a[i].y + b[j].y) / 2;
    const outsideY = (a[1 - i].y + b[1 - j].y) / 2;
    assert.ok(state === "open" ? tipY < outsideY : tipY > outsideY, `${state} arrow at ${size}px`);
  }
}
console.log("Menu arrow geometry passed: closed points down, open points up at three sizes.");

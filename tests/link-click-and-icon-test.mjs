/**
 * 回归测试：
 *   1. dsh-plugin-polish URL 右键菜单「外部浏览器打开」缺失图标补齐（CSS + contextMenus.active 状态同步）
 *   2. dsh-plugin-polish 设置→通用「链接点击默认行为」三选项（侧边栏/外部浏览器/复制链接）与单一触发
 *   3. dsh-h5-adapter 桌面端 dsh-app://app 不再误改写 127.0.0.1 导致点击双触发
 *
 * 跑法：node tests/link-click-and-icon-test.mjs
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
const POLISH_CLIENT = join(HERE, "..", "lib", "client.js");
const H5_CLIENT = join(homedir(), ".dsh", "local-plugins", "dsh-h5-adapter", "lib", "client.js");

const results = [];
function check(name, actual, expected) {
	results.push({ ok: actual === expected, name, actual, expected });
}
function checkTrue(name, cond, detail) {
	results.push({ ok: !!cond, name, actual: detail === undefined ? !!cond : detail, expected: true });
}

/* ================================================================== polish */

function createPolishHarness({ dataset = {}, storedMode = null, initialOfficial = "sidebar", browserRegistered = true } = {}) {
	let def = null;
	const injectedStyles = [];
	const docListeners = [];
	const storage = new Map();
	if (storedMode !== null) storage.set("dsh-plugin-polish:link-click-action", storedMode);
	const timers = [];
	const windowOpens = [];
	const clipboardWrites = [];
	const notifications = [];
	const sidebarOpens = [];
	const registeredSlots = [];
	const officialWrites = [];

	let activeTarget = null;
	const activeSubs = new Set();
	const activeSource = {
		getSnapshot: () => activeTarget,
		subscribe: (fn) => { activeSubs.add(fn); return () => activeSubs.delete(fn); },
		publish: (next) => { activeTarget = next; for (const fn of activeSubs) fn(); },
	};

	let officialValue = initialOfficial;
	const officialSubs = new Set();
	const chatSettings = {
		getSnapshot: () => ({ value: { linkOpening: officialValue } }),
		subscribe: (fn) => { officialSubs.add(fn); return () => officialSubs.delete(fn); },
		set: (key, val) => {
			officialWrites.push([key, val]);
			if (key === "linkOpening") {
				officialValue = val;
				for (const fn of officialSubs) fn();
			}
			return Promise.resolve();
		},
		publishExternal: (val) => {
			officialValue = val;
			for (const fn of officialSubs) fn();
		},
	};

	const documentElement = {
		dataset: Object.assign({}, dataset),
		style: { setProperty() {}, removeProperty() {} },
	};
	const head = {
		querySelector: () => null,
		appendChild: (el) => { injectedStyles.push(el); },
	};
	const document = {
		documentElement,
		head,
		body: null,
		createElement: () => ({ textContent: "", setAttribute() {}, style: {} }),
		querySelector: () => null,
		querySelectorAll: () => [],
		getElementById: () => null,
		addEventListener: (type, fn, opts) => docListeners.push({ type, fn, opts }),
		removeEventListener() {},
		styleSheets: [],
		createTextNode: () => ({}),
		createDocumentFragment: () => ({ appendChild() {} }),
	};
	const window = {
		document,
		__ModuleLoader__: { load: (d) => { def = d; } },
		localStorage: {
			getItem: (k) => (storage.has(k) ? storage.get(k) : null),
			setItem: (k, v) => { storage.set(k, String(v)); },
			removeItem: (k) => { storage.delete(k); },
		},
		addEventListener() {},
		removeEventListener() {},
		matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {}, removeEventListener() {} }),
		requestAnimationFrame: () => 1,
		cancelAnimationFrame() {},
		open: (...args) => { windowOpens.push(args); return null; },
	};
	window.window = window;
	window.top = window;
	window.self = window;

	const navigator = {
		clipboard: {
			writeText: async (text) => { clipboardWrites.push(text); },
		},
	};

	let nextTimerId = 1;
	const sandbox = {
		window,
		document,
		navigator,
		self: window,
		URL,
		getComputedStyle: () => ({
			backgroundColor: "rgb(250,249,245)",
			webkitAppRegion: "", appRegion: "",
			transition: "", transitionDuration: "", transitionTimingFunction: "",
		}),
		MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } },
		performance: { now: () => 0 },
		requestAnimationFrame: () => 1,
		cancelAnimationFrame() {},
		setTimeout: (fn, ms) => {
			const id = nextTimerId++;
			timers.push({ id, fn, ms, cleared: false });
			return id;
		},
		clearTimeout: (id) => {
			const t = timers.find((x) => x.id === id);
			if (t) t.cleared = true;
		},
		setInterval: () => 1,
		clearInterval() {},
		queueMicrotask: (fn) => fn(),
		console,
	};
	sandbox.globalThis = sandbox;
	class Element {}
	class HTMLElement extends Element {}
	class Node {}
	class Event {}
	sandbox.Element = Element;
	sandbox.HTMLElement = HTMLElement;
	sandbox.Node = Node;
	sandbox.Event = Event;
	sandbox.CustomEvent = class extends Event {};
	sandbox.CSSStyleSheet = class {};

	const locales = new Map();
	const ReactStub = {
		createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
		useSyncExternalStore: (_sub, get) => get(),
		useState: (init) => [typeof init === "function" ? init() : init, () => {}],
		useRef: (init) => ({ current: init }),
		useCallback: (fn) => fn,
		useEffect: () => {},
	};
	const PrimitivesStub = {
		Menu: function Menu(p) { return p; },
		IconChevronDownOutlineRegular: function IconChevron() { return null; },
	};

	const services = {
		contextMenus: {
			active: activeSource,
			notify: (text, ok) => notifications.push({ text, ok }),
		},
		sidebarRight: {
			openTabIn: (sid, kind, opts) => sidebarOpens.push({ method: "openTabIn", sid, kind, opts }),
			openTab: (kind, opts) => sidebarOpens.push({ method: "openTab", kind, opts }),
		},
		sidebarRightTabs: {
			get: (kind) => (browserRegistered && kind === "browser" ? { id: "browser" } : undefined),
		},
		configForms: {
			get: (ns) => (ns === "ui-chat" ? chatSettings : null),
		},
	};

	const ctx = {
		get: (name) => services[name] || null,
		sidebarRight: services.sidebarRight,
		effect: (fn) => fn(),
		locale: {
			register: (ns, loc, dict) => {
				if (!locales.has(ns)) locales.set(ns, {});
				locales.get(ns)[loc] = dict;
			},
			bind: (ns) => (k) => (locales.get(ns)?.zh?.[k]) || k,
		},
		slots: {
			inject: (_name, cb) => cb(),
			register: (meta, comp) => { registeredSlots.push({ meta, comp }); },
		},
	};

	vm.createContext(sandbox);
	vm.runInContext(readFileSync(POLISH_CLIENT, "utf8"), sandbox, { filename: POLISH_CLIENT });
	const mod = def.factory((id) => {
		if (id === "react") return ReactStub;
		if (id === "@deepseek-ai/dsh-client-ui-primitives") return PrimitivesStub;
		return {};
	});
	mod.apply(ctx);

	function makeAnchor({ href, inChat = true, sessionId = "sess-1", excluded = false, download = false, agyEnhanced = false } = {}) {
		const anchor = {
			tagName: "A",
			dataset: agyEnhanced ? { agyLinkEnhanced: "true" } : {},
			getAttribute: (k) => (k === "href" ? href : null),
			hasAttribute: (k) => (k === "download" ? download : false),
			closest: (sel) => {
				if (sel === "a[href]") return anchor;
				if (sel.includes("data-conversation-session") && sel.includes("data-conversation-scroll")) {
					return inChat ? { getAttribute: (k) => (k === "data-conversation-session" ? sessionId : null) } : null;
				}
				if (sel === "[data-conversation-session]") {
					return inChat && sessionId ? { getAttribute: (k) => (k === "data-conversation-session" ? sessionId : null) } : null;
				}
				if (sel.includes("data-context-menu")) return excluded ? {} : null;
				return null;
			},
		};
		return anchor;
	}

	function fireClick(anchor, overrides = {}) {
		let prevented = false;
		let stopped = false;
		const ev = Object.assign({
			button: 0,
			metaKey: false,
			ctrlKey: false,
			shiftKey: false,
			altKey: false,
			defaultPrevented: false,
			target: anchor,
			preventDefault() { prevented = true; this.defaultPrevented = true; },
			stopPropagation() { stopped = true; },
		}, overrides);
		for (const l of docListeners) {
			if (l.type === "click") l.fn(ev);
		}
		return { prevented, stopped };
	}

	return {
		css: injectedStyles.map((el) => el.textContent || "").join("\n"),
		documentElement,
		activeSource,
		chatSettings,
		timers,
		storage,
		windowOpens,
		clipboardWrites,
		notifications,
		sidebarOpens,
		registeredSlots,
		officialWrites,
		makeAnchor,
		fireClick,
	};
}

// 1. URL menu missing icon CSS & active target tracking
const h1 = createPolishHarness();
checkTrue("1.1 URL 菜单缺失图标 CSS 默认注入",
	h1.css.includes('html[data-polish-ctx-kind="url"] [data-context-menu] [role="menuitem"]>[class*="_itemIcon"]:empty::before'));
checkTrue("1.2 图标使用官方 globe-outline mask",
	h1.css.includes("M7.99986%2014.0887") && h1.css.includes("background-color:currentColor"));

h1.activeSource.publish({ kind: "url", value: { url: "http://127.0.0.1:4178/" } });
check("1.3 打开 url 菜单时标 data-polish-ctx-kind=url", h1.documentElement.dataset.polishCtxKind, "url");

h1.activeSource.publish(null);
check("1.4 关闭瞬间暂留标以防退场闪烁", h1.documentElement.dataset.polishCtxKind, "url");
for (const t of h1.timers) { if (!t.cleared && t.ms === 250) t.fn(); }
check("1.5 250ms 后清除 data-polish-ctx-kind", h1.documentElement.dataset.polishCtxKind, undefined);

const h1Off = createPolishHarness({ dataset: { polishUrlMenu: "native" } });
checkTrue("1.6 polishUrlMenu=native 时不注入 URL 图标 CSS", !h1Off.css.includes('data-polish-ctx-kind="url"'));
h1Off.activeSource.publish({ kind: "url", value: { url: "http://127.0.0.1:4178/" } });
check("1.7 polishUrlMenu=native 时不订阅 contextMenus.active", h1Off.documentElement.dataset.polishCtxKind, undefined);

// 2. Settings -> General row & 3 options
const linkSlot = h1.registeredSlots.find((s) => s.meta.name === "settings.general.item" && s.meta.id === "polish-link-click");
checkTrue("2.1 设置行注册到 settings.general.item (id=polish-link-click, order=35)",
	!!linkSlot && linkSlot.meta.order === 35);

const rendered = linkSlot.comp({});
const menuEl = rendered.children[1];
check("2.2 设置行下拉正好 3 个选项", menuEl.props.items.length, 3);
check("2.3 选项 1 = 在侧边栏打开", menuEl.props.items[0].id + ":" + menuEl.props.items[0].label, "sidebar:在侧边栏打开");
check("2.4 选项 2 = 外部浏览器打开", menuEl.props.items[1].id + ":" + menuEl.props.items[1].label, "external:外部浏览器打开");
check("2.5 选项 3 = 复制链接地址", menuEl.props.items[2].id + ":" + menuEl.props.items[2].label, "copy:复制链接地址");

// 3. Click behavior: sidebar (default)
const aLoopback = h1.makeAnchor({ href: "http://127.0.0.1:4178/" });
const rSidebar = h1.fireClick(aLoopback);
check("3.1 sidebar 模式：阻止默认行为与冒泡", rSidebar.prevented && rSidebar.stopped, true);
check("3.2 sidebar 模式：调用 sidebarRight.openTabIn 1 次", h1.sidebarOpens.length, 1);
check("3.3 sidebar 模式：传对 sessionId 与 url", h1.sidebarOpens[0].sid + "|" + h1.sidebarOpens[0].opts.params.url, "sess-1|http://127.0.0.1:4178/");
check("3.4 sidebar 模式：绝不唤起 window.open（无双触发）", h1.windowOpens.length, 0);

// 4. Switch to external via settings row onSelect -> syncs official ui-chat.linkOpening
menuEl.props.onSelect("external");
check("4.1 选 external 写 localStorage", h1.storage.get("dsh-plugin-polish:link-click-action"), "external");
check("4.2 选 external 同步官方 linkOpening=new-tab", h1.officialWrites[h1.officialWrites.length - 1].join("="), "linkOpening=new-tab");
const rExt = h1.fireClick(aLoopback);
check("4.3 external 模式：阻止默认与冒泡", rExt.prevented && rExt.stopped, true);
check("4.4 external 模式：只调用 window.open 1 次", h1.windowOpens.length, 1);
check("4.5 external 模式：不再调用 sidebarRight", h1.sidebarOpens.length, 1);

// 5. Switch to copy -> copies URL + toast, opens neither
menuEl.props.onSelect("copy");
check("5.1 选 copy 写 localStorage", h1.storage.get("dsh-plugin-polish:link-click-action"), "copy");
const rCopy = h1.fireClick(aLoopback);
await new Promise((r) => setTimeout(r, 10));
check("5.2 copy 模式：阻止默认与冒泡", rCopy.prevented && rCopy.stopped, true);
check("5.3 copy 模式：写入剪贴板", h1.clipboardWrites[0], "http://127.0.0.1:4178/");
check("5.4 copy 模式：弹出已复制提示", h1.notifications[0]?.text + ":" + h1.notifications[0]?.ok, "已复制链接地址:true");
check("5.5 copy 模式：不打开侧边栏也不开外部浏览器", h1.sidebarOpens.length === 1 && h1.windowOpens.length === 1, true);

// 6. External official setting update syncs back
h1.chatSettings.publishExternal("sidebar");
check("6.1 官方设置改回 sidebar 时同步更新", h1.storage.get("dsh-plugin-polish:link-click-action"), "sidebar");

// 7. Guards: modifiers, non-chat links, file://, agy-link enhanced, fallback when browser tab absent
const rCmd = h1.fireClick(aLoopback, { metaKey: true });
check("7.1 ⌘+点击放行原生行为", !rCmd.prevented && !rCmd.stopped, true);
const rNonChat = h1.fireClick(h1.makeAnchor({ href: "https://example.com", inChat: false }));
check("7.2 非对话区链接放行", !rNonChat.prevented && !rNonChat.stopped, true);
const rFile = h1.fireClick(h1.makeAnchor({ href: "file:///tmp/a.txt" }));
check("7.3 file:// 链接放行", !rFile.prevented && !rFile.stopped, true);
const rAgy = h1.fireClick(h1.makeAnchor({ href: "https://example.com/a.png", agyEnhanced: true }));
check("7.4 agy-link 已增强链接放行", !rAgy.prevented && !rAgy.stopped, true);

const hNoBrowser = createPolishHarness({ browserRegistered: false });
const rFallback = hNoBrowser.fireClick(hNoBrowser.makeAnchor({ href: "https://example.com/" }));
check("7.5 侧栏浏览器未注册时回落外部浏览器且只开一次",
	rFallback.prevented && rFallback.stopped && hNoBrowser.windowOpens.length === 1 && hNoBrowser.sidebarOpens.length === 0, true);

const hClickOff = createPolishHarness({ dataset: { polishLinkClick: "native" } });
checkTrue("7.6 polishLinkClick=native 不注入设置行 CSS", !hClickOff.css.includes(".polish-link-settings-row"));
check("7.7 polishLinkClick=native 不注册设置行",
	hClickOff.registeredSlots.filter((s) => s.meta.id === "polish-link-click").length, 0);

/* ============================================================ h5-adapter */

function testH5Adapter(originHref) {
	let def = null;
	const docListeners = [];
	const windowOpens = [];
	const urlObj = new URL(originHref);
	const document = {
		documentElement: { dataset: {}, style: { setProperty() {} } },
		head: { querySelector: () => null, appendChild() {} },
		body: { appendChild() {}, querySelectorAll: () => [] },
		createElement: () => ({ textContent: "", setAttribute() {}, style: {} }),
		querySelector: () => null,
		querySelectorAll: () => [],
		getElementById: () => null,
		addEventListener: (type, fn, opts) => docListeners.push({ type, fn, opts }),
		removeEventListener() {},
	};
	const window = {
		document,
		location: { href: originHref, origin: urlObj.origin },
		__ModuleLoader__: { load: (d) => { def = d; } },
		addEventListener() {},
		removeEventListener() {},
		matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {}, removeEventListener() {} }),
		open: (...args) => { windowOpens.push(args); return null; },
		HTMLImageElement: { prototype: {} },
		HTMLMediaElement: { prototype: {} },
		Element: { prototype: { setAttribute() {} } },
		innerWidth: 1440,
	};
	window.window = window;
	window.self = window;
	const sandbox = {
		window, document, self: window, URL,
		MutationObserver: class { observe() {} disconnect() {} },
		setInterval: () => 1, clearInterval() {},
		setTimeout: () => 1, clearTimeout() {},
		console,
	};
	sandbox.globalThis = sandbox;
	vm.createContext(sandbox);
	vm.runInContext(readFileSync(H5_CLIENT, "utf8"), sandbox, { filename: H5_CLIENT });
	const mod = def.factory(() => ({}));
	if (mod && typeof mod.apply === "function") mod.apply({ slots: { inject() {} } });

	return {
		click(href, overrides = {}) {
			let prevented = false;
			let stopped = false;
			const a = { tagName: "A", parentNode: null, getAttribute: (k) => (k === "href" ? href : k === "target" ? "_blank" : null) };
			const ev = Object.assign({
				button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false,
				target: a,
				preventDefault() { prevented = true; },
				stopPropagation() { stopped = true; },
			}, overrides);
			for (const l of docListeners) { if (l.type === "click") l.fn(ev); }
			return { prevented, stopped, opens: windowOpens.slice() };
		},
	};
}

const h5Desktop = testH5Adapter("dsh-app://app/session/1");
const dRes = h5Desktop.click("http://127.0.0.1:4178/");
check("8.1 h5-adapter 桌面端 dsh-app://app 点 127.0.0.1 不再误唤 window.open", dRes.opens.length, 0);
check("8.2 h5-adapter 桌面端不拦截事件", !dRes.prevented && !dRes.stopped, true);

const h5Lan = testH5Adapter("http://192.168.1.50:49312/session/1");
const lanCmd = h5Lan.click("http://127.0.0.1:4178/demo", { metaKey: true });
check("8.3 h5-adapter 局域网 ⌘+点击放行", lanCmd.opens.length === 0 && !lanCmd.prevented, true);
const lanClick = h5Lan.click("http://127.0.0.1:4178/demo");
check("8.4 h5-adapter 局域网仍正常改写回环链接并拦冒泡防双开",
	lanClick.prevented && lanClick.stopped && lanClick.opens.length === 1 && lanClick.opens[0][0] === "http://192.168.1.50:49312/demo", true);

/* ================================================================== report */

const failed = results.filter((r) => !r.ok);
for (const r of results) {
	console.log(`${r.ok ? "✓" : "✗"} ${r.name}${r.ok ? "" : `  → got ${JSON.stringify(r.actual)}, want ${JSON.stringify(r.expected)}`}`);
}
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
if (failed.length) process.exitCode = 1;

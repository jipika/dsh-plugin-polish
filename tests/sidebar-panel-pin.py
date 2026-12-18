"""Sidebar panelList pin-to-top regression (real Chromium).

Run: python3 tests/sidebar-panel-pin.py

Extracts the live 0.8 SidebarPanels CSS rules from lib/client.js and verifies
against an exact SidebarRoot + WorkspaceBrowser + scroll-handoff +
dsh-workspace-files fixture that:
  1. Before polish: scrolling down moves panelList off-screen and triggers
     @container scroll-state(scrollable: bottom) -> listArea overflow-y:hidden.
  2. After polish: scrollArea never overflows, listArea keeps overflow-y:auto,
     wheeling over either listArea or panelList scrolls listArea while panelList
     stays pinned at its exact top coordinate.
  3. Negative horizontal margins on listArea are not clipped.
  4. searchExpanded (height: 100cqh) and dsh-workspace-files [data-wsf-shell="1"]
     (min-height: 100cqh) both resolve against regionArea, not scrollRegion.
  5. Multi-row panelList grows cleanly and shrinks regionArea without overflow.
  6. Collapsed rail (no data-sidebar-scrollport) is completely unaffected.
"""
import os
import re
from pathlib import Path

from playwright.sync_api import sync_playwright

SOURCE = Path(os.environ.get("POLISH_CLIENT", Path(__file__).resolve().parents[1] / "lib" / "client.js"))

CHROME = os.environ.get(
    "POLISH_CHROME",
    "/Users/lixiongwei/Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/"
    "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
)

FIXTURE = """<!doctype html>
<html data-platform="darwin">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; font-family: system-ui, sans-serif; }
  .frame { height: 600px; width: 260px; display: flex; flex-direction: column; }

  .x_root {
    --dsh-sidebar-inline-padding: 8px;
    --dsh-sidebar-row-padding: 12px;
    --dsh-sidebar-label-gap: 6px;
    --dsh-sidebar-paint-inset: 3px;
    --dsh-scrollbar-width: 0px;
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: 6px var(--dsh-sidebar-inline-padding);
  }
  .x_newSessionRow { flex: none; height: 38px; margin: 0 4px 6px; background: #eee; }
  .x_scrollRegion {
    margin-top: 4px;
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .x_root:not(.x_collapsed) .x_scrollRegion { container-type: size; }
  .x_scrollArea {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 4px minmax(0, 1fr) calc(var(--dsh-sidebar-inline-padding) - 2px);
    grid-template-rows: 8px max-content 2px max-content;
    align-content: start;
    margin-left: -4px;
    margin-right: calc(2px - var(--dsh-sidebar-inline-padding));
    overflow-x: hidden;
    overflow-y: auto;
  }
  .x_root:not(.x_collapsed) .x_scrollArea {
    container-type: scroll-state;
    scrollbar-width: none;
  }
  .x_scrollArea::before,
  .x_scrollArea::after { content: ''; grid-column: 2; pointer-events: none; }
  .x_scrollArea::before { grid-row: 1; }
  .x_scrollArea::after { grid-row: 3; }

  .x_collapsed .x_scrollArea {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    overflow: visible;
  }
  .x_panelList {
    grid-column: 2;
    grid-row: 2;
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-bottom: 8px;
  }
  .x_panelRow {
    display: flex;
    align-items: center;
    min-height: 32px;
    padding: 5px 9px;
    border: 0;
    background: #ddd;
  }
  .x_regionArea {
    grid-column: 2;
    grid-row: 4;
    min-height: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .x_footArea { flex: none; height: 60px; background: #eee; }

  .wb_root {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
  }
  .wb_root:not(.wb_rail) { flex: none; max-height: 100cqh; }
  .wb_root:not(.wb_rail):has(.wb_searchExpanded) { height: 100cqh; }
  .wb_sectionHeader { flex: none; height: 36px; background: #eef; }
  .wb_listArea {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: visible;
  }
  .wb_root:not(.wb_rail) .wb_listArea {
    display: block;
    margin-left: -4px;
    margin-right: calc(2px - var(--dsh-sidebar-inline-padding));
    padding-left: 4px;
    padding-right: calc(var(--dsh-sidebar-inline-padding) - var(--dsh-scrollbar-width) - 2px);
    overflow-x: hidden;
    overflow-y: auto;
    scrollbar-gutter: stable;
  }
  @container scroll-state(scrollable: bottom) {
    .wb_root:not(.wb_rail) .wb_listArea { overflow-y: hidden; }
  }
  .session-item { height: 34px; margin: 2px 0; background: #f5f5f5; }

  [data-sidebar-scrollport] [data-wsf-shell="1"] {
    min-height: 100cqh;
    overflow: visible !important;
  }
</style>
</head>
<body>
<div class="frame" id="frame">
  <div class="x_root" id="sidebarRoot">
    <div class="x_newSessionRow">新会话</div>
    <div class="x_scrollRegion" id="scrollRegion">
      <div class="x_scrollArea" id="scrollArea" data-sidebar-scrollport="">
        <nav class="x_panelList" id="panelList">
          <div class="x_panelEntry"><button class="x_panelRow">插件</button></div>
          <div class="x_moreAnchor"><button class="x_panelRow" aria-haspopup="menu">更多</button></div>
        </nav>
        <div class="x_regionArea" id="regionArea">
          <div class="wb_root" id="wbRoot">
            <div class="wb_sectionHeader" id="wsHeader" data-sidebar-workspace-header="">工作区</div>
            <div class="wb_listArea" id="listArea" data-sidebar-list-area=""></div>
          </div>
        </div>
      </div>
    </div>
    <div class="x_footArea">Footer</div>
  </div>
</div>
<script>
  const listArea = document.getElementById('listArea');
  window.fillSessions = (n) => {
    listArea.innerHTML = '';
    for (let i = 0; i < n; i++) {
      const d = document.createElement('div');
      d.className = 'session-item';
      d.textContent = 'Session ' + i;
      listArea.appendChild(d);
    }
  };
  window.fillSessions(40);

  const viewport = document.getElementById('scrollArea');
  const scroller = listArea;
  function scrollClamped(el, delta) {
    const before = el.scrollTop;
    el.scrollTop = before + delta;
    return el.scrollTop - before;
  }
  function scrollSplit(vp, sc, delta) {
    if (delta > 0) {
      const rest = delta - scrollClamped(vp, delta);
      if (rest > 0) scrollClamped(sc, rest);
      return;
    }
    const rest = delta - scrollClamped(sc, delta);
    if (rest < 0) scrollClamped(vp, rest);
  }
  function atEnd(vp) {
    return vp.scrollHeight - vp.clientHeight - vp.scrollTop < 1;
  }
  viewport.addEventListener('wheel', (event) => {
    const delta = event.deltaY;
    if (!delta) return;
    const native = atEnd(viewport) && scroller.contains(event.target);
    if (native && (delta > 0 || scroller.scrollTop + delta >= 0)) return;
    event.preventDefault();
    scrollSplit(viewport, scroller, delta);
  }, { passive: false });
</script>
</body>
</html>
"""


def extract_rules():
    src = SOURCE.read_text(encoding="utf-8")
    assert "---- 0.8 SidebarPanels" in src, "0.8 SidebarPanels block missing"
    start = src.index("---- 0.8 SidebarPanels")
    end = src.index("] : []),", start)
    block = src[start:end]
    # Strip block and line comments before extracting single-quoted CSS strings.
    block = re.sub(r"/\*[\s\S]*?\*/", "", block)
    block = re.sub(r"//[^\n]*", "", block)
    return re.findall(r"'([^'\\]*(?:\\.[^'\\]*)*)'", block)


def main():
    rules = extract_rules()
    assert len(rules) >= 6, f"expected >= 6 rules in 0.8 SidebarPanels, got {len(rules)}"

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, executable_path=CHROME)
        page = browser.new_page(viewport={"width": 400, "height": 700})
        page.set_content(FIXTURE)

        before = page.evaluate("""() => ({
          saScrollH: document.getElementById('scrollArea').scrollHeight,
          saClientH: document.getElementById('scrollArea').clientHeight,
          laOverflowY: getComputedStyle(document.getElementById('listArea')).overflowY,
          plTop: document.getElementById('panelList').getBoundingClientRect().top,
        })""")
        assert before["saScrollH"] > before["saClientH"], before
        assert before["laOverflowY"] == "hidden", before

        page.mouse.move(120, 300)
        page.mouse.wheel(0, 120)
        page.wait_for_timeout(80)
        assert page.evaluate("document.getElementById('scrollArea').scrollTop") > 0

        page.evaluate("""(cssRules) => {
          document.getElementById('scrollArea').scrollTop = 0;
          document.getElementById('listArea').scrollTop = 0;
          const st = document.createElement('style');
          st.textContent = cssRules.join('\\n');
          document.head.appendChild(st);
        }""", rules)
        page.wait_for_timeout(50)

        after = page.evaluate("""() => {
          const sa = document.getElementById('scrollArea');
          const pl = document.getElementById('panelList');
          const ra = document.getElementById('regionArea');
          const wb = document.getElementById('wbRoot');
          const la = document.getElementById('listArea');
          return {
            saScrollH: sa.scrollHeight,
            saClientH: sa.clientHeight,
            plTop: pl.getBoundingClientRect().top,
            plH: pl.getBoundingClientRect().height,
            raH: ra.clientHeight,
            wbH: wb.clientHeight,
            laOverflowY: getComputedStyle(la).overflowY,
            laLeft: la.getBoundingClientRect().left,
            saLeft: sa.getBoundingClientRect().left,
          };
        }""")
        assert after["saScrollH"] == after["saClientH"], after
        assert after["laOverflowY"] == "auto", after
        assert after["wbH"] == after["raH"], after
        assert abs(after["laLeft"] - after["saLeft"]) <= 1, after

        page.mouse.move(120, 300)
        page.mouse.wheel(0, 200)
        page.wait_for_timeout(80)
        s1 = page.evaluate("""() => ({
          sa: document.getElementById('scrollArea').scrollTop,
          la: document.getElementById('listArea').scrollTop,
          plTop: document.getElementById('panelList').getBoundingClientRect().top,
        })""")
        assert s1["sa"] == 0 and s1["la"] > 0 and s1["plTop"] == after["plTop"], s1

        page.mouse.move(120, after["plTop"] + 10)
        page.mouse.wheel(0, 150)
        page.wait_for_timeout(80)
        s2 = page.evaluate("""() => ({
          sa: document.getElementById('scrollArea').scrollTop,
          la: document.getElementById('listArea').scrollTop,
          plTop: document.getElementById('panelList').getBoundingClientRect().top,
        })""")
        assert s2["sa"] == 0 and s2["la"] > s1["la"] and s2["plTop"] == after["plTop"], s2

        # searchExpanded
        page.evaluate("""() => {
          document.getElementById('wsHeader').classList.add('wb_searchExpanded');
          window.fillSessions(2);
        }""")
        s_search = page.evaluate("""() => ({
          saScrollH: document.getElementById('scrollArea').scrollHeight,
          saClientH: document.getElementById('scrollArea').clientHeight,
          raH: document.getElementById('regionArea').clientHeight,
          wbH: document.getElementById('wbRoot').clientHeight,
          srH: document.getElementById('scrollRegion').clientHeight,
        })""")
        assert s_search["wbH"] == s_search["raH"] < s_search["srH"], s_search
        assert s_search["saScrollH"] == s_search["saClientH"], s_search

        # dsh-workspace-files shell
        page.evaluate("""() => {
          document.getElementById('wsHeader').classList.remove('wb_searchExpanded');
          document.getElementById('wbRoot').setAttribute('data-wsf-shell', '1');
        }""")
        s_wsf = page.evaluate("""() => ({
          saScrollH: document.getElementById('scrollArea').scrollHeight,
          saClientH: document.getElementById('scrollArea').clientHeight,
          raH: document.getElementById('regionArea').clientHeight,
          wbH: document.getElementById('wbRoot').clientHeight,
        })""")
        assert s_wsf["wbH"] == s_wsf["raH"] and s_wsf["saScrollH"] == s_wsf["saClientH"], s_wsf

        # 2 rows of panels
        page.evaluate("""() => {
          document.getElementById('wbRoot').removeAttribute('data-wsf-shell');
          window.fillSessions(40);
          const pl = document.getElementById('panelList');
          for (const label of ['定时任务', '临时会话']) {
            const d = document.createElement('div');
            d.className = 'x_panelEntry';
            d.innerHTML = '<button class="x_panelRow">' + label + '</button>';
            pl.insertBefore(d, pl.lastElementChild);
          }
        }""")
        s_2r = page.evaluate("""() => ({
          saScrollH: document.getElementById('scrollArea').scrollHeight,
          saClientH: document.getElementById('scrollArea').clientHeight,
          plH: document.getElementById('panelList').getBoundingClientRect().height,
          raH: document.getElementById('regionArea').clientHeight,
          wbH: document.getElementById('wbRoot').clientHeight,
        })""")
        assert s_2r["plH"] > after["plH"] + 20 and s_2r["wbH"] == s_2r["raH"] and s_2r["saScrollH"] == s_2r["saClientH"], s_2r

        # Collapsed rail
        page.evaluate("""() => {
          document.getElementById('frame').setAttribute('data-sidebar-collapsed', 'true');
          document.getElementById('sidebarRoot').classList.add('x_collapsed');
          document.getElementById('scrollArea').removeAttribute('data-sidebar-scrollport');
        }""")
        s_col = page.evaluate("""() => ({
          plDisplay: getComputedStyle(document.getElementById('panelList')).display,
          plDir: getComputedStyle(document.getElementById('panelList')).flexDirection,
          saDisplay: getComputedStyle(document.getElementById('scrollArea')).display,
          raContainerType: getComputedStyle(document.getElementById('regionArea')).containerType,
        })""")
        assert s_col["plDisplay"] == "flex" and s_col["plDir"] == "column", s_col
        assert s_col["saDisplay"] == "flex" and s_col["raContainerType"] == "normal", s_col

        browser.close()
    print(f"OK: sidebar-panel-pin ({len(rules)} rules verified in real Chromium)")


if __name__ == "__main__":
    main()

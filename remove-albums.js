// Open https://music.youtube.com/library/albums
// Runs immediately. Press Esc on the page to stop.
(async () => {
  const page = location.href;
  if (location.origin !== "https://music.youtube.com" ||
      !/^\/library\/albums\/?$/.test(location.pathname) || window.ytmCleanupRunning)
    return console.warn("Open Library > Albums and stop any previous run.");

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const visible = el => el.isConnected && el.getClientRects().length &&
    getComputedStyle(el).visibility === "visible";
  const find = (s, root = document) => [...root.querySelectorAll(s)].filter(visible);
  const grids = find("ytmusic-grid-renderer, ytmusic-shelf-renderer");
  if (grids.length !== 1) return console.warn("Expected one album grid. Found", grids.length);
  const grid = grids[0];
  const rows = () => find("ytmusic-two-row-item-renderer, ytmusic-responsive-list-item-renderer", grid);
  const menus = () => find("ytmusic-menu-popup-renderer");
  const dialog = () => find(
    'yt-confirm-dialog-renderer, ytmusic-confirm-dialog-renderer, tp-yt-paper-dialog[opened], ' +
    '[role="alertdialog"], [aria-modal="true"]'
  ).length;

  function album(row) {
    const d = row.data || {};
    const ids = new Set();
    function add(id) {
      if (/^(MPRE[\w-]+|OLAK5uy_[\w-]+)$/.test(id)) ids.add(id);
    }
    add(d.navigationEndpoint?.browseEndpoint?.browseId);
    add(d.playlistId);
    for (const r of d.title?.runs || []) add(r.navigationEndpoint?.browseEndpoint?.browseId);
    for (const a of row.querySelectorAll("a[href]")) {
      const u = new URL(a.href, page);
      if (u.origin !== location.origin) continue;
      if (u.pathname.startsWith("/browse/")) add(u.pathname.split("/")[2]);
      if (u.pathname === "/playlist") add(u.searchParams.get("list"));
    }
    return [...ids].sort().join("|");
  }

  let stopped = false, clicks = 0;
  const stop = e => { if (e.isTrusted || e.key === "Escape") stopped = true; };
  function check() {
    if (stopped || location.href !== page || !visible(grid)) throw Error("Stopped or page changed.");
    if (dialog()) throw Error("Unexpected dialog. Review it manually.");
  }
  async function wait(test) {
    for (let i = 0; i < 50; i++) {
      check();
      if (test()) return;
      await sleep(100);
    }
    throw Error("Timed out waiting for the menu.");
  }

  window.ytmCleanupRunning = true;
  window.addEventListener("keydown", stop, true);
  window.addEventListener("pointerdown", stop, true);
  try {
    // Scroll until the grid stops growing, then process the loaded albums in reverse.
    for (let i = 0, stable = 0; i < 40 && stable < 2; i++) {
      check();
      const batch = rows();
      batch.at(-1)?.scrollIntoView({ block: "end" });
      await sleep(900);
      stable = rows().length === batch.length ? stable + 1 : 0;
    }

    const items = new Map();
    for (const row of rows()) {
      const id = album(row);
      if (id) items.set(id, row);
    }
    console.log(rows().length, "cards,", items.size, "recognized albums");

    for (let [id, row] of [...items].reverse()) {
      check();
      if (!grid.contains(row) || album(row) !== id) row = rows().find(r => album(r) === id);
      if (!row) continue;
      row.scrollIntoView({ block: "center" });
      await sleep(250);
      check();
      if (menus().length) throw Error("Close the open menu first.");
      const same = () => grid.contains(row) && visible(row) && album(row) === id;
      if (!same()) continue;
      const host = row.querySelector("ytmusic-menu-renderer");
      if (!host) { console.warn("Missing menu", id); continue; }

      const root = host.shadowRoot || host;
      const controls = root.querySelectorAll("button, [role=button], yt-icon-button, tp-yt-paper-icon-button");
      const buttons = [...controls].filter(b => !b.disabled && (
        b.matches('[aria-haspopup="menu"], [aria-haspopup="true"], #button-shape button, yt-icon-button#button button') ||
        /\b(more|menu|actions|options)\b/i.test(b.getAttribute("aria-label") || b.title || "")
      ));
      const triggers = buttons.filter(b => !buttons.some(x => x !== b && b.contains(x)));
      if (triggers.length !== 1) throw Error("Could not identify the album menu.");
      const trigger = triggers[0];
      trigger.click();
      await wait(() => menus().length > 0);
      const menu = menus()[0];
      await sleep(350);
      check();
      if (menus().length !== 1 || menus()[0] !== menu || !same())
        throw Error("Album or menu changed.");

      const actions = find(
        "ytmusic-menu-service-item-renderer, ytmusic-toggle-menu-service-item-renderer, " +
        "ytmusic-menu-navigation-item-renderer", menu
      ).filter(e => e.innerText.trim() === "Remove album from library");
      if (actions.length !== 1 || actions[0].disabled)
        throw Error("No unique album removal option.");
      const action = actions[0];

      // Reject conflicting IDs, but allow a menu that does not expose the card ID.
      const known = id.split("|");
      const fields = JSON.stringify(action.data ?? {});
      for (const m of fields.matchAll(/"(playlistId|browseId)":"([\w-]+)"/g)) {
        const target = m[2].replace(/^VL(?=PL|OLAK)/, "");
        if (target.startsWith("PL") || (m[1] === "playlistId" && !/^(MPRE|OLAK5uy_)/.test(target)))
          throw Error("Unexpected playlist target.");
        if (known.some(x => x.slice(0, 4) === target.slice(0, 4)) && !known.includes(target))
          throw Error("Album ID mismatch.");
      }
      console.log("Removing", row.querySelector(".title, #title")?.textContent.trim() || id);
      action.click();
      clicks++;
      console.log(clicks, "of", items.size, "removal actions clicked");
      await sleep(900);
      await wait(() => !menus().length);
    }
  } catch (e) {
    console.warn("Cleanup stopped.", e.message);
  } finally {
    window.removeEventListener("keydown", stop, true);
    window.removeEventListener("pointerdown", stop, true);
    delete window.ytmCleanupRunning;
    console.log(clicks, "removal clicks. Refresh Albums to verify.");
  }
})();

// Open https://music.youtube.com/library/playlists
// Runs immediately and can confirm deletion on both YouTube and YouTube Music.
(async () => {
  // Optional: enter quoted playlist IDs here, separated by commas. Leave empty to process all.
  const keep = [];

  const page = location.href;
  if (location.origin !== "https://music.youtube.com" ||
      !/^\/library\/playlists\/?$/.test(location.pathname) || window.ytmCleanupRunning) {
    return console.warn("Open Playlists and stop any previous run.");
  }

  const valid = id => typeof id === "string" && /^PL(?:[\w-]{11}|[\w-]{16}|[\w-]{32})$/.test(id);
  if (!keep.every(valid)) return console.warn("Use playlist IDs in keep. Check for full links or extra spaces.");

  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const visible = el => el.isConnected && el.getClientRects().length &&
    getComputedStyle(el).visibility === "visible";
  const find = (selector, root = document) => [...root.querySelectorAll(selector)].filter(visible);
  const grids = find("ytmusic-grid-renderer, ytmusic-shelf-renderer");
  if (grids.length !== 1) return console.warn("Could not isolate the playlist grid.");

  const grid = grids[0];
  const rows = () => find("ytmusic-two-row-item-renderer, ytmusic-responsive-list-item-renderer", grid);
  const menus = () => find("ytmusic-menu-popup-renderer");
  const dialogs = () => find(
    'yt-confirm-dialog-renderer, ytmusic-confirm-dialog-renderer, tp-yt-paper-dialog[opened], ' +
    '[role="alertdialog"], [role="dialog"][aria-modal="true"]'
  ).filter((el, i, list) => !list.some(other => other !== el && el.contains(other)));

  // YouTube Music can expose a playlist ID directly or as a browse ID prefixed with VL.
  const clean = id => String(id).replace(/^VL(?=PL)/, "");
  function idOf(row) {
    const data = row.data || {};
    const ids = new Set();
    const add = id => { if (id) ids.add(clean(id)); };

    add(data.playlistId);
    add(data.navigationEndpoint?.browseEndpoint?.browseId);
    add(data.navigationEndpoint?.watchPlaylistEndpoint?.playlistId);
    add(data.thumbnailOverlay?.musicItemThumbnailOverlayRenderer?.content
      ?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchPlaylistEndpoint?.playlistId);
    for (const run of data.title?.runs || []) add(run.navigationEndpoint?.browseEndpoint?.browseId);

    for (const link of row.querySelectorAll("a[href]")) {
      const url = new URL(link.href, page);
      if (!/^(?:(?:music|www|m)\.)?youtube\.com$/.test(url.hostname)) continue;
      if (/^\/(watch|playlist)\/?$/.test(url.pathname)) add(url.searchParams.get("list"));
      add(url.pathname.match(/^\/browse\/(VLPL[\w-]+)\/?$/)?.[1]);
    }

    // Skip system lists, conflicting IDs and any matches to the optional keep list.
    if (ids.size !== 1) return;
    const [id] = ids;
    if (!valid(id) || keep.some(k => k === id || k.includes(id.slice(2)))) return;
    return id;
  }

  function targetIds(data) {
    const fields = JSON.stringify(data ?? {});
    return [...fields.matchAll(/"(?:playlistId|browseId)":"([\w-]+)"/g)].map(m => clean(m[1]));
  }

  let stopped = false;
  let requested = 0;
  let changed = 0;
  const stop = event => { if (event.key === "Escape") stopped = true; };
  function check() {
    if (stopped || location.href !== page || !visible(grid)) throw Error("Stopped or page changed.");
  }
  async function wait(test) {
    for (let i = 0; i < 50; i++) {
      check();
      if (test()) return;
      await sleep(100);
    }
    throw Error("Timed out waiting for YouTube.");
  }

  window.ytmCleanupRunning = true;
  window.addEventListener("keydown", stop, true);
  try {
    // Load the library before clicking. Work backwards to limit row shifts.
    for (let i = 0, stable = 0; i < 40 && stable < 2; i++) {
      check();
      const batch = rows();
      batch.at(-1)?.scrollIntoView({ block: "end" });
      await sleep(900);
      stable = rows().length === batch.length ? stable + 1 : 0;
    }
    const items = new Map();
    for (const row of rows()) {
      const id = idOf(row);
      if (id) items.set(id, row);
    }
    console.log(items.size, "eligible playlists");

    for (let [id, row] of [...items].reverse()) {
      check();
      if (!grid.contains(row) || idOf(row) !== id) row = rows().find(r => idOf(r) === id);
      if (!row) continue;
      const same = () => grid.contains(row) && visible(row) && idOf(row) === id;
      row.scrollIntoView({ block: "center" });
      await sleep(250);
      check();
      if (menus().length || dialogs().length) throw Error("Unexpected popup.");
      if (!same()) continue;

      const host = row.querySelector("ytmusic-menu-renderer");
      if (!host) { console.warn("Missing menu", id); continue; }
      const root = host.shadowRoot || host;
      const controls = [...root.querySelectorAll("button, [role=button], yt-icon-button, tp-yt-paper-icon-button")];
      const triggers = controls.filter(b => !b.disabled && (
        b.matches('[aria-haspopup="menu"], [aria-haspopup="true"], #button-shape button, yt-icon-button#button button') ||
        /\b(more|menu|actions|options)\b/i.test(b.getAttribute("aria-label") || b.title || "")
      ));
      const buttons = triggers.filter(b => !triggers.some(x => x !== b && b.contains(x)));
      if (buttons.length !== 1) {
        console.table(controls.map(b => ({
          tag: b.tagName, id: b.id, label: b.getAttribute("aria-label"), title: b.title
        })));
        throw Error("No unique menu button. See the controls table above.");
      }
      buttons[0].click();
      await wait(() => menus().length);
      await sleep(250);
      check();
      if (menus().length !== 1 || !same() || dialogs().length) throw Error("Menu changed.");

      const menu = menus()[0];
      const entries = find(
        "ytmusic-menu-service-item-renderer, ytmusic-toggle-menu-service-item-renderer, " +
        "ytmusic-menu-navigation-item-renderer", menu
      );
      const byLabel = label => entries.find(e => e.innerText.trim() === label);
      const action = byLabel("Remove from library") ?? byLabel("Delete playlist");

      // Require a matching target ID or a menu object belonging to this card.
      const model = host.data ?? row.data?.menu?.menuRenderer;
      const ids = targetIds(action?.data);
      const bound = model && (model === menu.data ||
        (action?.data && model.items?.some(o => Object.values(o).includes(action.data))));
      const verified = ids.length ? ids.every(x => x === id) : bound;
      if (!action || action.disabled || !verified) {
        console.log("Menu labels", menu.innerText, "Target ID count", ids.length);
        throw Error("Cannot verify the playlist action.");
      }

      const deleting = action.innerText.trim() === "Delete playlist";
      const name = row.querySelector(".title, #title")?.textContent.trim();
      console.log(action.innerText.trim(), name || id);
      action.click();
      await sleep(900);
      check();

      if (dialogs().length) {
        if (dialogs().length !== 1) throw Error("Multiple dialogs.");
        const dialog = dialogs()[0];
        const labels = deleting ? ["Delete", "Delete playlist"] : ["Remove", "Remove from library"];
        const choices = find("button, tp-yt-paper-button, [role=button]", dialog)
          .filter(b => !b.disabled && labels.includes(b.innerText.trim()));
        const button = choices.find(b => b.tagName === "BUTTON") ?? choices[0];
        const targets = [...targetIds(dialog.data), ...targetIds(button?.data)];
        const matches = targets.length ? targets.every(x => x === id)
          : ids.length && name && dialog.innerText.includes(name) && same();
        if (!button || !matches || !/playlist/i.test(dialog.innerText)) {
          throw Error("Could not verify confirmation for " + id);
        }
        button.click();
      }
      await wait(() => !menus().length && !dialogs().length);
      requested++;
      await sleep(450);
      if (!same()) changed++;
      console.log(requested, "of", items.size, "processed,", changed, "rows changed or disappeared");
    }
  } catch (error) {
    console.warn("Cleanup stopped.", error.message);
  } finally {
    window.removeEventListener("keydown", stop, true);
    delete window.ytmCleanupRunning;
    console.log(requested, "actions clicked. Refresh Playlists to verify.");
  }
})();

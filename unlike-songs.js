// Open https://music.youtube.com/playlist?list=LM
// All recognized likes start checked. Only confirmed selections are unliked.
(async () => {
  const page = new URL(location.href);
  if (window !== top || page.origin !== "https://music.youtube.com" ||
      page.pathname.replace(/\/$/, "") !== "/playlist" || page.searchParams.get("list") !== "LM") {
    return console.warn("Open Liked Music first.");
  }
  if (window.ytmCleanupRunning) return console.warn("A cleanup is already running.");

  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const shown = el => el?.isConnected && el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility === "visible";
  const shelves = [...document.querySelectorAll("ytmusic-playlist-shelf-renderer")]
    .filter(el => shown(el) && !el.closest("ytmusic-carousel-shelf-renderer, ytmusic-player-page, ytmusic-guide-renderer"));
  if (shelves.length !== 1) return console.warn("Could not identify a single Liked Music list.");

  const shelf = shelves[0];
  const rowSelector = "ytmusic-responsive-list-item-renderer, ytmusic-two-row-item-renderer";
  const rows = () => [...shelf.querySelectorAll(rowSelector)].filter(shown);
  const likeButton = row => row.querySelector(
    'ytmusic-like-button-renderer[like-status="LIKE"] .like:not([aria-pressed="false"]), ' +
    'ytmusic-like-button-renderer .like[aria-pressed="true"]'
  );

  // A recycled row can now point to a different track. Check its ID and like state.
  function identify(row) {
    let link = row.querySelector(".title a[href], a.title[href]") ?? row.querySelector("a[href]");
    const videoId = row.data?.playlistItemData?.videoId;
    if (videoId) {
      if (link?.pathname === "/watch" && new URL(link.href).searchParams.get("v") !== videoId) return;
      if (link?.pathname !== "/watch") link = new URL("/watch?v=" + videoId, page);
    }
    if (link?.origin !== page.origin || link.pathname !== "/watch") return;
    const id = new URL(link.href).searchParams.get("v");
    const name = (row.querySelector(".title")?.textContent || link.title || link.textContent || "").trim();
    if (name && /^[\w-]{11}$/.test(id ?? "") && likeButton(row)) {
      return { id, name, url: link.href, row };
    }
  }

  function same(item) {
    if (!shelf.contains(item.row) || !shown(item.row)) return false;
    const current = identify(item.row);
    return current?.id === item.id && current.name === item.name;
  }

  function preview(items) {
    const dialog = document.createElement("dialog");
    dialog.style.cssText = "width:min(660px,85vw);max-height:80vh;background:#17191c;color:white;" +
      "padding:24px;border:1px solid #666;border-radius:14px;font:15px/1.45 system-ui;position:fixed;margin:auto";
    function add(tag, text, parent = dialog) {
      const el = document.createElement(tag);
      el.textContent = text;
      parent.append(el);
      return el;
    }

    add("h2", "Unlike songs (" + items.length + ")").style.margin = "0";
    add("p", "These likes may also disappear on YouTube. Uncheck tracks to keep.");
    const list = add("div", "");
    list.style.cssText = "max-height:42vh;overflow:auto;margin-bottom:18px";
    const boxes = items.map(item => {
      const line = add("div", "", list);
      line.style.cssText = "border-bottom:1px solid #393b40;padding:8px;overflow-wrap:anywhere";
      const label = add("label", "", line);
      const box = add("input", "", label);
      box.type = "checkbox";
      box.checked = true;
      label.append(" " + item.name + "  ");
      const link = add("a", item.id, line);
      link.style.cssText = "color:#a0d6ff;font-size:12px";
      link.href = item.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      return box;
    });

    return new Promise(resolve => {
      function close(result) {
        dialog.close();
        dialog.remove();
        resolve(result);
      }
      dialog.oncancel = event => { event.preventDefault(); close([]); };
      const cancel = add("button", "Cancel");
      const go = add("button", "Continue");
      for (const button of [cancel, go]) {
        button.style.cssText = "font:inherit;padding:8px 14px;margin-right:8px;cursor:pointer";
      }
      function countSelected() {
        const count = boxes.filter(box => box.checked).length;
        go.textContent = "Continue with " + count + " selected";
        go.disabled = count === 0;
      }
      list.onchange = countSelected;
      countSelected();
      cancel.onclick = () => close([]);
      go.onclick = () => {
        const chosen = items.filter((_, i) => boxes[i].checked);
        if (chosen.length && confirm("Unlike " + chosen.length + " selected tracks on this account?")) {
          close(chosen);
        }
      };
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  let stopped = false;
  let clicks = 0;
  const stop = event => { if (event.key === "Escape") stopped = true; };
  function check() {
    if (stopped || location.href !== page.href || !shown(shelf)) throw Error("Stopped or page changed.");
  }
  const popup = () => [...document.querySelectorAll(
    'ytmusic-menu-popup-renderer, yt-confirm-dialog-renderer, tp-yt-paper-dialog[opened], ' +
    '[role="alertdialog"], [role="dialog"][aria-modal="true"]'
  )].some(shown);

  window.ytmCleanupRunning = true;
  window.addEventListener("keydown", stop, true);
  try {
    // Load more rows before review. Never add new items after confirmation.
    for (let i = 0, stable = 0; i < 40 && stable < 2; i++) {
      check();
      const batch = rows();
      if (!batch.length) break;
      batch.at(-1).scrollIntoView({ block: "end" });
      await sleep(900);
      stable = rows().length === batch.length ? stable + 1 : 0;
    }
    check();
    const found = new Map();
    for (const row of rows()) {
      const item = identify(row);
      if (item) found.set(item.id, item);
    }
    if (!found.size) return console.warn("No eligible liked tracks found.");
    const chosen = await preview([...found.values()]);

    for (const item of chosen.reverse()) {
      check();
      if (popup()) throw Error("An unrelated menu or dialog is open.");
      if (!same(item)) continue;
      item.row.scrollIntoView({ block: "center" });
      await sleep(250);
      check();
      if (!same(item)) continue;
      const liked = likeButton(item.row);
      const target = liked?.querySelector("button") ?? liked;
      if (!target?.isConnected || target.disabled || popup()) throw Error("Unable to verify track.");
      console.log("Unliking", item.name);
      target.click();
      clicks++;
      await sleep(900);
      const end = Date.now() + 5000;
      while (same(item)) {
        check();
        if (Date.now() >= end) throw Error("Like state did not change. Refresh to check.");
        await sleep(120);
      }
    }
  } catch (error) {
    console.warn("Cleanup stopped.", error.message);
  } finally {
    window.removeEventListener("keydown", stop, true);
    delete window.ytmCleanupRunning;
    console.log(clicks, "unlike clicks. Refresh Liked Music to verify.");
  }
})();

/* SSA desktop — entry point: boot storage, route table, render loop. */

(() => {
  "use strict";
  const S = window.SSA;

  const ROUTES = {
    home: () => S.renderHome(),
    browse: (parts, query) => { S.applyBrowseQuery(query); S.renderBrowse(query); },
    series: (parts) => S.renderSeries(parts[1] || ""),
    watch: (parts, query) => S.renderWatch(parts[1] || "", parts[2], parts[3], query),
    watchlist: (parts, query) => S.renderWatchlist(query),
    schedule: () => S.renderSchedule(),
    news: (parts) => (parts[1] ? S.renderNewsDetail(parts[1]) : S.renderNews()),
    notifications: () => S.renderNotifications(),
    account: () => S.renderAccount(),
  };

  function cleanupView() {
    if (S.heroCleanup) { try { S.heroCleanup(); } catch (_) { /* ignore */ } S.heroCleanup = null; }
    if (S.closeProfileMenu) S.closeProfileMenu();
    if (S.destroyWatch) { try { S.destroyWatch(); } catch (_) { /* ignore */ } S.destroyWatch = null; }
    if (S.closeModal) { S.closeModal(); S.closeModal = null; }
    if (S.isSearchOpen && S.isSearchOpen()) S.closeSearch();
  }

  function renderRoute(parsed) {
    cleanupView();
    const view = document.getElementById("view");
    const name = parsed.route || "home";
    S.currentRouteName = name;
    const handler = ROUTES[name];

    if (!handler) {
      S.renderTopbar("none");
      view.innerHTML = `
        <div class="page">
          <div class="not-found">
            ${S.emptyHTML("info", "Page not found", `Nothing lives at “#/${parsed.parts.join("/")}”. Try the home page or browse the catalog.`, `<a class="btn btn--primary" href="#/home">Back to home</a>`)}
          </div>
        </div>`;
    } else {
      try {
        handler(parsed.parts, parsed.query || {});
        S.renderTopbar(name === "news" && parsed.parts[1] ? "news" : name);
      } catch (err) {
        console.error("SSA route error", err);
        view.innerHTML = `<div class="page"><div class="not-found">${S.emptyHTML("info", "Something went wrong", "The view could not be rendered. Go back home and try again.", `<a class="btn btn--primary" href="#/home">Back to home</a>`)}</div></div>`;
      }
    }
    S.renderFooter();
    window.scrollTo(0, 0);
  }

  S.rerender = () => {
    renderRoute(S.parseHash());
  };

  // Episode thumbnails come from third-party CDNs (Crunchyroll) that refuse
  // hotlinked requests, and saved snapshots can carry a dead URL. Swap a failed
  // image for the title's AniList banner/poster once, then hide it.
  function bindImageFallback() {
    if (S._imgFallbackBound) return;
    S._imgFallbackBound = true;
    document.addEventListener("error", (e) => {
      const img = e.target;
      if (!img || img.tagName !== "IMG" || img.dataset.fallbackTried === "1") return;
      const holder = img.closest("[data-slug]");
      const link = img.closest("a[href*='#/']");
      let slug = holder ? holder.getAttribute("data-slug") || "" : "";
      if (!slug && link) {
        const m = /#\/(?:watch|series)\/([^/?#]+)/.exec(link.getAttribute("href") || "");
        if (m) slug = m[1];
      }
      const anime = slug && S.getAnimeBySlug ? S.getAnimeBySlug(slug) : null;
      const next = anime && (anime.banner || anime.poster);
      img.dataset.fallbackTried = "1";
      if (next && next !== img.getAttribute("src")) {
        img.src = next;
      } else {
        img.style.visibility = "hidden";
      }
    }, true);
  }

  async function boot() {
    try {
      await S.bootStorage();
    } catch (err) {
      console.error("SSA boot storage failed", err);
      S.state = S.defaultState();
      S.applyProfile();
    }
    bindImageFallback();

    if (!location.hash || location.hash === "#" || location.hash === "#/") {
      history.replaceState(null, "", "#/home");
    }

    S.renderTopbar("home");
    S.renderFooter();

    // Re-render on profile change keeps kids restrictions honest.
    const origSetProfile = S.setProfile;
    S.setProfile = (id) => {
      const ok = origSetProfile(id);
      if (ok) renderRoute(S.parseHash());
      return ok;
    };

    S.onRoute((parsed) => renderRoute(parsed));

    if (!S.state.prefs.gateSeen && !/[?&]nogate=1/.test(location.search)) {
      S.state.prefs.gateSeen = true;
      S.save();
      S.openProfileGate();
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

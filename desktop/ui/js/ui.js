/* SSA desktop — shared chrome: top bar, cards, shelves, search overlay,
   profile gate, footer. No framework, string templates + delegation. */

(() => {
  "use strict";
  const S = window.SSA;
  const { esc, ic } = S;

  const NAV = [
    { route: "home", label: "Home", href: "#/home" },
    { route: "browse", label: "Browse", href: "#/browse" },
    { route: "schedule", label: "Schedule", href: "#/schedule" },
    { route: "news", label: "News", href: "#/news" },
  ];

  // ── top bar ──────────────────────────────────────────────────────────────

  S.renderTopbar = (activeRoute) => {
    const bar = document.getElementById("topbar");
    if (!bar) return;
    const unread = S.unreadCount();
    const p = S.profile || S.state.profiles[0];
    const route = activeRoute === "series" || activeRoute === "watch" ? "home" : activeRoute;
    bar.innerHTML = `
      <div class="topbar__inner">
        <a class="brand" href="#/home" aria-label="SSA home">SSA<span>.</span></a>
        <nav class="nav" aria-label="Primary">
          ${NAV.map((n) => `<a href="${n.href}" class="${route === n.route ? "active" : ""}" ${route === n.route ? 'aria-current="page"' : ""}>${n.label}</a>`).join("")}
        </nav>
        <span class="topbar__spacer"></span>
        <button class="search-trigger" id="open-search" aria-label="Search titles">
          ${ic("search")}<span>Search titles, genres, studios</span><kbd>Ctrl K</kbd>
        </button>
        <a class="icon-btn topbar__bell" href="#/notifications" aria-label="Notifications${unread ? `, ${unread} unread` : ""}">
          ${ic("bell")}${unread ? `<i class="bell-dot">${unread > 9 ? "9+" : unread}</i>` : ""}
        </a>
        <button class="avatar-btn" id="profile-trigger" aria-label="Profile menu" aria-haspopup="true">
          <img src="${esc(p.avatar)}" alt="" />
        </button>
      </div>
      <div id="profile-menu"></div>`;

    const openSearch = bar.querySelector("#open-search");
    if (openSearch) openSearch.addEventListener("click", () => S.openSearch());

    const trigger = bar.querySelector("#profile-trigger");
    const menuHost = bar.querySelector("#profile-menu");
    const closeMenu = () => { menuHost.innerHTML = ""; };
    S.closeProfileMenu = closeMenu;
    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      if (menuHost.innerHTML) { closeMenu(); return; }
      menuHost.innerHTML = profileMenuHTML(p);
      menuHost.addEventListener("click", (ev) => ev.stopPropagation());
      menuHost.querySelectorAll("[data-switch-profile]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.getAttribute("data-switch-profile");
          closeMenu();
          if (id === S.profile.id) return;
          const target = S.state.profiles.find((x) => x.id === id);
          if (!target) return;
          S.requestProfileSwitch(target, () => { S.renderTopbar(S.currentRouteName || "home"); S.rerender(); });
        });
      });
      menuHost.querySelector("[data-who]")?.addEventListener("click", () => { closeMenu(); S.openProfileGate(); });
      menuHost.querySelector("[data-reset]")?.addEventListener("click", () => {
        closeMenu();
        S.confirm("Reset desktop data?", "Clears profiles, history, watchlist and settings stored on this PC.", "Reset everything", async () => {
          await S.resetState();
          S.toast("Desktop data reset", "success");
          S.renderTopbar(activeRoute);
          S.rerender();
        });
      });
    });
  };

  function profileMenuHTML(p) {
    return `
      <div class="menu" role="menu">
        <div class="menu__label">Watching as</div>
        ${S.state.profiles.map((x) => `
          <button class="menu__profile ${x.id === p.id ? "is-active" : ""}" data-switch-profile="${esc(x.id)}" role="menuitem">
            <img src="${esc(x.avatar)}" alt="" />
            <span><strong>${esc(x.name)}</strong><small>${x.isKids ? "Kids profile" : "Full catalog"}</small></span>
            ${x.id === p.id ? ic("check") : ""}
          </button>`).join("")}
        <div class="menu__sep"></div>
        <button class="menu__item" data-who role="menuitem">${ic("user")}Who's watching?</button>
        <a class="menu__item" href="#/watchlist" role="menuitem" data-close-menu>${ic("plus")}My watchlist</a>
        <a class="menu__item" href="#/account" role="menuitem" data-close-menu>${ic("settings")}Account & settings</a>
        <div class="menu__sep"></div>
        <button class="menu__item is-danger" data-reset role="menuitem">${ic("refresh")}Reset desktop data</button>
      </div>`;
  }

  document.addEventListener("click", () => {
    if (S.closeProfileMenu) S.closeProfileMenu();
    document.querySelectorAll("[data-close-menu]").forEach((a) => a.addEventListener("click", () => S.closeProfileMenu && S.closeProfileMenu()));
  });

  // ── footer ───────────────────────────────────────────────────────────────

  S.renderFooter = () => {
    const foot = document.getElementById("footer");
    if (!foot) return;
    const backend = S.storageBackend === "tauri" ? "Local library saved to this PC" : "Browser preview mode";
    foot.innerHTML = `
      <div class="footer__inner">
        <div class="footer__note"><span class="footer__dot"></span>${esc(backend)} · SSA Desktop v${esc(S.appInfo.version || "1.0.0")}</div>
        <div class="footer__links">
          <a href="#/browse">Browse</a><a href="#/schedule">Schedule</a><a href="#/news">News</a><a href="#/account">Settings</a>
        </div>
        <div>Every anime on AniList · Free. Zero ads. No paywall.</div>
      </div>`;
  };

  // ── cards ────────────────────────────────────────────────────────────────

  // ── likes ────────────────────────────────────────────────────────────────

  S.likeButton = (anime, cls = "", labeled = false) => {
    if (!anime) return "";
    const liked = S.isLiked(anime.id);
    const count = S.likeCount(anime.id);
    const label = `${liked ? "Unlike" : "Like"} ${anime.title}`;
    return `<button class="like-btn ${cls} ${liked ? "is-liked" : ""}" type="button" data-like="${anime.id}"${labeled ? " data-like-label" : ""} aria-pressed="${liked}" aria-label="${esc(label)}" title="${esc(label)}">${ic(liked ? "heart-fill" : "heart")}${labeled ? `<span>${liked ? "Liked" : "Like"}</span><b class="like-btn__count">${count || ""}</b>` : `<span class="like-btn__count">${count || ""}</span>`}</button>`;
  };

  S.refreshLikeButtons = (animeId) => {
    const id = Number(animeId);
    const liked = S.isLiked(id);
    const count = S.likeCount(id);
    const anime = S.getAnimeById(id);
    document.querySelectorAll(`[data-like="${id}"]`).forEach((el) => {
      el.classList.toggle("is-liked", liked);
      el.setAttribute("aria-pressed", String(liked));
      const label = `${liked ? "Unlike" : "Like"}${anime ? ` ${anime.title}` : ""}`;
      el.setAttribute("aria-label", label);
      el.title = label;
      if (el.hasAttribute("data-like-label")) {
        el.innerHTML = `${ic(liked ? "heart-fill" : "heart")}<span>${liked ? "Liked" : "Like"}</span><b class="like-btn__count">${count || ""}</b>`;
      } else {
        el.innerHTML = `${ic(liked ? "heart-fill" : "heart")}<span class="like-btn__count">${count || ""}</span>`;
      }
      if (liked) {
        el.classList.remove("is-pop");
        void el.offsetWidth;
        el.classList.add("is-pop");
      }
    });
  };

  S.bindLikes = (root = document) => {
    root.querySelectorAll("[data-like]").forEach((btn) => {
      if (btn.__likeBound) return;
      btn.__likeBound = true;
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const id = Number(btn.getAttribute("data-like"));
        const anime = S.getAnimeById(id);
        const on = S.toggleLike(id);
        S.refreshLikeButtons(id);
        S.toast(on ? `Liked ${anime ? anime.title : "title"} — saved to Liked` : `Removed${anime ? ` ${anime.title}` : ""} from Liked`, on ? "success" : "info");
        document.dispatchEvent(new CustomEvent("ssa:liked", { detail: { animeId: id, on } }));
      });
    });
  };

  S.card = (anime, opts = {}) => {
    if (!anime) return "";
    const prog = opts.progress !== undefined ? opts.progress : S.getProgress(anime.id);
    const pct = prog && prog.durationSec ? Math.min(100, Math.round((prog.positionSec / prog.durationSec) * 100)) : 0;
    const badges = [];
    if (anime.ageRating) badges.push(`<span class="badge badge--age">${esc(anime.ageRating)}</span>`);
    if (anime.status === "AIRING") badges.push(`<span class="badge badge--air">Airing</span>`);
    else if (anime.status === "UPCOMING") badges.push(`<span class="badge badge--air">Soon</span>`);
    const wide = Boolean(opts.wide);
    const img = wide ? anime.thumb || anime.banner : anime.poster;
    const href = `#/series/${esc(anime.slug)}`;
    const score = Number(anime.ratingAvg || 0);
    const eps = anime.episodeCount ? `${anime.episodeCount} eps` : (anime.formatLabel || "Series");
    const rank = opts.rank ? `<span class="card__rank">${opts.rank}</span>` : "";
    return `
      <article class="card ${wide ? "card--wide" : ""} ${opts.className || ""}" data-slug="${esc(anime.slug)}">
        <div class="card__poster">
          ${rank}
          <a class="card__link" href="${href}" aria-label="${esc(anime.title)}">
            <img src="${esc(img)}" alt="${esc(anime.title)} poster" loading="lazy" decoding="async" />
            <div class="card__glow" style="${S.posterStyle(anime)}"></div>
            <div class="card__badges">${badges.join("")}</div>
            <div class="card__overlay"><span class="card__play">${ic("play")}</span></div>
            ${pct > 0 ? `<div class="card__progress"><span style="width:${pct}%"></span></div>` : ""}
          </a>
          ${S.likeButton(anime, "card__like")}
        </div>
        <div class="card__body">
          <a class="card__title" href="${href}">${esc(anime.title)}</a>
          <div class="card__meta">
            <span class="star">${ic("star")}${score > 0 ? score.toFixed(1) : "—"}</span>
            <span>·</span><span>${esc(anime.ageRating || "")}</span>
            <span>·</span><span>${esc(eps)}</span>
          </div>
          <div class="card__ep">${esc((anime.genres || []).slice(0, 2).join(" · "))}</div>
          ${opts.why ? `<div class="card__why" title="${esc(opts.why)}">${ic("sparkles")}<span>${esc(opts.why)}</span></div>` : ""}
        </div>
      </article>`;
  };

  S.continueCard = (row) => {
    const { anime, season, episode } = row.ref;
    const pct = row.durationSec ? Math.min(100, Math.round((row.positionSec / row.durationSec) * 100)) : 0;
    const remain = Math.max(0, Math.round((row.durationSec - row.positionSec) / 60));
    return `
      <a class="card card--wide card--continue" href="#/watch/${esc(anime.slug)}/${season.number}/${episode.number}" data-slug="${esc(anime.slug)}" aria-label="Continue ${esc(anime.title)}">
        <div class="card__poster">
          <img src="${esc(episode.thumb || anime.banner)}" alt="${esc(anime.title)} episode ${episode.number}" loading="lazy" />
          <div class="card__overlay"><span class="card__play">${ic("play")}</span></div>
          <div class="card__resume"><span>${esc(S.episodeLabel(season.number, episode.number))} · ${esc(episode.title)}</span><span>${remain}m left</span></div>
          <div class="card__progress"><span style="width:${pct}%"></span></div>
        </div>
        <div class="card__body">
          <div class="card__title">${esc(anime.title)}</div>
          <div class="card__ep">Continue watching · ${esc(anime.genres.slice(0, 2).join(" · "))}</div>
        </div>
      </a>`;
  };

  S.shelf = (title, subtitle, itemsHtml, seeAllHref = "", rowId = "") => `
    <section class="row" ${rowId ? `id="${rowId}"` : ""}>
      <div class="row__head">
        <div>
          <h2 class="row__title">${esc(title)}</h2>
          ${subtitle ? `<p class="row__sub">${esc(subtitle)}</p>` : ""}
        </div>
        ${seeAllHref ? `<a class="row__see-all" href="${seeAllHref}">See all ${ic("chevron-right")}</a>` : ""}
      </div>
      <div class="row__viewport">
        <button class="row__arrow row__arrow--prev" data-row-scroll="-1" aria-label="Scroll left">${ic("chevron-left")}</button>
        <div class="row__track">${itemsHtml || ""}</div>
        <button class="row__arrow row__arrow--next" data-row-scroll="1" aria-label="Scroll right">${ic("chevron-right")}</button>
      </div>
    </section>`;

  S.bindRows = (root = document) => {
    root.querySelectorAll(".row__arrow").forEach((btn) => {
      btn.addEventListener("click", () => {
        const track = btn.closest(".row__viewport").querySelector(".row__track");
        const dir = Number(btn.getAttribute("data-row-scroll"));
        track.scrollBy({ left: dir * Math.round(track.clientWidth * 0.82), behavior: "smooth" });
      });
    });
  };

  S.emptyHTML = (icon, title, text, actionHtml = "") => `
    <div class="empty">
      <div class="empty__icon">${ic(icon)}</div>
      <h3>${esc(title)}</h3>
      <p>${esc(text)}</p>
      ${actionHtml}
    </div>`;

  // ── search overlay ───────────────────────────────────────────────────────

  const search = { open: false, query: "", results: [], focus: 0 };

  function scoreAnime(anime, q) {
    const query = q.trim().toLowerCase();
    if (!query) return 0;
    const title = anime.title.toLowerCase();
    let score = 0;
    if (title === query) score += 100;
    else if (title.startsWith(query)) score += 70;
    else if (title.includes(query)) score += 50;
    if ((anime.altTitles || []).some((t) => String(t).toLowerCase().includes(query))) score += 40;
    if ((anime.genres || []).some((g) => g.toLowerCase().includes(query))) score += 25;
    if (String(anime.studio || "").toLowerCase().includes(query)) score += 25;
    if (String(anime.synopsis || "").toLowerCase().includes(query)) score += 8;
    const tokens = query.split(/\s+/).filter(Boolean);
    if (tokens.length > 1 && tokens.every((t) => title.includes(t))) score += 30;
    return score;
  }

  S.searchAnime = (q) => {
    const pool = S.visibleAnime();
    if (!q.trim()) {
      return [...pool]
        .sort((a, b) => Number(b.popularity || 0) - Number(a.popularity || 0))
        .slice(0, 8);
    }
    return pool
      .map((a) => ({ a, s: scoreAnime(a, q) }))
      .filter((x) => x.s > 0)
      .sort((x, y) => y.s - x.s || Number(y.a.popularity) - Number(x.a.popularity))
      .slice(0, 10)
      .map((x) => x.a);
  };

  // Live AniList search merged ahead of local matches, debounced per keystroke.
  let searchSeq = 0;
  let searchTimer = null;
  // Native ranking pass: Rust (engine.rs search_rank) scores the same pool;
  // the JS scorer above answers instantly and stays as the preview fallback.
  S.searchAnimeAsync = async (q) => {
    const pool = S.visibleAnime();
    if (!String(q || "").trim()) return S.searchAnime(q);
    const hits = await S.searchRankRust(q, pool);
    if (!hits) return S.searchAnime(q);
    const byId = new Map(pool.map((a) => [Number(a.id), a]));
    const out = [];
    for (const hit of hits) {
      const anime = byId.get(Number(hit.id));
      if (anime) out.push(anime);
    }
    return out;
  };

  S.searchLive = (q) => {
    const query = String(q || "").trim();
    clearTimeout(searchTimer);
    const seq = ++searchSeq;
    if (query.length < 2 || !S.live) return;
    searchTimer = setTimeout(async () => {
      let live = [];
      try { live = await S.live.searchQuick(query); } catch (_) { return; }
      if (seq !== searchSeq || !search.open) return;
      // Rust search_rank scores the local pool; live AniList hits stay ahead.
      const local = await S.searchAnimeAsync(query);
      if (seq !== searchSeq || !search.open) return;
      const seen = new Set();
      const merged = [];
      for (const a of [...live, ...local]) {
        if (!a || seen.has(a.id) || !S.kidsCanWatch(a)) continue;
        seen.add(a.id);
        merged.push(a);
        if (merged.length >= 14) break;
      }
      search.results = merged;
      paintSearchResults(merged);
    }, 200);
  };

  S.openSearch = (prefill = "") => {
    const overlay = document.getElementById("search-overlay");
    if (!overlay) return;
    search.open = true;
    search.query = prefill;
    search.focus = 0;
    overlay.hidden = false;
    document.body.classList.add("no-scroll");
    overlay.innerHTML = `
      <div class="search-box">
        <div class="search-box__field">
          ${ic("search")}
          <input id="search-input" type="search" autocomplete="off" spellcheck="false" placeholder="Search titles, genres, studios…" value="${esc(prefill)}" aria-label="Search SSA" />
          <button class="icon-btn search-box__esc" id="search-close" aria-label="Close search">${ic("close")}</button>
        </div>
        <div class="search-results" id="search-results"></div>
      </div>`;
    const input = overlay.querySelector("#search-input");
    overlay.querySelector("#search-close").addEventListener("click", S.closeSearch);
    overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) S.closeSearch(); });
    input.addEventListener("input", () => { search.query = input.value; search.focus = 0; renderSearchResults(); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); search.focus = Math.min(search.results.length - 1, search.focus + 1); renderSearchResults(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); search.focus = Math.max(0, search.focus - 1); renderSearchResults(); }
      else if (e.key === "Enter") { e.preventDefault(); const pick = search.results[search.focus]; if (pick) { S.closeSearch(); S.navigate(`/series/${pick.slug}`); } }
      else if (e.key === "Escape") { e.preventDefault(); S.closeSearch(); }
    });
    renderSearchResults();
    setTimeout(() => { input.focus(); input.select(); }, 20);
  };

  S.closeSearch = () => {
    const overlay = document.getElementById("search-overlay");
    if (!overlay) return;
    searchSeq += 1;
    clearTimeout(searchTimer);
    search.open = false;
    overlay.hidden = true;
    overlay.innerHTML = "";
    document.body.classList.remove("no-scroll");
  };

  S.isSearchOpen = () => search.open;

  function paintSearchResults(results) {
    const host = document.getElementById("search-results");
    if (!host) return;
    if (search.focus >= results.length) search.focus = Math.max(0, results.length - 1);
    const q = search.query.trim();
    const hint = q
      ? `${results.length}${results.some((a) => a.live) && results.length >= 14 ? "+" : ""} result${results.length === 1 ? "" : "s"} for “${esc(q)}”`
      : "Trending right now";
    if (!results.length) {
      host.innerHTML = `<div class="search-hint">${hint}</div><div class="search-empty">No titles match. Try a genre like “Thriller” or a studio name.</div>`;
      return;
    }
    host.innerHTML = `
      <div class="search-hint">${hint}</div>
      ${results.map((a, i) => `
        <button class="search-result ${i === search.focus ? "is-focused" : ""}" data-result-slug="${esc(a.slug)}" data-result-id="${a.id}" type="button">
          <img src="${esc(a.poster)}" alt="" loading="lazy" />
          <span>
            <span class="search-result__title">${esc(a.title)}${a.formatLabel ? ` <em class="search-result__tag">${esc(a.formatLabel)}</em>` : ""}</span>
            <span class="search-result__sub">${esc(a.year || "")}${a.year ? " · " : ""}${esc((a.genres || []).slice(0, 3).join(" · "))}${a.studio ? ` · ${esc(a.studio)}` : ""}</span>
          </span>
          <span class="search-result__meta">${esc(a.ageRating || "")}<br>${Number(a.ratingAvg || 0) > 0 ? `${Number(a.ratingAvg).toFixed(1)} ★` : "—"}<br>${esc(a.episodeCount ? `${a.episodeCount} eps` : a.status || "")}</span>
        </button>`).join("")}`;
    host.querySelectorAll("[data-result-slug]").forEach((btn) => {
      btn.addEventListener("mouseenter", () => {
        const slug = btn.getAttribute("data-result-slug");
        search.focus = results.findIndex((r) => r.slug === slug);
      });
      btn.addEventListener("click", () => {
        const slug = btn.getAttribute("data-result-slug");
        S.closeSearch();
        S.navigate(`/series/${slug}`);
      });
    });
  }

  function renderSearchResults() {
    const host = document.getElementById("search-results");
    if (!host) return;
    const query = search.query;
    const results = S.searchAnime(query);
    search.results = results;
    paintSearchResults(results);
    if (query.trim() && S.searchAnimeAsync) {
      S.searchAnimeAsync(query).then((ranked) => {
        if (search.query !== query || !search.open || !Array.isArray(ranked) || !ranked.length) return;
        search.results = ranked;
        paintSearchResults(ranked);
      }).catch(() => {});
    }
    S.searchLive(query);
  }

  // ── profile gate + PIN ───────────────────────────────────────────────────

  S.requestProfileSwitch = (target, done) => {
    const current = S.profile;
    const leavingKids = Boolean(current && current.isKids && !target.isKids);
    const commit = () => {
      S.setProfile(target.id);
      if (done) done();
    };
    // PIN owners: the profile being entered (its own lock) or the Kids
    // profile being left (parental lock). Leaving Kids always requires a PIN
    // once one exists, even when the destination profile has none.
    const pinOwner = S.hasPin(target) ? target : (leavingKids && S.hasPin(current) ? current : null);
    if (pinOwner) {
      pinPrompt(pinOwner, commit);
      return;
    }
    if (leavingKids) {
      // First time out of Kids mode without any PIN set: make the adult set
      // one now; it is stored salted+hashed on the Kids profile.
      pinSetup(current, async (pin) => {
        const saved = await S.setPinAsync(current.id, pin);
        if (!saved.ok) { S.toast(saved.error || "Could not save PIN", "error"); return; }
        S.toast("Parental PIN saved", "success");
        commit();
      });
      return;
    }
    commit();
  };

  function pinSetup(kidsProfile, onOk) {
    S.modal({
      title: "Set a parental PIN",
      sub: `Leaving ${kidsProfile.name} needs a 4-digit PIN. Set one now — you will enter it every time you leave Kids mode.`,
      body: `
        <div class="field" style="margin-bottom:12px">
          <label for="pin-new">New PIN (4 digits)</label>
          <input class="input pin-input" id="pin-new" type="password" inputmode="numeric" pattern="\\d{4}" maxlength="4" autocomplete="new-password" placeholder="••••" />
        </div>
        <div class="field">
          <label for="pin-confirm">Confirm PIN</label>
          <input class="input pin-input" id="pin-confirm" type="password" inputmode="numeric" pattern="\\d{4}" maxlength="4" autocomplete="new-password" placeholder="••••" />
        </div>
        <div class="modal__error" id="pin-error" role="alert" aria-live="polite"></div>`,
      actions: [
        { label: "Cancel", cls: "btn--ghost" },
        {
          label: "Save PIN",
          cls: "btn--primary",
          onClick: ({ root, close }) => {
            const a = (root.querySelector("#pin-new").value || "").trim();
            const b = (root.querySelector("#pin-confirm").value || "").trim();
            const err = root.querySelector("#pin-error");
            if (!/^\d{4}$/.test(a)) { err.textContent = "PIN must be exactly 4 digits."; return; }
            if (a !== b) { err.textContent = "PINs do not match."; return; }
            close();
            onOk(a);
          },
        },
      ],
      onMount: ({ root }) => {
        const first = root.querySelector("#pin-new");
        setTimeout(() => first.focus(), 30);
        root.querySelector("#pin-confirm").addEventListener("keydown", (e) => {
          if (e.key === "Enter") root.querySelector('[data-action-idx="1"]').click();
        });
      },
    });
  }

  function pinPrompt(owner, onOk) {
    let applyLock = null;
    S.modal({
      title: `Enter PIN for ${owner.name}`,
      sub: owner.isKids ? "Confirm the parental PIN to leave Kids mode." : "This profile is protected by its 4-digit PIN.",
      body: `
        <div class="field">
          <label for="pin-input">4-digit PIN</label>
          <input class="input pin-input" id="pin-input" type="password" inputmode="numeric" pattern="\\d{4}" maxlength="4" autocomplete="off" placeholder="••••" />
          <div class="modal__error" id="pin-error" role="alert" aria-live="polite"></div>
        </div>`,
      actions: [
        { label: "Cancel", cls: "btn--ghost" },
        {
          label: "Unlock",
          cls: "btn--primary",
          onClick: async ({ root, close }) => {
            const input = root.querySelector("#pin-input");
            const err = root.querySelector("#pin-error");
            const val = (input.value || "").trim();
            if (!/^\d{4}$/.test(val)) {
              err.textContent = "Enter the 4-digit PIN.";
              input.value = "";
              input.focus();
              return;
            }
            // Rust vault: digest compare + lockout verdict (falls back to JS mirror).
            const btn = root.querySelector('[data-action-idx="1"]');
            if (btn) btn.disabled = true;
            const result = await S.verifyPinRust(owner.id, val);
            if (btn) btn.disabled = false;
            if (root.querySelector("#pin-input") !== input) return; // modal closed mid-check
            if (result.ok) { close(); onOk(); return; }
            err.textContent = result.message || "Wrong PIN. Try again.";
            input.value = "";
            if (result.locked) {
              if (applyLock) applyLock(result.waitMs || 1000);
              else err.textContent = result.message || "Too many wrong attempts.";
            } else {
              input.focus();
            }
          },
        },
      ],
      onMount: ({ root, close }) => {
        const input = root.querySelector("#pin-input");
        const err = root.querySelector("#pin-error");
        const btn = root.querySelector('[data-action-idx="1"]');
        let timer = null;
        const lockFor = (waitMs) => {
          const until = Date.now() + waitMs;
          if (timer) clearInterval(timer);
          btn.disabled = true;
          input.disabled = true;
          const tick = () => {
            if (!btn.isConnected) { clearInterval(timer); return; }
            const left = Math.ceil((until - Date.now()) / 1000);
            if (left <= 0) {
              clearInterval(timer);
              timer = null;
              btn.disabled = false;
              input.disabled = false;
              err.textContent = "";
              input.focus();
            } else {
              err.textContent = `Too many wrong attempts. Try again in ${left}s.`;
            }
          };
          tick();
          timer = setInterval(tick, 250);
        };
        applyLock = lockFor;
        setTimeout(() => { if (input.isConnected) input.focus(); }, 30);
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && !input.disabled) btn.click();
        });
        const existingLock = Math.max(0, Number(owner.pinLockUntil || 0) - Date.now());
        if (existingLock > 0) lockFor(existingLock);
      },
    });
  }

  S.openProfileGate = (opts = {}) => {
    let host = document.getElementById("gate-root");
    if (!host) {
      host = document.createElement("div");
      host.id = "gate-root";
      document.body.appendChild(host);
    }
    const st = S.state;
    host.innerHTML = `
      <div class="gate" role="dialog" aria-modal="true" aria-label="Who's watching?">
        <div class="gate__inner">
          <div class="gate__brand">SSA<span>.</span></div>
          <h1>Who's watching?</h1>
          <p class="gate__sub">Free anime. Zero ads. No paywall. Pick a profile to shape your library.</p>
          <div class="profile-grid">
            ${st.profiles.map((p) => `
              <button class="profile-choice" data-gate-profile="${esc(p.id)}" type="button">
                <span class="profile-choice__avatar"><img src="${esc(p.avatar)}" alt="" /></span>
                <span class="profile-choice__name">${esc(p.name)}${p.isKids ? " · Kids" : ""}</span>
              </button>`).join("")}
            ${st.profiles.length < S.MAX_PROFILES ? `
              <button class="profile-choice is-add" id="gate-add" type="button">
                <span class="profile-choice__avatar">${ic("plus")}</span>
                <span class="profile-choice__name">Add profile</span>
              </button>` : ""}
          </div>
          <div class="gate__hint">Profiles, history and lists stay on this PC${S.storageBackend === "tauri" ? " — nothing leaves your machine." : "."}${opts.canDismiss ? " Press Esc to go back." : ""}</div>
        </div>
      </div>`;

    const close = () => { host.innerHTML = ""; if (opts.canDismiss) document.removeEventListener("keydown", onKey); };
    const onKey = (e) => { if (e.key === "Escape" && opts.canDismiss) close(); };
    if (opts.canDismiss) document.addEventListener("keydown", onKey);

    host.querySelectorAll("[data-gate-profile]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = st.profiles.find((p) => p.id === btn.getAttribute("data-gate-profile"));
        if (!target) return;
        const current = S.profile;
        if (target.id === current.id && !opts.alwaysAsk) {
          close();
          return;
        }
        S.requestProfileSwitch(target, () => {
          close();
          S.renderTopbar(S.currentRouteName || "home");
          S.rerender();
        });
      });
    });
    const add = host.querySelector("#gate-add");
    if (add) add.addEventListener("click", () => S.openProfileEditor(null, () => { close(); S.openProfileGate(opts); }));
    return host;
  };

  // Reads an image the user picked from disk, centre-crops it to a square
  // avatar and returns a compact image data URL. Nothing is uploaded: the
  // bytes never leave the Renderer, only the finished data URL is stored.
  function readAvatarFile(file, onDone, onError) {
    const okTypes = ["image/png", "image/jpeg", "image/webp"];
    if (!file) return onError("No file selected.");
    if (!okTypes.includes(file.type)) return onError("Pick a PNG, JPG or WebP image.");
    if (file.size > S.MAX_CUSTOM_AVATAR_BYTES) return onError("Image is larger than 512 KB.");
    const reader = new FileReader();
    reader.onerror = () => onError("Could not read that file (it may have been moved).");
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl) || dataUrl.length > 1_000_000) {
        onError("That file is not a valid image.");
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const side = 256;
          const canvas = document.createElement("canvas");
          canvas.width = side;
          canvas.height = side;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("no canvas");
          const edge = Math.min(img.naturalWidth || side, img.naturalHeight || side) || side;
          const sx = ((img.naturalWidth || side) - edge) / 2;
          const sy = ((img.naturalHeight || side) - edge) / 2;
          ctx.drawImage(img, sx, sy, edge, edge, 0, 0, side, side);
          let out = canvas.toDataURL("image/webp", 0.86);
          if (!out.startsWith("data:image/webp;base64,")) out = canvas.toDataURL("image/png");
          if (!out.startsWith("data:image/webp;base64,") && !out.startsWith("data:image/png;base64,")) {
            onError("Browser could not encode that image.");
            return;
          }
          onDone(out);
        } catch (_) {
          onError("Could not process that image.");
        }
      };
      img.onerror = () => onError("That file is not a readable image.");
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  }

  S.openProfileEditor = (profile, onDone) => {
    const editing = Boolean(profile);
    const draft = profile
      ? { ...profile }
      : { id: S.uid("p"), name: "", avatar: S.AVATARS[S.state.profiles.length % S.AVATARS.length], isKids: false, maxAgeRating: 13, pin: null };
    const avatarSrc = (a) => (String(a).startsWith("data:image/") ? a : esc(a));
    S.modal({
      wide: true,
      title: editing ? `Edit ${draft.name}` : "Add a profile",
      sub: editing ? "Name, avatar presets, kids limits and PIN." : "Profiles keep separate history, watchlists ratings and picks.",
      body: `
        <div class="profile-editor">
          <div class="profile-editor__preview">
            <div class="profile-editor__avatar" id="pe-preview"><img src="${avatarSrc(draft.avatar)}" alt="Profile picture preview" id="pe-preview-img" /></div>
            <div class="profile-editor__preview-meta">
              <strong id="pe-preview-name">${esc(draft.name || "New profile")}</strong>
              <span id="pe-preview-meta">${draft.isKids ? "Kids profile · TV-14 or lower" : "Standard profile"}</span>
            </div>
          </div>

          <div class="field">
            <label for="pe-name">Profile name</label>
            <input class="input" id="pe-name" maxlength="24" placeholder="Name this profile" value="${esc(draft.name)}" autocomplete="off" />
          </div>

          <div>
            <div class="profile-editor__field-label"><span>Avatar presets</span><small>${S.AVATARS.length} built-in looks</small></div>
            <div class="avatar-grid" id="pe-avatars" role="radiogroup" aria-label="Avatar presets">
              ${S.AVATARS.map((a, i) => `<button type="button" class="avatar-option" data-avatar="${esc(a)}" role="radio" aria-label="Avatar preset ${i + 1}" aria-checked="false"><img src="${esc(a)}" alt="" loading="lazy" /><span class="avatar-option__tick">${ic("check")}</span></button>`).join("")}
            </div>
            <div style="display:flex;align-items:center;gap:10px;margin-top:10px;flex-wrap:wrap">
              <label class="btn btn--glass btn--sm" for="pe-upload" tabindex="0">${ic("plus")}Upload custom</label>
              <input id="pe-upload" type="file" accept="image/png,image/jpeg,image/webp" hidden />
              <span class="muted" style="font-size:11.5px">PNG, JPG or WebP up to 512 KB · cropped square, stored locally.</span>
            </div>
          </div>

          <div class="profile-editor__preview" style="display:none" id="pe-custom-wrap">
            <div class="profile-editor__avatar"><img src="" alt="Custom avatar preview" id="pe-custom-img" /></div>
            <div class="profile-editor__preview-meta">
              <strong>Custom avatar</strong>
              <span>Your uploaded image — press Save profile to keep it.</span>
            </div>
            <button type="button" class="btn btn--ghost btn--sm" id="pe-custom-clear">Remove</button>
          </div>

          <div class="editor-row">
            <div class="editor-row__text"><strong>Kids profile</strong><span>Limits catalog to TV-Y7, TV-PG and TV-14 titles.</span></div>
            <button type="button" class="switch ${draft.isKids ? "is-on" : ""}" id="pe-kids" role="switch" aria-checked="${draft.isKids}" aria-label="Kids profile"></button>
          </div>

          <div class="editor-row" id="pe-pin-row">
            <div class="editor-row__text"><strong>PIN lock (optional)</strong><span>4 digits. Needed to open this profile and to leave Kids mode. Stored only as a salted hash.</span></div>
            <input class="input" id="pe-pin" type="password" inputmode="numeric" pattern="\\d{4}" maxlength="4" placeholder="${S.hasPin(draft) ? "PIN set" : "No PIN"}" style="width:110px;text-align:center;letter-spacing:.2em" value="" autocomplete="new-password" />
          </div>
          <label class="editor-row" id="pe-pin-clear-wrap" style="display:${S.hasPin(draft) ? "flex" : "none"};cursor:pointer">
            <div class="editor-row__text"><strong>Remove PIN</strong><span>Clears the lock on this profile. Leaving Kids mode will ask you to set a new PIN.</span></div>
            <input type="checkbox" id="pe-pin-clear" style="width:18px;height:18px;accent-color:var(--orange)" />
          </label>
          <div class="modal__error" id="pe-error" role="alert"></div>
        </div>`,
      actions: [
        { label: "Cancel", cls: "btn--ghost" },
        {
          label: editing ? "Save profile" : "Create profile",
          cls: "btn--primary",
          onClick: async ({ root, close }) => {
            const name = (root.querySelector("#pe-name").value || "").trim();
            const err = root.querySelector("#pe-error");
            if (!name) { err.textContent = "Give the profile a name."; return; }
            if (name.length > 24) { err.textContent = "Keep the name under 24 characters."; return; }
            if (S.state.profiles.some((p) => p.id !== draft.id && p.name.toLowerCase() === name.toLowerCase())) {
              err.textContent = "That name is already in use."; return;
            }
            const pinInput = root.querySelector("#pe-pin");
            const pinRaw = (pinInput.value || "").trim();
            const clearPin = Boolean(root.querySelector("#pe-pin-clear") && root.querySelector("#pe-pin-clear").checked);
            if (pinRaw && !/^\d{4}$/.test(pinRaw)) { err.textContent = "PIN must be exactly 4 digits."; return; }
            if (pinRaw && clearPin) { err.textContent = "Type a new PIN or tick Remove PIN, not both."; return; }
            const payload = {
              name,
              avatar: draft.avatar,
              isKids: Boolean(draft.isKids),
              maxAgeRating: draft.isKids ? 13 : null,
            };
            if (pinRaw) {
              // Rust vault mints the salt + SHA-256 digest; plaintext never lands in state.
              const btn = root.querySelector('[data-action-idx="1"]');
              if (btn) btn.disabled = true;
              const rec = await S.pinRecord(pinRaw);
              if (btn) btn.disabled = false;
              if (root.querySelector("#pe-error") !== err) return; // modal closed mid-call
              if (!rec || rec.error || !rec.salt || !rec.hash) { err.textContent = (rec && rec.error) || "Could not hash PIN."; return; }
              payload.pinSalt = rec.salt;
              payload.pinHash = rec.hash;
            } else if (clearPin) {
              payload.pin = null;
            }
            const result = editing ? S.updateProfile(draft.id, payload) : S.createProfile(payload);
            if (!result.ok) { err.textContent = result.error || "Could not save profile."; return; }
            close();
            S.toast(editing ? "Profile updated" : `Profile ${name} created`, "success");
            if (editing && result.profile.id === S.state.activeProfileId) S.rerender();
            else S.renderTopbar(S.currentRouteName || "account");
            if (onDone) onDone(result.profile);
          },
        },
      ],
      onMount: ({ root }) => {
        const preview = root.querySelector("#pe-preview-img");
        const customWrap = root.querySelector("#pe-custom-wrap");
        const customImg = root.querySelector("#pe-custom-img");
        const nameInput = root.querySelector("#pe-name");
        const errBox = root.querySelector("#pe-error");
        const paintAvatar = () => {
          const custom = String(draft.avatar).startsWith("data:image/");
          preview.src = custom ? draft.avatar : draft.avatar;
          preview.hidden = false;
          customWrap.style.display = custom ? "" : "none";
          if (custom) customImg.src = draft.avatar;
          root.querySelectorAll("[data-avatar]").forEach((b) => {
            const on = b.getAttribute("data-avatar") === draft.avatar;
            b.classList.toggle("is-active", on);
            b.setAttribute("aria-checked", String(on));
          });
        };
        const paintMeta = () => {
          root.querySelector("#pe-preview-name").textContent = nameInput.value.trim() || "New profile";
          root.querySelector("#pe-preview-meta").textContent = draft.isKids ? "Kids profile · TV-14 or lower" : "Standard profile";
        };
        const setError = (msg) => { errBox.textContent = msg || ""; };

        root.querySelectorAll("[data-avatar]").forEach((btn) => {
          btn.addEventListener("click", () => {
            draft.avatar = btn.getAttribute("data-avatar");
            setError("");
            paintAvatar();
          });
        });
        nameInput.addEventListener("input", paintMeta);
        root.querySelector("#pe-kids").addEventListener("click", (e) => {
          draft.isKids = !draft.isKids;
          e.currentTarget.classList.toggle("is-on", draft.isKids);
          e.currentTarget.setAttribute("aria-checked", String(draft.isKids));
          paintMeta();
        });
        root.querySelector("#pe-pin").addEventListener("input", (e) => {
          e.target.value = e.target.value.replace(/\D+/g, "").slice(0, 4);
          if (e.target.value) {
            const clear = root.querySelector("#pe-pin-clear");
            if (clear) clear.checked = false;
          }
        });
        const fileInput = root.querySelector("#pe-upload");
        fileInput.addEventListener("change", () => {
          const file = fileInput.files && fileInput.files[0];
          fileInput.value = "";
          if (!file) return;
          setError("");
          readAvatarFile(file, (dataUrl) => {
            draft.avatar = dataUrl;
            paintAvatar();
          }, (message) => setError(message));
        });
        root.querySelector("#pe-custom-clear").addEventListener("click", () => {
          if (!String(draft.avatar).startsWith("data:image/")) return;
          draft.avatar = S.AVATARS[0];
          paintAvatar();
        });
        paintAvatar();
        paintMeta();
        setTimeout(() => nameInput.focus(), 30);
      },
    });
  };

  // ── keyboard shortcuts (global) ──────────────────────────────────────────

  document.addEventListener("keydown", (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (S.isSearchOpen()) S.closeSearch(); else S.openSearch();
      return;
    }
    if (typing) return;
    if (e.key === "/" && !S.isSearchOpen()) { e.preventDefault(); S.openSearch(); }
    if (e.key === "Escape" && S.isSearchOpen()) S.closeSearch();
    if (e.key === "Escape" && S.closeModal) S.closeModal();
  });
})();

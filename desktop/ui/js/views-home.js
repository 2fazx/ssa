/* SSA desktop — Home (hero + shelves) and Browse (filters + grid).
   Home paints instantly from cache, then refreshes with the live AniList
   shelves so every show and every poster comes from the real catalog. */

(() => {
  "use strict";
  const S = window.SSA;
  const { esc, ic } = S;

  function heroPool(live) {
    const pool = live
      ? [...(live.trending || []), ...(live.popular || [])]
      : S.visibleAnime().sort((a, b) => Number(b.popularity || 0) - Number(a.popularity || 0));
    const seen = new Set();
    const out = [];
    for (const a of pool) {
      if (!a || seen.has(a.id) || !S.kidsCanWatch(a)) continue;
      seen.add(a.id);
      out.push(a);
      if (out.length >= 5) break;
    }
    return out;
  }

  function heroSlide(anime, index, tag) {
    const resume = S.watchHref(anime);
    const pct = (() => {
      const p = S.getProgress(anime.id);
      return p && !p.completed && p.durationSec ? Math.round((p.positionSec / p.durationSec) * 100) : 0;
    })();
    const eyebrow = anime.status === "AIRING"
      ? (tag === "trending" ? "Trending now · New episodes weekly" : "Airing now · Simulcast")
      : index === 0 ? "Most popular right now" : tag === "top" ? "Top rated on AniList" : "Featured on SSA";
    const score = Number(anime.ratingAvg || 0);
    const meta = [
      score > 0 ? `<span class="hero__match">${Math.round(score * 10)}% match</span>` : "",
      anime.year ? `<span>${esc(anime.year)}</span>` : "",
      anime.ageRating ? `<span class="badge badge--age">${esc(anime.ageRating)}</span>` : "",
      anime.episodeCount ? `<span>${esc(anime.episodeCount)} episodes</span>` : "",
      anime.formatLabel ? `<span>${esc(anime.formatLabel)}</span>` : "",
      anime.studio ? `<span>${esc(anime.studio)}</span>` : "",
    ].filter(Boolean);
    return `
      <div class="hero__slide ${index === 0 ? "is-active" : ""}" data-hero-slide="${index}" aria-hidden="${index !== 0}">
        <img class="hero__image" src="${esc(anime.banner || anime.thumb)}" alt="${esc(anime.title)} key art" ${index === 0 ? "" : 'loading="lazy"'} />
        <div class="hero__scrim"></div>
        <div class="hero__poster"><img src="${esc(anime.poster)}" alt="" loading="lazy" /></div>
        <div class="hero__content">
          <div class="hero__eyebrow"><span class="hero__pulse"></span>${esc(eyebrow)}</div>
          <h1 class="hero__title">${esc(anime.title)}</h1>
          <div class="hero__meta">${meta.join('<span class="dot"></span>')}</div>
          <p class="hero__synopsis">${esc(anime.synopsis || "")}</p>
          <div class="hero__actions">
            <a class="btn btn--primary btn--lg" href="${resume}">${ic("play")}${pct > 0 ? `Continue · ${pct}%` : "Watch now"}</a>
            <a class="btn btn--glass btn--lg" href="#/series/${esc(anime.slug)}">${ic("info")}More info</a>
            ${S.likeButton(anime, "btn btn--glass btn--lg btn--icon hero__like")}
            <button class="btn btn--glass btn--lg btn--icon" data-hero-list="${anime.id}" aria-label="Toggle watchlist">${ic(S.watchlistStatus(anime.id) ? "check" : "plus")}</button>
          </div>
        </div>
      </div>`;
  }

  function recsFromLikes(liveAll, likedAnime) {
    const genres = new Set();
    for (const a of likedAnime) for (const g of (a.genres || [])) genres.add(g);
    if (!genres.size || !liveAll.length) return [];
    const likedIds = new Set(likedAnime.map((a) => a.id));
    return liveAll
      .filter((a) => !likedIds.has(a.id) && (a.genres || []).some((g) => genres.has(g)))
      .sort((a, b) => {
        const am = (a.genres || []).filter((g) => genres.has(g)).length;
        const bm = (b.genres || []).filter((g) => genres.has(g)).length;
        return bm - am || Number(b.popularity || 0) - Number(a.popularity || 0);
      })
      .slice(0, 16);
  }

  S.renderHome = () => {
    const view = document.getElementById("view");

    const paint = (live) => {
      const slides = heroPool(live);
      const continueRows = S.continueList().filter((row) => row && row.ref && row.ref.anime && row.ref.anime.live).slice(0, 12);
      const backend = live ? "live" : "cache";

      if (!live && !S.live.list().length) {
        view.innerHTML = `
          <div class="home home--loading">
            <div class="hero hero--skeleton"><div class="skeleton skeleton--hero"></div></div>
            <div class="rows rows--skeleton">
              ${[0, 1].map(() => `<div class="skeleton-row"><div class="skeleton skeleton--title"></div><div class="skeleton-cards">${Array.from({ length: 7 }, () => '<div class="skeleton skeleton--card"></div>').join("")}</div></div>`).join("")}
              <p class="home__loading-note">Loading the full anime catalog…</p>
            </div>
          </div>`;
        return;
      }

      // Live shelves win once loaded; otherwise fall back to whatever is cached.
      const trending = live ? live.trending : [];
      const popular = live ? live.popular : [...S.visibleAnime()].sort((a, b) => Number(b.popularity || 0) - Number(a.popularity || 0)).slice(0, 16);
      const seasonList = live ? live.season : [];
      const topRated = live ? live.top : [];
      const upcoming = live ? live.upcoming : [];

      const likedRows = S.likedRows();
      // Only live titles appear on Home; legacy seed rows never resurface here.
      const likedAnime = likedRows.map((r) => r.anime).filter((a) => a && a.live);
      const recs = recsFromLikes(trending.length ? trending : popular, likedAnime);
      const myList = S.watchlistRows().map((w) => S.getAnimeById(w.animeId)).filter((a) => a && a.live);
      const pool = S.visibleAnime();
      const genres = S.C.genres.filter((g) => pool.some((a) => (a.genres || []).includes(g.name)));
      if (seasonList.length || trending.length) {
        for (const a of [...seasonList, ...trending, ...popular]) {
          for (const g of (a.genres || [])) {
            if (!genres.some((x) => x.name === g)) genres.push({ id: g, name: g, slug: S.slugify(g) });
          }
        }
      }

      view.innerHTML = `
        <div class="home">
          ${slides.length ? `
          <section class="hero" id="hero" aria-roledescription="carousel" aria-label="Featured on SSA">
            ${slides.map((a, i) => heroSlide(a, i, (live && (live.trending || []).includes(a)) ? "trending" : "popular")).join("")}
            ${slides.length > 1 ? `
              <button class="hero__arrow hero__arrow--prev" id="hero-prev" aria-label="Previous featured">${ic("chevron-left")}</button>
              <button class="hero__arrow hero__arrow--next" id="hero-next" aria-label="Next featured">${ic("chevron-right")}</button>
              <div class="hero__dots">${slides.map((a, i) => `<button class="hero__dot ${i === 0 ? "is-active" : ""}" data-hero-dot="${i}" aria-label="Show ${esc(a.title)}"></button>`).join("")}</div>` : ""}
            <div class="hero__glow"></div>
          </section>` : ""}

          <div class="rows">
            ${continueRows.length ? S.shelf("Continue watching", "Pick up where you left off", continueRows.map(S.continueCard).join(""), "#/watchlist", "row-continue") : ""}
            ${likedAnime.length ? S.shelf("Liked by you", `${S.profile.name} — ${likedAnime.length} title${likedAnime.length === 1 ? "" : "s"} with a heart`, likedAnime.map((a) => S.card(a)).join(""), "#/watchlist?tab=liked", "row-liked") : ""}
            ${recs.length ? S.shelf("Because you liked", "Picked from genres you hearted", recs.map((a) => S.card(a)).join(""), "#/browse", "row-recs") : ""}
            <div id="foryou-slot"></div>
            ${trending.length ? S.shelf("Trending now", "What the world is watching on AniList this minute", trending.slice(0, 18).map((a, i) => S.card(a, { rank: i < 10 ? i + 1 : 0 })).join(""), "#/browse?sort=trending", "row-trending") : ""}
            ${seasonList.length ? S.shelf(live && live.seasonLabel ? `${live.seasonLabel} season` : "This season", "Fresh simulcasts from Japan", seasonList.slice(0, 18).map((a) => S.card(a)).join(""), "#/browse?sort=season", "row-season") : ""}
            ${myList.length ? S.shelf("My list", `${S.profile.name}'s saved titles`, myList.map((a) => S.card(a)).join(""), "#/watchlist", "row-mylist") : ""}
            ${popular.length ? S.shelf("All-time popular", "The heavy hitters — One Piece, Naruto, Demon Slayer and more", popular.slice(0, 18).map((a) => S.card(a)).join(""), "#/browse?sort=popular", "row-popular") : ""}
            ${topRated.length ? S.shelf("Top rated", "Highest scores across the full catalog", topRated.slice(0, 18).map((a) => S.card(a, { rank: 0 })).join(""), "#/browse?sort=score", "row-top") : ""}
            ${upcoming.length ? S.shelf("Upcoming", "Announced and not yet aired", upcoming.slice(0, 16).map((a) => S.card(a)).join(""), "#/browse?status=UPCOMING", "row-upcoming") : ""}

            <section class="row genre-rail">
              <div class="row__head">
                <div><h2 class="row__title">Browse by genre</h2><p class="row__sub">${genres.length} genres${backend === "live" ? " · full live catalog connected" : ""}</p></div>
                <a class="row__see-all" href="#/browse">See all ${ic("chevron-right")}</a>
              </div>
              <div class="genre-chips">
                ${genres.map((g) => `<a class="chip chip--genre" href="#/browse?genre=${encodeURIComponent(g.name)}">${esc(g.name)}</a>`).join("")}
              </div>
            </section>
          </div>
        </div>`;

      S.bindRows(view);
      S.bindLikes(view);
      paintForYou(view);

      // hero carousel
      if (!slides.length) return;
      let current = 0;
      const slideEls = S.$$("[data-hero-slide]", view);
      const dotEls = S.$$("[data-hero-dot]", view);
      const show = (idx) => {
        current = (idx + slideEls.length) % slideEls.length;
        slideEls.forEach((el, i) => {
          el.classList.toggle("is-active", i === current);
          el.setAttribute("aria-hidden", String(i !== current));
        });
        dotEls.forEach((el, i) => el.classList.toggle("is-active", i === current));
      };
      const startTimer = () => {
        stopTimer();
        if (slideEls.length < 2) return;
        S.heroTimer = setInterval(() => show(current + 1), 7000);
      };
      const stopTimer = () => { if (S.heroTimer) { clearInterval(S.heroTimer); S.heroTimer = null; } };
      const hero = view.querySelector("#hero");
      S.heroCleanup = stopTimer;
      if (hero) {
        const prev = view.querySelector("#hero-prev");
        const next = view.querySelector("#hero-next");
        if (prev) prev.addEventListener("click", () => { show(current - 1); startTimer(); });
        if (next) next.addEventListener("click", () => { show(current + 1); startTimer(); });
        dotEls.forEach((d) => d.addEventListener("click", () => { show(Number(d.getAttribute("data-hero-dot"))); startTimer(); }));
        hero.addEventListener("mouseenter", stopTimer);
        hero.addEventListener("mouseleave", startTimer);
        startTimer();
      }

      view.querySelectorAll("[data-hero-list]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          const anime = S.getAnimeById(btn.getAttribute("data-hero-list"));
          if (!anime) return;
          const next = S.toggleWatchlist(anime.id);
          btn.innerHTML = ic(next ? "check" : "plus");
          S.toast(next ? `${anime.title} added to My list` : `${anime.title} removed from My list`, "success");
          S.renderTopbar("home");
        });
      });
    };

    // "For you" shelf: renderHome asks the Rust engine (taste_engine) to rank
    // the visible catalog against this profile's likes, ratings, watchlist and
    // progress, then swaps the JS fallback shelf out for the natively scored one.
    function paintForYou(view) {
      const slot = view.querySelector("#foryou-slot");
      if (!slot || !S.tasteReport) return;
      const profileId = S.profile ? S.profile.id : "";
      S.tasteReport({ limit: 18 }).then((report) => {
        if (!slot.isConnected || !report || !S.profile || S.profile.id !== profileId) return;
        if (report.coldStart || !Array.isArray(report.recommendations) || !report.recommendations.length) return;
        const cards = [];
        for (const rec of report.recommendations) {
          const anime = S.getAnimeById(rec.id);
          if (!anime || !anime.slug || !S.kidsCanWatch(anime)) continue;
          cards.push(S.card(anime, { why: rec.reason }));
        }
        if (!cards.length) return;
        const fallback = view.querySelector("#row-recs");
        if (fallback) fallback.remove();
        const lead = (report.topGenres || []).slice(0, 2).map((g) => g.name).join(" + ");
        const sub = `Ranked in Rust${lead ? ` · ${lead} lead your taste` : " · matched to your history"}`;
        slot.innerHTML = S.shelf("For you", sub, cards.join(""), "#/browse", "row-foryou");
        S.bindRows(slot);
        S.bindLikes(slot);
      }).catch(() => { /* keep the JS fallback shelf */ });
    }

    paint(null);

    // Pull the live catalog once per render; paint again the moment it lands.
    if (S.live && S.live.home) {
      const routeAtStart = S.currentRouteName || "home";
      S.live.home().then((data) => {
        if ((S.currentRouteName || "home") !== routeAtStart) return;
        if (!document.getElementById("hero") && !S.currentRouteName) return;
        if (!view.querySelector(".home")) return;
        paint({ ...data, ready: true });
      }).catch((err) => {
        console.warn("live home failed", err);
      });
    }
  };

  /** Where "Watch" should land for an anime, honoring history and finishing. */
  S.watchHref = (anime) => {
    if (!anime) return "#/home";
    const prog = S.getProgress(anime.id);
    if (prog) {
      const ref = S.getEpisodeById(prog.episodeId);
      if (ref) {
        if (!prog.completed) return `#/watch/${anime.slug}/${ref.season.number}/${ref.episode.number}`;
        const next = S.nextEpisode(anime, ref.season.number, ref.episode.number);
        if (next) return `#/watch/${anime.slug}/${next.season}/${next.episode.number}`;
      }
    }
    const first = anime.seasons && anime.seasons[0] && anime.seasons[0].episodes[0];
    return first ? `#/watch/${anime.slug}/${first.season}/${first.number}` : `#/series/${anime.slug}`;
  };

  // ── browse ───────────────────────────────────────────────────────────────

  const browse = {
    genres: new Set(),
    status: "ALL",
    sort: "popular",
    query: "",
    limit: 24,
  };

  S.browseState = browse;

  S.applyBrowseQuery = (q) => {
    if (q.genre) { browse.genres = new Set([q.genre]); }
    if (q.status) browse.status = q.status;
    if (q.sort) browse.sort = q.sort;
    if (q.q !== undefined) browse.query = q.q;
    browse.limit = 24;
  };

  const SORTS = [
    { id: "popular", label: "Most popular", anilist: "POPULARITY_DESC" },
    { id: "trending", label: "Trending now", anilist: "TRENDING_DESC" },
    { id: "score", label: "Top rated", anilist: "SCORE_DESC" },
    { id: "newest", label: "Newest", anilist: "START_DATE_DESC" },
    { id: "season", label: "This season", anilist: "POPULARITY_DESC" },
    { id: "title", label: "A to Z", anilist: "TITLE_ROMAJI" },
  ];
  const STATUS_MAP = { AIRING: "RELEASING", FINISHED: "FINISHED", UPCOMING: "NOT_YET_RELEASED" };

  S.renderBrowse = (query = {}) => {
    const view = document.getElementById("view");

    const localPool = S.visibleAnime();
    const genreNames = new Set();
    for (const a of localPool) for (const g of (a.genres || [])) genreNames.add(g);
    const genreList = S.C.genres.filter((g) => genreNames.has(g.name));
    for (const g of genreNames) if (!genreList.some((x) => x.name === g)) genreList.push({ id: g, name: g, slug: S.slugify(g) });

    const liveState = { items: [], hasNext: false, page: 1, loading: false, error: "" };

    const localFiltered = () => {
      const q = browse.query.trim().toLowerCase();
      let list = localPool.filter((a) => {
        if (browse.genres.size && ![...browse.genres].every((g) => (a.genres || []).includes(g))) return false;
        if (browse.status !== "ALL" && a.status !== browse.status) return false;
        if (q && !S.searchAnime(q).some((x) => x.id === a.id) && !(a.title || "").toLowerCase().includes(q)) return false;
        return true;
      });
      const sorters = {
        popular: (a, b) => Number(b.popularity || 0) - Number(a.popularity || 0),
        trending: (a, b) => Number(b.popularity || 0) - Number(a.popularity || 0),
        score: (a, b) => Number(b.ratingAvg || 0) - Number(a.ratingAvg || 0),
        newest: (a, b) => Number(b.year || 0) - Number(a.year || 0),
        season: (a, b) => Number(b.year || 0) - Number(a.year || 0),
        title: (a, b) => String(a.title).localeCompare(String(b.title)),
      };
      list = list.sort(sorters[browse.sort] || sorters.popular);
      return list;
    };

    async function fetchLive(append = false) {
      if (!S.live || liveState.loading) return;
      const genre = [...browse.genres][0] || "";
      liveState.loading = true;
      liveState.error = "";
      if (!append) { liveState.items = []; liveState.page = 1; }
      if (browse.sort === "season") liveState.page = 1;
      paintResults();
      try {
        const params = {
          query: browse.query.trim() || undefined,
          genre: genre || undefined,
          status: STATUS_MAP[browse.status] || undefined,
          sort: (SORTS.find((s) => s.id === browse.sort) || SORTS[0]).anilist,
          page: liveState.page,
        };
        if (browse.sort === "season") {
          const season = currentSeason();
          params.season = season.season;
          params.year = season.year;
        }
        const res = await S.live.search(params);
        let items = res.items || [];
        if (browse.sort === "newest") items = [...items].sort((a, b) => Number(b.year || 0) - Number(a.year || 0));
        const existing = new Set(liveState.items.map((a) => a.id));
        liveState.items = append ? [...liveState.items, ...items.filter((a) => !existing.has(a.id))] : items;
        if (browse.sort === "season") liveState.hasNext = false;
        else liveState.hasNext = Boolean(res.hasNext);
      } catch (err) {
        liveState.error = String(err && err.message ? err.message : err);
      } finally {
        liveState.loading = false;
        paintResults();
      }
    }

    function currentSeason() {
      const now = new Date();
      const m = now.getUTCMonth();
      return { season: m < 3 ? "WINTER" : m < 6 ? "SPRING" : m < 9 ? "SUMMER" : "FALL", year: now.getUTCFullYear() };
    }

    function mergeResults() {
      // Server results already respect query, genre, status and sort.
      const seen = new Set();
      const out = [];
      for (const a of liveState.items) {
        if (!a || seen.has(a.id) || !S.kidsCanWatch(a)) continue;
        seen.add(a.id);
        out.push(a);
      }
      return out;
    }

    const shellHTML = `
      <div class="page">
        <header class="page-head">
          <div class="page-head__eyebrow">Full catalog</div>
          <h1 class="page-title">Browse everything</h1>
          <p class="page-sub">Every anime on AniList, zero ads, no paywall. Filter, search and press play.</p>
        </header>
        <div class="filters">
          <div class="filters__search">
            ${ic("search")}
            <input id="browse-query" type="search" placeholder="Search titles, genres, studios…" value="${esc(browse.query)}" autocomplete="off" />
          </div>
          <select id="browse-status" aria-label="Status">
            ${["ALL", "AIRING", "FINISHED", "UPCOMING"].map((s) => `<option value="${s}" ${browse.status === s ? "selected" : ""}>${s === "ALL" ? "Any status" : s === "AIRING" ? "Airing" : s === "FINISHED" ? "Finished" : "Upcoming"}</option>`).join("")}
          </select>
          <select id="browse-sort" aria-label="Sort by">
            ${SORTS.map((s) => `<option value="${s.id}" ${browse.sort === s.id ? "selected" : ""}>${s.label}</option>`).join("")}
          </select>
          <button id="filters-clear" class="btn btn--ghost btn--sm" type="button">Clear filters</button>
        </div>
        <div class="genre-chips genre-chips--filters">
          ${genreList.map((g) => `<button class="chip chip--genre ${browse.genres.has(g.name) ? "is-active" : ""}" type="button" data-browse-genre="${esc(g.name)}">${esc(g.name)}</button>`).join("")}
        </div>
        <div class="browse-status" id="browse-status-line"></div>
        <div class="browse-grid" id="browse-grid"></div>
        <div class="browse-more" id="browse-more"></div>
      </div>`;

    const paintResults = () => {
      const grid = view.querySelector("#browse-grid");
      const more = view.querySelector("#browse-more");
      const statusLine = view.querySelector("#browse-status-line");
      if (!grid) return;
      const results = mergeResults();
      if (statusLine) {
        const count = results.length;
        statusLine.textContent = liveState.loading
          ? "Loading the full catalog…"
          : `${count}${liveState.hasNext ? "+" : ""} title${count === 1 ? "" : "s"}${[...browse.genres].length ? ` in ${[...browse.genres].join(" + ")}` : ""}${liveState.error ? ` — ${liveState.error}` : ""}`;
      }
      grid.innerHTML = results.length
        ? results.map((a) => S.card(a)).join("")
        : (liveState.loading
          ? Array.from({ length: 12 }, () => '<div class="skeleton skeleton--browse-card"></div>').join("")
          : S.emptyHTML("search", liveState.error ? "Catalog unreachable" : "Nothing matches", liveState.error ? "Check your internet connection and try again." : "Try a different genre or clear the filters.", `<button class="btn btn--glass" type="button" data-clear-filters>Clear filters</button>`));
      S.bindLikes(grid);
      const clearBtn = grid.querySelector("[data-clear-filters]");
      if (clearBtn) clearBtn.addEventListener("click", () => view.querySelector("#filters-clear").click());
      if (more) {
        more.innerHTML = liveState.hasNext
          ? `<button class="btn btn--glass" id="browse-load-more" type="button" ${liveState.loading ? "disabled" : ""}>${liveState.loading ? "Loading…" : "Load more"}</button>`
          : (!liveState.loading && results.length && (browse.query.trim() || browse.genres.size || browse.status !== "ALL"))
            ? `<p class="browse-end">That's everything for this filter${liveState.error ? " (live catalog unreachable right now)" : ""}.</p>`
            : "";
        const btn = more.querySelector("#browse-load-more");
        if (btn) btn.addEventListener("click", () => { liveState.page += 1; fetchLive(true); });
      }
    };

    view.innerHTML = shellHTML;

    const triggerLive = () => {
      liveState.items = [];
      liveState.hasNext = false;
      liveState.page = 1;
      liveState.error = "";
      fetchLive(false);
    };

    view.querySelectorAll("[data-browse-genre]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const g = btn.getAttribute("data-browse-genre");
        if (browse.genres.has(g)) browse.genres.delete(g); else browse.genres = new Set([g]);
        btn.classList.toggle("is-active", browse.genres.has(g));
        view.querySelectorAll("[data-browse-genre]").forEach((b) => b.classList.toggle("is-active", browse.genres.has(b.getAttribute("data-browse-genre"))));
        triggerLive();
      });
    });

    view.querySelector("#browse-status").addEventListener("change", (e) => { browse.status = e.target.value; triggerLive(); });
    view.querySelector("#browse-sort").addEventListener("change", (e) => { browse.sort = e.target.value; triggerLive(); });

    let queryTimer = null;
    const qInput = view.querySelector("#browse-query");
    qInput.addEventListener("input", () => {
      browse.query = qInput.value;
      clearTimeout(queryTimer);
      queryTimer = setTimeout(triggerLive, 260);
    });

    view.querySelector("#filters-clear").addEventListener("click", () => {
      browse.genres.clear(); browse.status = "ALL"; browse.sort = "popular"; browse.query = ""; browse.limit = 24;
      view.querySelectorAll("[data-browse-genre]").forEach((b) => b.classList.remove("is-active"));
      qInput.value = "";
      view.querySelector("#browse-status").value = "ALL";
      view.querySelector("#browse-sort").value = "popular";
      liveState.items = []; liveState.hasNext = false; liveState.error = "";
      fetchLive(false);
    });

    fetchLive(false);
  };
})();

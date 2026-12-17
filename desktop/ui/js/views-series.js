/* SSA desktop — series detail page: seasons, episodes, details, comments,
   related titles. Routing is by exact slug — never by array position. */

(() => {
  "use strict";
  const S = window.SSA;
  const { esc, ic } = S;

  const STATUS_LABELS = { WATCHING: "Watching", PLANNED: "Planned", COMPLETED: "Completed", ON_HOLD: "On hold" };
  const STATUS_ORDER = ["WATCHING", "PLANNED", "COMPLETED", "ON_HOLD"];

  const pageState = new Map(); // slug -> { season, tab }
  const detailRefreshed = new Set();

  function stateFor(slug) {
    if (!pageState.has(slug)) pageState.set(slug, { season: 1, tab: "episodes" });
    return pageState.get(slug);
  }

  function seededComments(anime) {
    const names = ["Kaito", "Mina", "relay_fox", "Hana", "Solaris", "Tomo", "Jules", "quietstorm"];
    const bodies = [
      "That cliffhanger was rude. Next episode cannot come fast enough.",
      "The sound design in this one is doing half the work and I love it.",
      "Rewatching before the new drop — still catches me off guard.",
      "Dub track is surprisingly good. Switching back to sub for the names though.",
      "The background art alone is worth the watch. Paused like four times.",
      "Short arc but it landed every beat. No filler, no wasted scenes.",
    ];
    const seed = anime.id * 7;
    const count = 3 + (anime.id % 2);
    const out = [];
    for (let i = 0; i < count; i += 1) {
      out.push({
        id: `seed-${anime.id}-${i}`,
        name: names[(seed + i * 3) % names.length],
        avatar: S.AVATARS[(seed + i * 2) % S.AVATARS.length],
        body: bodies[(seed + i) % bodies.length],
        at: Date.now() - (i + 1) * (6 + i * 3) * 3600_000 - (anime.id % 24) * 60_000,
        score: 7 + ((seed + i) % 4),
      });
    }
    return out;
  }

  function commentsFor(anime) {
    const key = `comments:${anime.slug}`;
    if (!S.state.prefs[key]) S.state.prefs[key] = seededComments(anime);
    return S.state.prefs[key];
  }

  function episodeRow(anime, season, ep) {
    const prog = S.getProgress(anime.id);
    const isCurrent = prog && Number(prog.episodeId) === ep.id;
    const pct = isCurrent && prog.durationSec ? Math.min(100, Math.round((prog.positionSec / prog.durationSec) * 100)) : 0;
    const modes = S.audioModes(anime);
    return `
      <a class="episode ${isCurrent ? "is-current" : ""}" href="#/watch/${esc(anime.slug)}/${season.number}/${ep.number}" data-episode="${ep.id}">
        <div class="episode__thumb">
          <img src="${esc(ep.thumb)}" alt="${esc(anime.title)} ${esc(S.episodeLabel(season.number, ep.number))} thumbnail" loading="lazy" />
          <div class="episode__play"><span>${ic("play")}</span></div>
        </div>
        <div class="episode__body">
          <div class="episode__num">${esc(S.episodeLabel(season.number, ep.number))}${ep.isFiller ? ' <span class="badge badge--filler">Filler</span>' : ""}</div>
          <div class="episode__title">${esc(ep.title)}</div>
          <div class="episode__blurb">${esc(ep.blurb)}</div>
          <div class="episode__tags">
            ${modes.map((m) => `<span class="badge ${m === "DUB" ? "badge--dub" : "badge--sub"}">${m}</span>`).join("")}
            <span class="badge badge--soft">${esc(S.fmtDur(ep.durationSec))}</span>
            <span class="badge badge--soft">${esc(ep.arc)}</span>
            ${isCurrent && prog.completed ? `<span class="badge badge--done">${ic("check")} Watched</span>` : ""}
          </div>
        </div>
        <div class="episode__side">
          <span>${isCurrent ? (prog.completed ? "Completed" : `Resume · ${S.fmtClock(prog.positionSec)}`) : esc(S.fmtDur(ep.durationSec))}</span>
          <div class="episode__bar"><span style="width:${pct}%"></span></div>
        </div>
      </a>`;
  }

  S.renderSeries = (slug) => {
    const view = document.getElementById("view");
    const anime = S.getAnimeBySlug(slug);

    if (!anime) {
      const liveId = S.live && S.live.idFromSlug(slug);
      if (liveId) {
        view.innerHTML = `<div class="page detail detail--loading"><div class="detail__loading"><div class="skeleton skeleton--detail-hero"></div><p class="home__loading-note">Loading title…</p></div></div>`;
        S.live.ensure(liveId).then(() => {
          if ((location.hash || "").includes(`/series/${slug}`)) S.renderSeries(slug);
        }).catch(() => {
          view.innerHTML = `<div class="page"><div class="not-found">${S.emptyHTML("info", "Title not found", `AniList has no entry for “${slug}”, or the catalog is unreachable right now.`, `<a class="btn btn--primary" href="#/browse">Browse the catalog</a>`)}</div></div>`;
        });
        return;
      }
      view.innerHTML = `<div class="page"><div class="not-found">${S.emptyHTML("info", "Title not found", `Nothing in the catalog matches “${slug}”. It may have moved, or the link is wrong.`, `<a class="btn btn--primary" href="#/browse">Browse the catalog</a>`)}</div></div>`;
      return;
    }
    if (!S.kidsCanWatch(anime)) {
      view.innerHTML = `<div class="page"><div class="not-found">${S.emptyHTML("lock", "Not on this profile", `${anime.title} is rated ${anime.ageRating}. ${S.profile.name} is a kids profile limited to TV-14 and below.`, `<a class="btn btn--primary" href="#/home">Back to home</a>`)}</div></div>`;
      return;
    }

    const ps = stateFor(anime.slug);
    if (!anime.seasons.some((s) => s.number === ps.season)) ps.season = anime.seasons[0]?.number || 1;
    const season = anime.seasons.find((s) => s.number === ps.season) || anime.seasons[0];
    const resumeHref = S.watchHref(anime);
    const listStatus = S.watchlistStatus(anime.id);
    const score = S.getRating(anime.id);
    const modes = S.audioModes(anime);
    const activeAudio = S.resolveAudio(anime, null).mode;
    const related = (() => {
      const recs = (anime.recommendations || []).filter((a) => a && a.id !== anime.id);
      if (recs.length >= 4) return recs.slice(0, 12);
      const pool = S.visibleAnime();
      const byGenre = pool
        .filter((a) => a.id !== anime.id)
        .map((a) => ({ a, overlap: (a.genres || []).filter((g) => (anime.genres || []).includes(g)).length + (a.studio === anime.studio ? 1 : 0) }))
        .filter((x) => x.overlap > 0)
        .sort((x, y) => y.overlap - x.overlap || Number(y.a.popularity || 0) - Number(x.a.popularity || 0))
        .slice(0, 10)
        .map((x) => x.a);
      const seen = new Set();
      return [...recs, ...byGenre].filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true))).slice(0, 12);
    })();
    const prog = S.getProgress(anime.id);
    const comments = commentsFor(anime);

    view.innerHTML = `
      <div class="detail">
        <section class="detail__hero">
          <img class="detail__bg" src="${esc(anime.banner || anime.thumb)}" alt="" />
          <div class="detail__scrim"></div>
          <div class="page detail__inner">
            <div class="detail__poster" style="${S.posterStyle(anime)}"><img src="${esc(anime.poster)}" alt="${esc(anime.title)} poster" /></div>
            <div class="detail__info">
              <div class="detail__crumbs"><a href="#/home">Home</a><span>/</span><a href="#/browse">Browse</a><span>/</span><span>${esc(anime.genres[0])}</span></div>
              <h1 class="detail__title">${esc(anime.title)}</h1>
              ${(anime.altTitles || []).length ? `<div class="detail__alt">${esc((anime.altTitles || []).join(" · "))}</div>` : ""}
              <div class="detail__meta">
                <span class="badge badge--age">${esc(anime.ageRating)}</span>
                <span>${esc(anime.year)}</span><span class="dot"></span>
                <span>${esc(anime.season[0] + anime.season.slice(1).toLowerCase())} ${esc(anime.year)}</span><span class="dot"></span>
                <span>${anime.episodeCount} episodes</span><span class="dot"></span>
                <span>${anime.seasons.length} seasons</span><span class="dot"></span>
                <span class="status-pill status-pill--${anime.status.toLowerCase()}">${esc(anime.status)}</span>
              </div>
              <div class="detail__meta detail__meta--second">
                <span class="hero__match">${Math.round(anime.ratingAvg * 10)}% match</span><span class="dot"></span>
                <span>${esc(anime.studio)}</span><span class="dot"></span>
                <span>${esc(anime.dubbed ? "SUB · DUB available" : "SUB only")}</span>
              </div>
              <p class="detail__synopsis" id="detail-synopsis">${esc(anime.synopsis)}</p>
              <button class="detail__synopsis-more" id="detail-synopsis-more" type="button" hidden>Read more</button>
              <div class="detail__genres">${anime.genres.map((g) => `<a class="chip" href="#/browse?genre=${encodeURIComponent(g)}">${esc(g)}</a>`).join("")}</div>
              <div class="detail__actions">
                <a class="btn btn--primary btn--lg" href="${resumeHref}">${ic("play")}${prog && !prog.completed ? "Continue watching" : prog && prog.completed ? "Watch next episode" : "Watch S1 E1"}</a>
                <button class="btn btn--glass btn--lg" id="detail-list-btn">${ic(listStatus ? "check" : "plus")}${listStatus ? "In my list" : "Add to my list"}</button>
                ${S.likeButton(anime, "btn btn--glass btn--lg like-btn--labeled", true)}
                <div class="audio-toggle" role="group" aria-label="Preferred audio">
                  ${["SUB", "DUB"].map((m) => `<button data-audio-mode="${m}" class="${activeAudio === m ? "is-active" : ""}" ${!modes.includes(m) ? 'disabled title="Dub not ready for this title"' : ""}>${m}</button>`).join("")}
                </div>
              </div>
              <div class="detail__list-row" id="detail-list-row" style="${listStatus ? "" : "display:none"}">
                <span class="muted">List status</span>
                <div class="chip-row">
                  ${STATUS_ORDER.map((st) => `<button class="chip ${listStatus === st ? "is-active" : ""}" data-list-status="${st}">${STATUS_LABELS[st]}</button>`).join("")}
                </div>
              </div>
            </div>
          </div>
        </section>

        <div class="page detail__body">
          <div class="detail__tabs" role="tablist">
            ${[["episodes", "Episodes"], ["details", "Details"], ["comments", `Comments (${comments.length})`]].map(([key, label]) => `<button class="detail__tab ${ps.tab === key ? "is-active" : ""}" data-detail-tab="${key}" role="tab" aria-selected="${ps.tab === key}">${label}</button>`).join("")}
            <div class="detail__rating rating" title="Rate this title">
              <span class="muted">Your rating</span>
              ${[1, 2, 3, 4, 5].map((star) => `<button data-rate="${star}" class="${score >= star * 2 ? "is-on" : ""}" aria-label="Rate ${star} star${star > 1 ? "s" : ""}">${ic("star")}</button>`).join("")}
              <span class="rating__score" id="rating-score">${score ? `${score}/10` : "—"}</span>
            </div>
          </div>

          <section id="detail-panel"></section>
        </div>
      </div>`;

    // top-level action wiring
    S.$$("[data-audio-mode]", view).forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-audio-mode");
        if (!modes.includes(mode)) {
          S.toast("Dub not ready for this episode", "error");
          return;
        }
        S.setPreferredAudio(mode);
        S.$$("[data-audio-mode]", view).forEach((b) => b.classList.toggle("is-active", b === btn));
        S.toast(`${mode} saved as your default audio`, "success");
      });
    });
    const listBtn = view.querySelector("#detail-list-btn");
    listBtn.addEventListener("click", () => {
      const current = S.watchlistStatus(anime.id);
      const next = current ? null : "PLANNED";
      S.setWatchlistStatus(anime.id, next);
      listBtn.innerHTML = `${ic(next ? "check" : "plus")}${next ? "In my list" : "Add to my list"}`;
      view.querySelector("#detail-list-row").style.display = next ? "" : "none";
      S.$$("[data-list-status]", view).forEach((c) => c.classList.toggle("is-active", c.getAttribute("data-list-status") === next));
      S.toast(next ? `${anime.title} added to My list` : `${anime.title} removed from My list`, "success");
    });
    S.$$("[data-list-status]", view).forEach((chip) => {
      chip.addEventListener("click", () => {
        const st = chip.getAttribute("data-list-status");
        S.setWatchlistStatus(anime.id, st);
        S.$$("[data-list-status]", view).forEach((c) => c.classList.toggle("is-active", c === chip));
        S.toast(`Marked as ${STATUS_LABELS[st]}`, "success");
      });
    });
    S.$$("[data-rate]", view).forEach((btn) => {
      btn.addEventListener("click", () => {
        const val = Number(btn.getAttribute("data-rate")) * 2;
        const next = S.getRating(anime.id) === val ? 0 : val;
        S.setRating(anime.id, next);
        S.$$("[data-rate]", view).forEach((b) => b.classList.toggle("is-on", next >= Number(b.getAttribute("data-rate")) * 2));
        view.querySelector("#rating-score").textContent = next ? `${next}/10` : "—";
      });
    });
    S.bindLikes(view);

    // Long AniList synopses clamp to six lines; only offer the toggle when
    // the text actually overflows the clamp.
    const synopsisEl = view.querySelector("#detail-synopsis");
    const synopsisMore = view.querySelector("#detail-synopsis-more");
    if (synopsisEl && synopsisMore) {
      requestAnimationFrame(() => {
        if (synopsisEl.scrollHeight > synopsisEl.clientHeight + 4) synopsisMore.hidden = false;
      });
      synopsisMore.addEventListener("click", () => {
        const open = synopsisEl.classList.toggle("is-open");
        synopsisMore.textContent = open ? "Show less" : "Read more";
      });
    }
    // Live detail brings in recommendations + streaming thumbnails after the
    // cached row has already painted; refresh the page at most once per title.
    if (anime.live && S.live && !detailRefreshed.has(anime.id)) {
      S.live.detail(anime.id).then((full) => {
        if (!full || detailRefreshed.has(anime.id)) return;
        detailRefreshed.add(anime.id);
        if ((location.hash || "").includes(`/series/${slug}`)) S.renderSeries(slug);
      }).catch(() => {});
    }

    const panel = view.querySelector("#detail-panel");
    const drawPanel = () => {
      view.querySelectorAll("[data-detail-tab]").forEach((b) => {
        const on = b.getAttribute("data-detail-tab") === ps.tab;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-selected", String(on));
      });
      if (ps.tab === "episodes") {
        panel.innerHTML = `
          <div class="season-pills" role="tablist" aria-label="Seasons">
            ${anime.seasons.map((s) => `<button class="season-pill ${s.number === ps.season ? "is-active" : ""}" data-season="${s.number}" role="tab" aria-selected="${s.number === ps.season}">
              <strong>Season ${s.number}</strong><span>${esc(s.title)} · ${s.episodes.length} eps</span>
            </button>`).join("")}
          </div>
          <div class="season-head">
            <div>
              <h3>${esc(season.title)}</h3>
              <p>${esc(season.synopsis)}</p>
            </div>
            <span class="muted nowrap">${season.episodes.length} episodes · ${esc(anime.dubbed ? "SUB · DUB where available" : "SUB")}</span>
          </div>
          <div class="episodes">${season.episodes.map((ep) => episodeRow(anime, season, ep)).join("")}</div>`;
        panel.querySelectorAll("[data-season]").forEach((btn) => {
          btn.addEventListener("click", () => { ps.season = Number(btn.getAttribute("data-season")); ps.tab = "episodes"; drawPanel(); });
        });
      } else if (ps.tab === "details") {
        panel.innerHTML = `
          <div class="details-grid">
            <div class="panel glass">
              <h2>About ${esc(anime.title)}</h2>
              <p class="panel__sub">${esc(anime.synopsis)}</p>
              <dl class="fact-list">
                <div><dt>Alt titles</dt><dd>${esc((anime.altTitles || []).join(" · ") || "—")}</dd></div>
                <div><dt>Studio</dt><dd>${esc(anime.studio)}</dd></div>
                <div><dt>Premiere</dt><dd>${esc(anime.season[0] + anime.season.slice(1).toLowerCase())} ${esc(anime.year)}</dd></div>
                <div><dt>Status</dt><dd>${esc(anime.status === "AIRING" ? "Airing — new episodes weekly" : anime.status === "FINISHED" ? "Complete" : "Coming soon")}</dd></div>
                <div><dt>Age rating</dt><dd>${esc(anime.ageRating)}</dd></div>
                <div><dt>Audio</dt><dd>${esc(anime.dubbed ? "Japanese (SUB) · English (DUB where available)" : "Japanese (SUB)")}</dd></div>
                <div><dt>Episodes</dt><dd>${anime.episodeCount} across ${anime.seasons.length} seasons</dd></div>
                <div><dt>Arcs</dt><dd>${anime.arcs.map((arc, i) => `${esc(arc)} (Season ${i + 1})`).join(" · ")}</dd></div>
                <div><dt>Genres</dt><dd>${esc(anime.genres.join(", "))}</dd></div>
              </dl>
            </div>
            <div class="panel glass">
              <h2>Season guide</h2>
              <p class="panel__sub">Episodes, arcs and filler flags at a glance.</p>
              ${anime.seasons.map((s) => `
                <div class="guide-block">
                  <h4>Season ${s.number} — ${esc(s.title)}</h4>
                  <p>${esc(s.synopsis)}</p>
                  <div class="guide-ep"><span>Intro · Credits</span><span>${s.episodes.length} episodes</span></div>
                  <div class="guide-ep"><span>Filler episodes</span><span>${s.episodes.filter((e) => e.isFiller).map((e) => `E${e.number}`).join(", ") || "None"}</span></div>
                  <div class="guide-ep"><span>Dubbed</span><span>${anime.dubbed ? "All episodes" : "Not yet"}</span></div>
                </div>`).join("")}
            </div>
          </div>`;
      } else {
        panel.innerHTML = `
          <div class="comments-panel">
            <form class="comment-form glass" id="comment-form">
              <img src="${esc(S.profile.avatar)}" alt="" class="comment-form__avatar" />
              <div class="comment-form__main">
                <textarea class="comment-input" id="comment-body" rows="2" maxlength="600" placeholder="Say something about ${esc(anime.title)}…"></textarea>
                <div class="comment-form__row">
                  <span class="muted">Posting as ${esc(S.profile.name)} · stored on this PC</span>
                  <button class="btn btn--primary btn--sm" type="submit">${ic("share")}Post comment</button>
                </div>
              </div>
            </form>
            <div class="comments-list" id="comments-list">
              ${comments.map((c) => `
                <article class="comment glass">
                  <img src="${esc(c.avatar)}" alt="" />
                  <div>
                    <div class="comment__head"><strong>${esc(c.name)}</strong><span>${esc(S.timeAgo(c.at))}</span></div>
                    <p>${esc(c.body)}</p>
                  </div>
                </article>`).join("")}
            </div>
          </div>`;
        const form = panel.querySelector("#comment-form");
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          const ta = panel.querySelector("#comment-body");
          const body = ta.value.trim();
          if (!body) { S.toast("Write something first", "error"); return; }
          const list = commentsFor(anime);
          const entry = { id: S.uid("c"), name: S.profile.name, avatar: S.profile.avatar, body, at: Date.now() };
          list.unshift(entry);
          S.save();
          const article = document.createElement("article");
          article.className = "comment glass";
          article.innerHTML = `<img src="${esc(entry.avatar)}" alt="" /><div><div class="comment__head"><strong>${esc(entry.name)}</strong><span>just now</span></div><p>${esc(entry.body)}</p></div>`;
          panel.querySelector("#comments-list").prepend(article);
          ta.value = "";
          const tabBtn = view.querySelector('[data-detail-tab="comments"]');
          if (tabBtn) tabBtn.textContent = `Comments (${list.length})`;
          S.toast("Comment posted", "success");
        });
      }
    };
    view.querySelectorAll("[data-detail-tab]").forEach((b) => b.addEventListener("click", () => { ps.tab = b.getAttribute("data-detail-tab"); drawPanel(); }));
    drawPanel();

    const relatedHost = document.createElement("div");
    relatedHost.className = "detail__related";
    relatedHost.innerHTML = related.length
      ? `<div class="page">${S.shelf("More like this", `Because you're looking at ${anime.title}`, related.map((a) => S.card(a)).join(""))}</div>`
      : "";
    view.querySelector(".detail").appendChild(relatedHost);
    if (related.length) S.bindRows(relatedHost);
  };
})();

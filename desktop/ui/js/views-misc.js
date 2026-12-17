/* SSA desktop — watchlist, schedule, news, notifications, account/settings. */

(() => {
  "use strict";
  const S = window.SSA;
  const { esc, ic } = S;

  const STATUS_LABELS = { WATCHING: "Watching", PLANNED: "Planned", COMPLETED: "Completed", ON_HOLD: "On hold" };
  const STATUS_ORDER = ["ALL", "WATCHING", "PLANNED", "COMPLETED", "ON_HOLD"];
  const listTab = { value: "ALL" };
  const LIKED_TAB = "LIKED";

  // ── watchlist ────────────────────────────────────────────────────────────

  S.renderWatchlist = (query = {}) => {
    const view = document.getElementById("view");
    if (query && query.tab === "liked") listTab.value = LIKED_TAB;
    else if (query && query.tab && STATUS_ORDER.includes(query.tab)) listTab.value = query.tab;
    const draw = () => {
      const rows = S.watchlistRows();
      const liked = S.likedRows();
      const counts = { ALL: rows.length, LIKED: liked.length };
      for (const st of STATUS_ORDER.slice(1)) counts[st] = rows.filter((r) => r.status === st).length;
      const tab = listTab.value;
      const isLiked = tab === LIKED_TAB;
      const filtered = rows
        .filter((r) => tab === "ALL" || r.status === tab)
        .map((r) => ({ row: r, anime: S.getAnimeById(r.animeId) }))
        .filter((x) => x.anime)
        .sort((a, b) => Number(b.row.addedAt || 0) - Number(a.row.addedAt || 0));

      const likedRow = ({ row, anime }) => {
        const prog = S.getProgress(anime.id);
        const pct = prog && prog.durationSec ? Math.min(100, Math.round((prog.positionSec / prog.durationSec) * 100)) : 0;
        return `
          <div class="my-list__row glass">
            <a class="my-list__poster" href="#/series/${esc(anime.slug)}"><img src="${esc(anime.poster)}" alt="${esc(anime.title)}" loading="lazy" /></a>
            <div class="my-list__body">
              <a class="my-list__title" href="#/series/${esc(anime.slug)}">${esc(anime.title)}</a>
              <div class="my-list__meta">${esc(anime.ageRating || "")}${anime.year ? ` · ${esc(anime.year)}` : ""}${anime.episodeCount ? ` · ${anime.episodeCount} eps` : ""}${anime.studio ? ` · ${esc(anime.studio)}` : ""}${Number(anime.ratingAvg || 0) > 0 ? ` · ★ ${Number(anime.ratingAvg).toFixed(1)}` : ""}</div>
              <p class="my-list__syn">${esc(anime.synopsis || "")}</p>
              <div class="my-list__status">
                ${STATUS_ORDER.slice(1).map((st) => `<button class="chip ${S.watchlistStatus(anime.id) === st ? "is-active" : ""}" data-set-status="${st}" data-anime-id="${anime.id}">${STATUS_LABELS[st]}</button>`).join("")}
              </div>
              ${pct > 0 ? `<div class="my-list__progress"><span style="width:${pct}%"></span><small>${prog.completed ? "Completed" : `${pct}% watched`}</small></div>` : ""}
            </div>
            <div class="my-list__actions">
              <a class="btn btn--primary btn--sm" href="${S.watchHref(anime)}">${ic("play")}${prog && !prog.completed ? "Continue" : "Watch"}</a>
              ${isLiked
                ? `<button class="btn btn--glass btn--sm like-btn--labeled is-liked" data-like="${anime.id}" data-like-label type="button">${ic("heart-fill")}<span>Liked</span></button>`
                : `<button class="btn btn--ghost btn--sm" data-remove-list="${anime.id}">${ic("trash")}Remove</button>`}
            </div>
          </div>`;
      };

      const listHtml = isLiked
        ? liked.map((r) => likedRow({ row: r, anime: r.anime })).join("")
        : filtered.map(likedRow).join("");

      view.innerHTML = `
        <div class="page">
          <header class="page-head">
            <div class="page-head__eyebrow">${esc(S.profile.name)}'s library</div>
            <h1 class="page-title">${isLiked ? "Liked" : "My List"}</h1>
            <p class="page-sub">${isLiked ? `Every title ${esc(S.profile.name)} hit the heart on. Likes are saved per profile on this PC.` : "Titles you're watching, planning to watch, or finished. Status is saved per profile on this PC."}</p>
          </header>
          <div class="tabs" role="tablist">
            ${STATUS_ORDER.map((st) => `<button class="tab ${tab === st ? "is-active" : ""}" data-list-tab="${st}" role="tab" aria-selected="${tab === st}">${st === "ALL" ? "My List" : STATUS_LABELS[st]} <span class="tab__count">${counts[st] || 0}</span></button>`).join("")}
            <button class="tab tab--liked ${isLiked ? "is-active" : ""}" data-list-tab="${LIKED_TAB}" role="tab" aria-selected="${isLiked}">${ic("heart-fill")}Liked <span class="tab__count">${counts.LIKED || 0}</span></button>
          </div>
          ${listHtml ? `<div class="my-list">${listHtml}</div>` : (isLiked
            ? S.emptyHTML("heart", "No likes yet", "Tap the heart on any poster, hero banner or series page and it lands here with your other favourites.", `<a class="btn btn--primary" href="#/browse">Find something to love</a>`)
            : S.emptyHTML("plus", tab === "ALL" ? "Your list is empty" : `Nothing marked ${STATUS_LABELS[tab].toLowerCase()}`, "Add titles from any series page or the + button on a hero banner.", `<a class="btn btn--primary" href="#/browse">Find something to watch</a>`))}
        </div>`;

      view.querySelectorAll("[data-list-tab]").forEach((b) => b.addEventListener("click", () => { listTab.value = b.getAttribute("data-list-tab"); draw(); }));
      view.querySelectorAll("[data-set-status]").forEach((b) => b.addEventListener("click", () => {
        S.setWatchlistStatus(Number(b.getAttribute("data-anime-id")), b.getAttribute("data-set-status"));
        S.toast("List status updated", "success");
        draw();
      }));
      view.querySelectorAll("[data-remove-list]").forEach((b) => b.addEventListener("click", () => {
        const id = Number(b.getAttribute("data-remove-list"));
        const anime = S.getAnimeById(id);
        S.setWatchlistStatus(id, null);
        S.toast(`${anime ? anime.title : "Title"} removed from My list`);
        draw();
      }));
      S.bindLikes(view);
      if (isLiked) {
        document.addEventListener("ssa:liked", function onLike(e) {
          document.removeEventListener("ssa:liked", onLike);
          if (e.detail && !e.detail.on) draw();
        });
      }
    };
    draw();
  };

  // ── schedule ─────────────────────────────────────────────────────────────

  const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  function startOfDay(ts) {
    const d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  S.renderSchedule = () => {
    const view = document.getElementById("view");
    let rows = [];
    let loaded = false;
    let failed = "";

    const normalise = (list) => {
      const out = [];
      const seen = new Set();
      for (const row of list) {
        const anime = row.anime;
        if (!anime || !S.kidsCanWatch(anime)) continue;
        const airAt = Number(row.airingAt) * 1000;
        if (!Number.isFinite(airAt) || airAt <= 0) continue;
        const ep = Number(row.episode) || 1;
        const id = Number(anime.id) * 10000 + ep;
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({ id, anime, season: 1, episodeNumber: ep, episodeTitle: `Episode ${ep}`, airAt });
      }
      return out.sort((a, b) => a.airAt - b.airAt);
    };

    const draw = () => {
      if (!loaded) {
        view.innerHTML = `
          <div class="page">
            <header class="page-head"><div class="page-head__eyebrow">Simulcast</div><h1 class="page-title">Schedule</h1><p class="page-sub">Pulling the next seven days of airings from AniList…</p></header>
            <div class="schedule schedule--loading">
              ${WEEKDAYS.map((d) => `<div class="day"><div class="day__head"><span class="day__name">${d}</span></div><div class="day__list"><div class="skeleton skeleton--airing"></div><div class="skeleton skeleton--airing"></div></div></div>`).join("")}
            </div>
          </div>`;
        return;
      }
      if (!rows.length) {
        view.innerHTML = `<div class="page"><header class="page-head"><div class="page-head__eyebrow">Simulcast</div><h1 class="page-title">Schedule</h1></header>${S.emptyHTML("calendar", failed ? "Schedule unreachable" : "Nothing airing this week", failed ? "Check your connection — AniList could not be reached." : "No airing titles matched this profile's rating limit.", `<a class="btn btn--primary" href="#/home">Back to home</a>`)}</div>`;
        return;
      }
      // AniList's airing feed is a rolling window from now, not a calendar
      // week, so the columns start today and run seven days forward.
      const start = new Date(startOfDay(Date.now()));
      const days = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(start);
        d.setDate(d.getDate() + i);
        return d;
      });
      const today = start.getTime();
      const rangeStart = days[0].getTime();
      const rangeEnd = rangeStart + 7 * 86400000;
      const weekRows = rows.filter((r) => r.airAt >= rangeStart && r.airAt < rangeEnd);
      const reminders = new Set(S.state.reminders || []);

      view.innerHTML = `
        <div class="page">
          <header class="page-head page-head--schedule">
            <div>
              <div class="page-head__eyebrow">Simulcast</div>
              <h1 class="page-title">Schedule</h1>
              <p class="page-sub">Every airing across the next seven days, straight from AniList. Set a reminder and it lands in your notifications.</p>
            </div>
            <div class="week-nav">
              <span class="week-nav__label">Next 7 days · ${esc(days[0].toLocaleDateString(undefined, { month: "short", day: "numeric" }))} – ${esc(days[6].toLocaleDateString(undefined, { month: "short", day: "numeric" }))}</span>
            </div>
          </header>
          <div class="schedule">
            ${days.map((d, i) => {
              const dayStart = d.getTime();
              const dayRows = weekRows.filter((r) => r.airAt >= dayStart && r.airAt < dayStart + 86400000).sort((a, b) => a.airAt - b.airAt);
              const isToday = dayStart === today;
              return `
                <div class="day ${isToday ? "is-today" : ""}">
                  <div class="day__head">
                    <span class="day__name">${esc(d.toLocaleDateString(undefined, { weekday: "short" }).toUpperCase())}${isToday ? " · Today" : ""}</span>
                    <span class="day__date">${esc(d.toLocaleDateString(undefined, { month: "short", day: "numeric" }))}</span>
                  </div>
                  <div class="day__list">
                    ${dayRows.length ? dayRows.map((r) => {
                      const on = reminders.has(r.id);
                      const time = new Date(r.airAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
                      return `
                        <div class="airing">
                          <a href="#/series/${esc(r.anime.slug)}" class="airing__poster"><img src="${esc(r.anime.poster)}" alt="" loading="lazy" /></a>
                          <div class="airing__info">
                            <a class="airing__title" href="#/series/${esc(r.anime.slug)}">${esc(r.anime.title)}</a>
                            <div class="airing__ep">Episode ${r.episodeNumber}</div>
                            <div class="airing__time">${esc(time)}</div>
                          </div>
                          <button class="remind-btn ${on ? "is-on" : ""}" data-remind="${r.id}" aria-label="${on ? "Remove reminder" : "Set reminder"}" title="${on ? "Reminder set" : "Remind me"}">${ic(on ? "bell" : "plus")}</button>
                        </div>`;
                    }).join("") : `<div class="day__empty">No airings</div>`}
                  </div>
                </div>`;
            }).join("")}
          </div>
        </div>`;

      view.querySelectorAll("[data-remind]").forEach((btn) => btn.addEventListener("click", () => {
        const id = Number(btn.getAttribute("data-remind"));
        const row = rows.find((r) => r.id === id);
        if (!row) return;
        const set = new Set(S.state.reminders || []);
        if (set.has(id)) {
          set.delete(id);
          S.toast("Reminder removed");
        } else {
          set.add(id);
          S.notify("Reminder set", `${row.anime.title} · Episode ${row.episodeNumber} airs ${new Date(row.airAt).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.`);
          S.toast("Reminder set — check notifications", "success");
        }
        S.state.reminders = [...set];
        S.save();
        draw();
        S.renderTopbar("schedule");
      }));
    };

    draw();

    const task = S.live && S.live.schedule
      ? S.live.schedule()
      : Promise.resolve({ rows: S.C.schedule.map((r) => ({ anime: S.getAnimeById(r.animeId), episode: r.episodeNumber, airingAt: Math.round(r.airAt / 1000) })) });
    task.then((data) => {
      rows = normalise((data && data.rows) || []);
      loaded = true;
      if (S.currentRouteName === "schedule" && document.getElementById("view")) draw();
    }).catch((err) => {
      failed = String(err && err.message ? err.message : err);
      loaded = true;
      if (S.currentRouteName === "schedule") draw();
    });
  };

  // ── news ─────────────────────────────────────────────────────────────────

  S.renderNews = () => {
    const view = document.getElementById("view");
    view.innerHTML = `
      <div class="page">
        <header class="page-head">
          <div class="page-head__eyebrow">SSA Newsroom</div>
          <h1 class="page-title">News</h1>
          <p class="page-sub">Simulcasts, dubs, release dates and catalog updates.</p>
        </header>
        <div class="news-grid">
          ${S.C.news.map((n) => `
            <a class="news-card glass" href="#/news/${esc(n.slug)}">
              <div class="news-card__art"><img src="${esc(n.art)}" alt="" loading="lazy" /></div>
              <div class="news-card__body">
                <div class="news-card__meta"><span class="news-card__tag">${esc(n.tag)}</span><span>${esc(new Date(n.date + "T12:00:00").toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }))}</span></div>
                <h3>${esc(n.title)}</h3>
                <p>${esc(n.excerpt)}</p>
              </div>
            </a>`).join("")}
        </div>
      </div>`;
  };

  S.renderNewsDetail = (slug) => {
    const view = document.getElementById("view");
    const item = S.C.news.find((n) => n.slug === slug);
    if (!item) {
      view.innerHTML = `<div class="page"><div class="not-found">${S.emptyHTML("news", "Article not found", "That news post is not in this build.", `<a class="btn btn--primary" href="#/news">All news</a>`)}</div></div>`;
      return;
    }
    const others = S.C.news.filter((n) => n.slug !== slug);
    view.innerHTML = `
      <div class="page">
        <div class="news-detail">
          <a class="back-link" href="#/news">${ic("arrow-left")}All news</a>
          <div class="news-detail__meta"><span class="news-card__tag">${esc(item.tag)}</span><span>${esc(new Date(item.date + "T12:00:00").toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }))}</span></div>
          <h1 class="page-title">${esc(item.title)}</h1>
          <img class="news-detail__art" src="${esc(item.art)}" alt="" />
          <div class="news-detail__body">
            <p><strong>${esc(item.excerpt)}</strong></p>
            <p>${esc(item.body)}</p>
            <p>Everything on SSA is free to watch, with no ads and no paywall. Subtitles are available on every episode, and titles with a dub ship both audio tracks.</p>
          </div>
          <h2 class="section-title" style="margin-top:38px">More from SSA</h2>
          <div class="news-grid">
            ${others.map((n) => `
              <a class="news-card glass" href="#/news/${esc(n.slug)}">
                <div class="news-card__art"><img src="${esc(n.art)}" alt="" loading="lazy" /></div>
                <div class="news-card__body">
                  <div class="news-card__meta"><span class="news-card__tag">${esc(n.tag)}</span><span>${esc(n.date)}</span></div>
                  <h3>${esc(n.title)}</h3><p>${esc(n.excerpt)}</p>
                </div>
              </a>`).join("")}
          </div>
        </div>
      </div>`;
  };

  // ── notifications ────────────────────────────────────────────────────────

  S.renderNotifications = () => {
    const view = document.getElementById("view");
    const draw = () => {
      const list = S.state.notifications;
      view.innerHTML = `
        <div class="page page--narrow">
          <header class="page-head page-head--row">
            <div>
              <div class="page-head__eyebrow">Inbox</div>
              <h1 class="page-title">Notifications</h1>
              <p class="page-sub">Reminders, new episodes and studio news — stored locally.</p>
            </div>
            <div class="page-head__actions">
              <button class="btn btn--glass btn--sm" id="notif-read">${ic("check")}Mark all read</button>
              <button class="btn btn--ghost btn--sm" id="notif-clear">${ic("trash")}Clear all</button>
            </div>
          </header>
          ${list.length ? `<div class="notif-list">
            ${list.map((n) => `
              <article class="notif glass ${n.read ? "" : "is-unread"}">
                <span class="notif__icon">${ic("bell")}</span>
                <div class="notif__body">
                  <strong>${esc(n.title)}</strong>
                  <p>${esc(n.body)}</p>
                  <small>${esc(S.timeAgo(n.at))}</small>
                </div>
                ${n.read ? "" : `<span class="notif__dot" aria-label="Unread"></span>`}
                <button class="icon-btn" data-del-notif="${esc(n.id)}" aria-label="Delete notification">${ic("close")}</button>
              </article>`).join("")}
          </div>` : S.emptyHTML("bell", "You're all caught up", "New episode alerts and schedule reminders will appear here.")}
        </div>`;
      const read = view.querySelector("#notif-read");
      if (read) read.addEventListener("click", () => { S.state.notifications.forEach((n) => { n.read = true; }); S.save(); draw(); S.renderTopbar("notifications"); });
      const clear = view.querySelector("#notif-clear");
      if (clear) clear.addEventListener("click", () => { S.state.notifications = []; S.save(); draw(); S.renderTopbar("notifications"); });
      view.querySelectorAll("[data-del-notif]").forEach((b) => b.addEventListener("click", () => {
        const id = b.getAttribute("data-del-notif");
        S.state.notifications = S.state.notifications.filter((n) => n.id !== id);
        S.save(); draw(); S.renderTopbar("notifications");
      }));
      // opening the page marks items read after a beat
      if (list.some((n) => !n.read)) {
        setTimeout(() => {
          S.state.notifications.forEach((n) => { n.read = true; });
          S.save();
          S.renderTopbar("notifications");
        }, 1600);
      }
    };
    draw();
  };

  // ── account / settings ───────────────────────────────────────────────────

  const accountUi = { tab: "appearance" };
  const ACCOUNT_TABS = [
    { id: "appearance", label: "Appearance", icon: "palette" },
    { id: "profiles", label: "Profiles", icon: "user" },
    { id: "playback", label: "Playback", icon: "play" },
    { id: "subtitles", label: "Subtitles", icon: "cc" },
    { id: "data", label: "Data & About", icon: "shield" },
  ];

  function themeCardHtml(theme, activeId) {
    const isActive = theme.id === activeId;
    const dark = theme.scheme !== "light";
    const alpha = (a) => Math.min(0.95, Math.max(0.12, a));
    const glowA = theme.glow && theme.glow[0] ? theme.glow[0] : ["#f47521", 0.3];
    const glowB = theme.glow && theme.glow[1] ? theme.glow[1] : ["#8b5cf6", 0.2];
    return `
      <button class="theme-card ${isActive ? "is-active" : ""}" type="button" data-theme-id="${esc(theme.id)}" role="radio" aria-checked="${isActive}" aria-label="${esc(theme.label)} — ${esc(theme.note)}">
        <span class="theme-preview" style="--tp-bg1:${esc(theme.bg[0])};--tp-bg2:${esc(theme.bg[1])};--tp-bg3:${esc(theme.bg[2])};--tp-acc:${esc(theme.accent)};--tp-ga:${esc(glowA[0])};--tp-ga-a:${alpha(glowA[1])};--tp-gb:${esc(glowB[0])};--tp-gb-a:${alpha(glowB[1])};--tp-fg:${dark ? "#f5f5f7" : "#1d1d1f"};--tp-panel:${dark ? "rgba(255,255,255,0.1)" : "rgba(255,255,255,0.72)"};--tp-line:${dark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.08)"};--tp-glass:${theme.glass ? "1" : "0"};">
          <span class="theme-preview__blob theme-preview__blob--a"></span>
          <span class="theme-preview__blob theme-preview__blob--b"></span>
          <span class="theme-preview__topbar"><i></i><i></i><i></i></span>
          <span class="theme-preview__card">
            <span class="theme-preview__thumb"></span>
            <span class="theme-preview__lines"><b></b><b></b></span>
          </span>
          <span class="theme-preview__cta"></span>
        </span>
        <span class="theme-card__meta">
          <strong>${esc(theme.label)}</strong>
          <small>${esc(theme.note || theme.group)}</small>
        </span>
        <span class="theme-card__check" aria-hidden="true">${ic("check")}</span>
      </button>`;
  }

  function backdropSwatch(label, id) {
    return `<button class="mini-chip ${S.getAppearance().backdrop === id ? "is-active" : ""}" type="button" data-backdrop-id="${esc(id)}">${esc(label)}</button>`;
  }

  S.renderAccount = () => {
    const view = document.getElementById("view");
    const st = S.state;

    const setTab = (tab) => {
      accountUi.tab = tab;
      draw();
    };

    // Rust taste engine panel (profiles tab). Everything is escaped; the
    // engine only ever returns numbers, enum-like names and its own recap.
    function paintTasteInsights(view) {
      const host = view.querySelector("#taste-insights");
      if (!host) return;
      if (!S.tasteReport) {
        host.innerHTML = `<div class="taste-insights__empty">Taste insights are computed by the Rust core in the desktop app.</div>`;
        return;
      }
      const profileId = S.profile ? S.profile.id : "";
      S.tasteReport({ limit: 12 }).then((report) => {
        if (!host.isConnected || !report || !S.profile || S.profile.id !== profileId) return;
        const fmtMin = (mins) => (mins >= 60 ? `${(mins / 60).toFixed(1)}h` : `${Math.max(0, Math.round(mins || 0))}m`);
        const genres = Array.isArray(report.topGenres) ? report.topGenres : [];
        const studios = Array.isArray(report.topStudios) ? report.topStudios : [];
        const picks = Array.isArray(report.recommendations) ? report.recommendations.length : 0;
        const chip = (item) => `<span class="taste-chip">${esc(item.name)}<i>${Number(item.weight || 0).toFixed(1)}</i></span>`;
        host.innerHTML = `
          <p class="taste-insights__recap">${esc(report.recap || "")}</p>
          <div class="facts-grid">
            <div><span>Watch time</span><strong>${fmtMin(report.minutesWatched)}</strong></div>
            <div><span>This week</span><strong>${fmtMin(report.minutesThisWeek)}</strong></div>
            <div><span>Episodes</span><strong>${Number(report.episodesCompleted || 0)} done · ${Number(report.episodesStarted || 0)} started</strong></div>
            <div><span>Day streak</span><strong>${Number(report.streakDays || 0)} day${Number(report.streakDays || 0) === 1 ? "" : "s"}</strong></div>
            <div><span>Ratings</span><strong>${Number(report.ratings || 0) ? `${Number(report.ratings)} · avg ${Number(report.avgRating || 0).toFixed(1)}/10` : "—"}</strong></div>
            <div><span>Likes</span><strong>${Number(report.likes || 0)}</strong></div>
          </div>
          ${genres.length ? `<div class="taste-chips"><span class="taste-chips__label">Top genres</span>${genres.map(chip).join("")}</div>` : ""}
          ${studios.length ? `<div class="taste-chips"><span class="taste-chips__label">Top studios</span>${studios.map(chip).join("")}</div>` : ""}
          <div class="taste-insights__hint">${report.coldStart
            ? "Rankings unlock as soon as this profile has a few signals."
            : `${picks} pick${picks === 1 ? "" : "s"} waiting in “For you” on Home, ranked natively.`}</div>`;
      }).catch(() => {
        if (host.isConnected) host.innerHTML = `<div class="taste-insights__empty">Taste insights are unavailable right now.</div>`;
      });
    }

    const draw = () => {
      const p = S.profile;
      const history = S.historyList();
      const minutes = history.reduce((sum, r) => sum + (r.positionSec || 0), 0) / 60;
      const s = st.settings;
      const look = S.getAppearance();
      const dataPath = S.appInfo.state_path || "Browser storage (preview mode)";
      const tab = accountUi.tab;
      const groups = Array.isArray(window.SSA_THEME_GROUPS) && window.SSA_THEME_GROUPS.length
        ? window.SSA_THEME_GROUPS
        : Array.from(new Set((window.SSA_THEMES || []).map((t) => t.group)));
      const themeList = Array.isArray(window.SSA_THEMES) ? window.SSA_THEMES : [];

      const appearancePanel = `
        <section class="settings-panel" role="tabpanel" aria-label="Appearance">
          <div class="settings-section">
            <div class="settings-section__head">
              <div><h3>Theme</h3><p>${themeList.length} looks across solid, glass, gradient and light groups. Applies instantly to every screen.</p></div>
              <span class="settings-pill-count">${esc((S.getTheme(look.theme) || {}).label || look.theme)}</span>
            </div>
            ${groups.map((g) => {
              const items = themeList.filter((t) => t.group === g);
              if (!items.length) return "";
              return `
                <div class="theme-group">
                  <div class="theme-group-label">${esc(g)}</div>
                  <div class="theme-grid" role="radiogroup" aria-label="${esc(g)} themes">
                    ${items.map((t) => themeCardHtml(t, look.theme)).join("")}
                  </div>
                </div>`;
            }).join("")}
          </div>

          <div class="settings-section">
            <div class="settings-section__head">
              <div><h3>Background</h3><p>Layer ambience over the theme. “Flat” removes all motion and clouds.</p></div>
            </div>
            <div class="inline-seg" role="group" aria-label="Backdrop">
              ${S.BACKDROPS.map((id) => backdropSwatch((S.BACKDROP_LABELS && S.BACKDROP_LABELS[id]) || id, id)).join("")}
            </div>
          </div>

          <div class="settings-section">
            <div class="settings-section__head">
              <div><h3>Glow & motion</h3><p>Glow controls the strength of the ambient colour clouds. Motion pauses drift and transitions.</p></div>
            </div>
            <div class="settings-section__row">
              <div class="setting-row__text"><strong>Ambient glow</strong><span>Strength of background colour blobs.</span></div>
              <input type="range" id="app-glow" min="0" max="100" step="1" value="${Math.round(look.glow)}" aria-label="Ambient glow" />
            </div>
            <div class="settings-section__row">
              <div class="setting-row__text"><strong>Motion</strong><span>Drifting blobs, hover lifts and page transitions.</span></div>
              <button class="switch ${look.motion ? "is-on" : ""}" id="app-motion" role="switch" aria-checked="${Boolean(look.motion)}" aria-label="Motion"></button>
            </div>
          </div>
        </section>`;

      const profilesPanel = `
        <section class="settings-panel" role="tabpanel" aria-label="Profiles">
          <div class="settings-section">
            <div class="settings-section__head">
              <div><h3>Profiles</h3><p>Separate lists, history, ratings and preferences. Kids profiles cap the catalog at TV-14.</p></div>
              <span class="settings-pill-count">${st.profiles.length} / ${S.MAX_PROFILES}</span>
            </div>
            <div class="profile-cards">
              ${st.profiles.map((x) => {
                const cur = x.id === p.id;
                return `
                  <div class="profile-card ${cur ? "is-current" : ""}">
                    <div class="profile-card__avatar">
                      <img src="${esc(x.avatar)}" alt="" />
                      ${cur ? `<span class="profile-card__crown" title="Active profile">${ic("check")}</span>` : ""}
                    </div>
                    <strong class="profile-card__name">${esc(x.name)}</strong>
                    <div class="profile-card__meta">${ic(x.isKids ? "lock" : "user")}${x.isKids ? `Kids · up to TV-${x.maxAgeRating || 13}` : "Full catalog"}${S.hasPin(x) ? " · PIN" : ""}</div>
                    <div class="profile-card__dots" aria-hidden="true">
                      ${Array.from({ length: S.MAX_PROFILES }, (_, i) => `<i class="${i < st.profiles.length ? "on" : ""}"></i>`).join("")}
                    </div>
                    <div class="profile-card__actions">
                      ${cur ? "" : `<button class="btn btn--glass btn--sm" data-use-profile="${esc(x.id)}" type="button">Switch</button>`}
                      <button class="btn btn--ghost btn--sm" data-edit-profile="${esc(x.id)}" type="button">${ic("edit")}Edit</button>
                      ${st.profiles.length > 1 && !cur ? `<button class="btn btn--ghost btn--sm" data-del-profile="${esc(x.id)}" type="button" aria-label="Delete ${esc(x.name)}">${ic("trash")}</button>` : ""}
                    </div>
                  </div>`;
              }).join("")}
              ${st.profiles.length < S.MAX_PROFILES ? `
                <button class="profile-card profile-card--add" id="add-profile" type="button">
                  <span class="profile-card__plus">${ic("plus")}</span>
                  <strong>Add profile</strong>
                </button>` : ""}
            </div>
          </div>
          <div class="settings-section">
            <div class="settings-section__head">
              <div><h3>Account summary</h3><p>Local account file: ${esc(S.C.user.email)} · ${esc(S.C.user.role)}</p></div>
            </div>
            <div class="facts-grid">
              <div><span>Active profile</span><strong>${esc(p.name)}</strong></div>
              <div><span>Titles in list</span><strong>${S.watchlistRows().length}</strong></div>
              <div><span>Watch time</span><strong>${minutes >= 60 ? `${(minutes / 60).toFixed(1)}h` : `${Math.round(minutes)}m`}</strong></div>
              <div><span>Preferred audio</span><strong>${esc(st.preferredAudio)}</strong></div>
            </div>
          </div>
          <div class="settings-section">
            <div class="settings-section__head">
              <div><h3>Taste insights</h3><p>Computed by the Rust core (taste_engine) from this profile's likes, ratings, watchlist and history.</p></div>
              <span class="settings-pill-count">Rust engine</span>
            </div>
            <div id="taste-insights" class="taste-insights"><div class="taste-insights__empty">Reading your taste profile…</div></div>
          </div>
        </section>`;

      const playbackPanel = `
        <section class="settings-panel" role="tabpanel" aria-label="Playback">
          <div class="settings-section">
            <div class="settings-section__head">
              <div><h3>Playback defaults</h3><p>Applied the next time an episode opens. You can still switch tracks inside the player.</p></div>
            </div>
            <div class="setting-row">
              <div class="setting-row__text"><strong>Preferred audio</strong><span>SUB is Japanese with subtitles; DUB is English. Dub falls back to SUB when not ready.</span></div>
              <div class="inline-seg">
                ${["SUB", "DUB"].map((m) => `<button type="button" data-pref-audio="${m}" class="${st.preferredAudio === m ? "is-active" : ""}">${m}</button>`).join("")}
              </div>
            </div>
            ${[["autoplayNext", "Autoplay next episode", "Starts the next episode after a 5-second countdown."], ["skipIntro", "Auto-skip intros", "Jumps past the opening when the chapter marker is reached."], ["skipRecap", "Auto-skip recaps", "Jumps past the previously-on recap."], ["notifications", "In-app notifications", "Reminders and news land in your inbox."]].map(([key, title, sub]) => `
              <div class="setting-row">
                <div class="setting-row__text"><strong>${title}</strong><span>${sub}</span></div>
                <button class="switch ${s[key] ? "is-on" : ""}" role="switch" aria-checked="${Boolean(s[key])}" aria-label="${title}" data-toggle="${key}"></button>
              </div>`).join("")}
          </div>
        </section>`;

      const subtitlesPanel = `
        <section class="settings-panel" role="tabpanel" aria-label="Subtitles">
          <div class="settings-section">
            <div class="settings-section__head">
              <div><h3>Subtitles</h3><p>Applied live in the player through cue styling.</p></div>
            </div>
            <div class="setting-row">
              <div class="setting-row__text"><strong>Size</strong><span>Caption text size on screen.</span></div>
              <div class="inline-seg">
                ${Object.keys(S.SUB_SIZES).map((sz) => `<button type="button" class="mini-chip ${s.subSize === sz ? "is-active" : ""}" data-acc-subsize="${sz}">${sz.toUpperCase()}</button>`).join("")}
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-row__text"><strong>Color</strong><span>Caption text color.</span></div>
              <div class="settings-chips">
                ${S.SUB_COLORS.map((c) => `<button type="button" class="swatch ${s.subColor === c ? "is-active" : ""}" data-acc-subcolor="${c}" style="--sw:${c}" aria-label="Caption color ${c}"></button>`).join("")}
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-row__text"><strong>Background</strong><span>Caption box opacity for readability.</span></div>
              <div class="inline-seg">
                ${[0, 35, 60, 85].map((bg) => `<button type="button" class="mini-chip ${Number(s.subBackground) === bg ? "is-active" : ""}" data-acc-subbg="${bg}">${bg === 0 ? "None" : `${bg}%`}</button>`).join("")}
              </div>
            </div>
            <div class="cue-preview" aria-label="Subtitle preview">
              <span style="font-size:${S.SUB_SIZES[s.subSize] * 0.72}px;color:${s.subColor};background:rgba(8,9,12,${Number(s.subBackground) / 100})">The lanterns are lit — let's go.</span>
            </div>
          </div>
        </section>`;

      const dataPanel = `
        <section class="settings-panel" role="tabpanel" aria-label="Data and About">
          <div class="settings-section">
            <div class="settings-section__head">
              <div><h3>Desktop app</h3><p>SSA Desktop is a standalone native app — the live AniList catalog connects straight from the Rust core, and state lives in one JSON file.</p></div>
            </div>
            <div class="facts-grid">
              <div><span>Version</span><strong>${esc(S.C.app.version || "1.0.0")}</strong></div>
              <div><span>Storage</span><strong>${S.storageBackend === "tauri" ? "Native (Tauri)" : "Browser preview"}</strong></div>
              <div><span>Stream relay</span><strong>${S.appInfo.relay_ready ? "Loopback relay active" : "Direct stream (preview)"}</strong></div>
              <div><span>Catalog</span><strong>Every anime via AniList · ${S.live && S.live.list ? S.live.list().length : 0} loaded this session</strong></div>
            </div>
            <div class="storage-box">
              <span class="muted">Save location</span>
              <code>${esc(dataPath)}</code>
              ${S.invoke ? `<button class="btn btn--glass btn--sm" id="reveal-data" type="button">${ic("share")}Open save folder</button>` : ""}
            </div>
          </div>
          <div class="settings-section">
            <div class="settings-section__head">
              <div><h3>Reset</h3><p>Restores seed profiles, history and settings. Cannot be undone.</p></div>
              <button class="btn btn--ghost btn--sm" id="account-reset" type="button">${ic("refresh")}Reset</button>
            </div>
          </div>
        </section>`;

      view.innerHTML = `
        <div class="page">
          <header class="page-head">
            <div class="page-head__eyebrow">Account</div>
            <h1 class="page-title">Settings</h1>
            <p class="page-sub">Everything here is saved on this PC. No account needed, no ads, no paywall.</p>
          </header>
          <div class="settings-tabs" role="tablist" aria-label="Settings sections">
            ${ACCOUNT_TABS.map((t) => `<button class="settings-tab ${tab === t.id ? "is-active" : ""}" type="button" role="tab" aria-selected="${tab === t.id}" data-account-tab="${t.id}">${ic(t.icon)}${t.label}</button>`).join("")}
          </div>
          ${tab === "appearance" ? appearancePanel : ""}
          ${tab === "profiles" ? profilesPanel : ""}
          ${tab === "playback" ? playbackPanel : ""}
          ${tab === "subtitles" ? subtitlesPanel : ""}
          ${tab === "data" ? dataPanel : ""}
        </div>`;

      view.querySelectorAll("[data-account-tab]").forEach((b) => b.addEventListener("click", () => setTab(b.getAttribute("data-account-tab"))));

      // Appearance wiring
      view.querySelectorAll("[data-theme-id]").forEach((b) => b.addEventListener("click", () => {
        S.setTheme(b.getAttribute("data-theme-id"));
        draw();
      }));
      view.querySelectorAll("[data-backdrop-id]").forEach((b) => b.addEventListener("click", () => {
        S.setAppearance({ backdrop: b.getAttribute("data-backdrop-id") });
        draw();
      }));
      const glow = view.querySelector("#app-glow");
      if (glow) {
        glow.addEventListener("input", () => {
          S.setAppearance({ glow: Number(glow.value) });
        });
      }
      const motionBtn = view.querySelector("#app-motion");
      if (motionBtn) motionBtn.addEventListener("click", () => {
        S.setAppearance({ motion: !S.getAppearance().motion });
        draw();
      });

      // Profile wiring
      const addP = view.querySelector("#add-profile");
      if (addP) addP.addEventListener("click", () => S.openProfileEditor(null, draw));
      view.querySelectorAll("[data-edit-profile]").forEach((b) => b.addEventListener("click", () => {
        const prof = st.profiles.find((x) => x.id === b.getAttribute("data-edit-profile"));
        if (prof) S.openProfileEditor(prof, () => { S.applyProfile(); draw(); S.renderTopbar("account"); });
      }));
      view.querySelectorAll("[data-del-profile]").forEach((b) => b.addEventListener("click", () => {
        const id = b.getAttribute("data-del-profile");
        const prof = st.profiles.find((x) => x.id === id);
        if (!prof || id === st.activeProfileId || st.profiles.length <= 1) return;
        S.confirm(`Delete ${prof.name}?`, "History and lists for this profile are removed from this PC.", "Delete profile", () => {
          const res = S.deleteProfile(id);
          if (!res.ok) { S.toast(res.error || "Could not delete profile", "error"); return; }
          draw();
          S.renderTopbar("account");
          S.toast(`${prof.name} deleted`);
        });
      }));
      view.querySelectorAll("[data-use-profile]").forEach((b) => b.addEventListener("click", () => {
        const target = st.profiles.find((x) => x.id === b.getAttribute("data-use-profile"));
        if (!target) return;
        S.requestProfileSwitch(target, () => { draw(); S.renderTopbar("account"); });
      }));

      // Playback wiring
      view.querySelectorAll("[data-pref-audio]").forEach((b) => b.addEventListener("click", () => {
        S.setPreferredAudio(b.getAttribute("data-pref-audio"));
        draw();
      }));
      view.querySelectorAll("[data-toggle]").forEach((b) => b.addEventListener("click", () => {
        const key = b.getAttribute("data-toggle");
        s[key] = !s[key];
        S.save();
        draw();
      }));

      // Subtitles wiring
      view.querySelectorAll("[data-acc-subsize]").forEach((b) => b.addEventListener("click", () => { s.subSize = b.getAttribute("data-acc-subsize"); S.save(); draw(); }));
      view.querySelectorAll("[data-acc-subcolor]").forEach((b) => b.addEventListener("click", () => { s.subColor = b.getAttribute("data-acc-subcolor"); S.save(); draw(); }));
      view.querySelectorAll("[data-acc-subbg]").forEach((b) => b.addEventListener("click", () => { s.subBackground = Number(b.getAttribute("data-acc-subbg")); S.save(); draw(); }));

      // Data wiring
      const reveal = view.querySelector("#reveal-data");
      if (reveal) reveal.addEventListener("click", async () => {
        if (!S.appInfo.state_path) return;
        try { await S.invoke("reveal_path", { path: S.appInfo.state_path }); }
        catch (err) { S.toast("Could not open the save folder", "error"); }
      });
      const reset = view.querySelector("#account-reset");
      if (reset) reset.addEventListener("click", () => {
        S.confirm("Reset desktop data?", "Restores the default profiles, clears history, likes and settings. This cannot be undone.", "Reset everything", async () => {
          await S.resetState();
          S.toast("Desktop data reset", "success");
          draw();
          S.renderTopbar("account");
        });
      });
      if (tab === "profiles") paintTasteInsights(view);
    };
    draw();
  };
})();

/* SSA desktop — watch page: resolves slug + season + episode, mounts the
   player, episode rail, audio toggle and episode details. */

(() => {
  "use strict";
  const S = window.SSA;
  const { esc, ic } = S;

  S.renderWatch = (slug, seasonParam, episodeParam, query = {}) => {
    const view = document.getElementById("view");
    const anime = S.getAnimeBySlug(slug);

    if (!anime) {
      const liveId = S.live && S.live.idFromSlug(slug);
      if (liveId) {
        view.innerHTML = `<div class="page detail detail--loading"><div class="detail__loading"><div class="skeleton skeleton--detail-hero"></div><p class="home__loading-note">Loading title…</p></div></div>`;
        S.live.ensure(liveId).then(() => {
          if ((location.hash || "").includes(`/watch/${slug}`)) S.renderWatch(slug, seasonParam, episodeParam, query);
        }).catch(() => {
          view.innerHTML = `<div class="page"><div class="not-found">${S.emptyHTML("info", "Title not found", `AniList has no entry for “${slug}”, or the catalog is unreachable right now.`, `<a class="btn btn--primary" href="#/browse">Browse the catalog</a>`)}</div></div>`;
        });
        return;
      }
      view.innerHTML = `<div class="page"><div class="not-found">${S.emptyHTML("info", "Title not found", `No series matches “${slug}”. Pick a title from the catalog to start watching.`, `<a class="btn btn--primary" href="#/browse">Browse the catalog</a>`)}</div></div>`;
      return;
    }
    if (!S.kidsCanWatch(anime)) {
      view.innerHTML = `<div class="page"><div class="not-found">${S.emptyHTML("lock", "Not on this profile", `${anime.title} is rated ${anime.ageRating} — above ${S.profile.name}'s kids limit.`, `<a class="btn btn--primary" href="#/home">Back to home</a>`)}</div></div>`;
      return;
    }

    const seasonNumber = Number(seasonParam) || anime.seasons[0].number;
    const episodeNumber = Number(episodeParam) || 1;
    const season = anime.seasons.find((s) => s.number === seasonNumber);
    const episode = season ? season.episodes.find((e) => e.number === episodeNumber) : null;

    if (!season || !episode) {
      view.innerHTML = `<div class="page"><div class="not-found">${S.emptyHTML("info", "Episode not found", `${anime.title} has no season ${seasonNumber}, episode ${episodeNumber}.`, `<a class="btn btn--primary" href="#/series/${esc(anime.slug)}">Back to ${esc(anime.title)}</a>`)}</div></div>`;
      return;
    }

    const modes = S.audioModes(anime);
    const audio = S.resolveAudio(anime, query.audio || null);
    const prev = S.prevEpisode(anime, season.number, episode.number);
    const next = S.nextEpisode(anime, season.number, episode.number);
    const listStatus = S.watchlistStatus(anime.id);
    const totalEps = anime.episodeCount;

    view.innerHTML = `
      <div class="watch">
        <div class="watch__top">
          <a href="#/series/${esc(anime.slug)}">${ic("arrow-left")}${esc(anime.title)}</a>
          <span class="dot"></span>
          <span>${esc(S.episodeLabel(season.number, episode.number))} · ${esc(season.title)}</span>
          <span class="watch__top-spacer"></span>
          <span class="watch__hint">Space play · ← → seek 10s · ↑ ↓ volume · F fullscreen · C captions · N next</span>
        </div>

        <div class="watch__layout">
          <div class="watch__main">
            <div class="player-shell glass-dark" id="player-shell"></div>

            <div class="watch__info">
              <div class="watch__info-head">
                <div>
                  <div class="watch__ep-label">${esc(S.episodeLabel(season.number, episode.number))}${episode.isFiller ? ' <span class="badge badge--filler">Filler</span>' : ""}</div>
                  <h1 class="watch__title">${esc(episode.title)}</h1>
                  <div class="watch__sub">
                    <a href="#/series/${esc(anime.slug)}">${esc(anime.title)}</a> · ${esc(episode.arc)} · ${esc(S.fmtDur(episode.durationSec))} · ${esc(anime.ageRating)}
                  </div>
                </div>
                <div class="watch__nav">
                  ${prev ? `<a class="btn btn--glass btn--sm" href="#/watch/${esc(anime.slug)}/${prev.season}/${prev.episode.number}">${ic("chevron-left")}S${prev.season} E${prev.episode.number}</a>` : ""}
                  ${next ? `<a class="btn btn--glass btn--sm" href="#/watch/${esc(anime.slug)}/${next.season}/${next.episode.number}">S${next.season} E${next.episode.number}${ic("chevron-right")}</a>` : ""}
                </div>
              </div>

              <div class="watch__actions">
                <div class="audio-toggle" role="group" aria-label="Audio track">
                  ${["SUB", "DUB"].map((m) => `<button data-watch-audio="${m}" class="${audio.mode === m ? "is-active" : ""}" ${!modes.includes(m) ? 'disabled title="Dub not ready for this episode"' : ""}>${m === "SUB" ? "SUB · Japanese" : "DUB · English"}</button>`).join("")}
                </div>
                <button class="btn btn--glass btn--sm" id="watch-list-btn">${ic(listStatus ? "check" : "plus")}${listStatus ? "In my list" : "Add to list"}</button>
                ${S.likeButton(anime, "btn btn--glass btn--sm like-btn--labeled", true)}
                <span class="watch__audio-note muted" id="watch-audio-note"></span>
              </div>

              <div class="watch__desc glass">
                <strong>Episode ${episode.number} · ${esc(episode.arc)}</strong>
                ${esc(episode.blurb || "Stream resolves automatically in your preferred audio. Switch SUB / DUB any time above.")}
              </div>

              ${next ? `
              <a class="watch__upnext glass" href="#/watch/${esc(anime.slug)}/${next.season}/${next.episode.number}">
                <img src="${esc(next.episode.thumb)}" alt="" loading="lazy" />
                <div>
                  <small>Up next · ${esc(S.episodeLabel(next.season, next.episode.number))}</small>
                  <strong>${esc(next.episode.title)}</strong>
                  <span>${esc(next.episode.blurb)}</span>
                </div>
                <span class="watch__upnext-play">${ic("play")}</span>
              </a>` : ""}
            </div>
          </div>

          <aside class="watch__rail glass-dark" aria-label="Episodes">
            <div class="watch__rail-head">
              <h2>Episodes</h2>
              <span>${totalEps} total · ${esc(anime.dubbed ? "SUB · DUB where available" : "SUB")}</span>
            </div>
            <div class="watch__rail-seasons">
              ${anime.seasons.map((s) => `<button class="rail-season-btn ${s.number === season.number ? "is-active" : ""}" data-rail-season="${s.number}">Season ${s.number}</button>`).join("")}
            </div>
            <div class="episode-rail" id="episode-rail">
              ${anime.seasons.flatMap((s) => s.episodes.map((ep) => {
                const active = s.number === season.number && ep.number === episode.number;
                const prog = S.getProgress(anime.id);
                const isProg = prog && Number(prog.episodeId) === ep.id;
                const done = isProg && prog.completed;
                return `
                  <a class="rail-ep ${active ? "is-current" : ""}" href="#/watch/${esc(anime.slug)}/${s.number}/${ep.number}" data-rail-season-group="${s.number}" ${s.number === season.number ? "" : "hidden"}>
                    <span class="rail-ep__num">${active ? ic("play") : `E${String(ep.number).padStart(2, "0")}`}</span>
                    <span>
                      <span class="rail-ep__title">${esc(ep.title)}</span>
                      <span class="rail-ep__sub">${esc(S.episodeLabel(s.number, ep.number))} · ${esc(S.fmtDur(ep.durationSec))}${ep.isFiller ? " · Filler" : ""}</span>
                    </span>
                    ${active ? `<span class="rail-ep__dot" aria-label="Now playing"></span>` : done ? `<span class="rail-ep__dur done">${ic("check")}</span>` : `<span class="rail-ep__dur">${esc(S.fmtDur(ep.durationSec))}</span>`}
                  </a>`;
              })).join("")}
            </div>
          </aside>
        </div>
      </div>`;

    // rail season switching
    view.querySelectorAll("[data-rail-season]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const num = Number(btn.getAttribute("data-rail-season"));
        view.querySelectorAll("[data-rail-season]").forEach((b) => b.classList.toggle("is-active", b === btn));
        view.querySelectorAll("[data-rail-season-group]").forEach((row) => {
          row.hidden = Number(row.getAttribute("data-rail-season-group")) !== num;
        });
        view.querySelector("#episode-rail").scrollTop = 0;
      });
    });
    const currentEp = view.querySelector(".rail-ep.is-current");
    if (currentEp) setTimeout(() => currentEp.scrollIntoView({ block: "nearest" }), 30);

    // watchlist button
    S.bindLikes(view);
    const listBtn = view.querySelector("#watch-list-btn");
    listBtn.addEventListener("click", () => {
      const cur = S.watchlistStatus(anime.id);
      const nextSt = cur ? null : "WATCHING";
      S.setWatchlistStatus(anime.id, nextSt);
      listBtn.innerHTML = `${ic(nextSt ? "check" : "plus")}${nextSt ? "In my list" : "Add to list"}`;
      S.toast(nextSt ? `${anime.title} added to My list` : `${anime.title} removed from My list`, "success");
    });

    // audio notes / fallback message
    const note = view.querySelector("#watch-audio-note");
    if (audio.fallback) {
      note.textContent = "Dub not ready for this episode — playing SUB";
      setTimeout(() => S.toast("Dub not ready for this episode", "error"), 300);
    } else if (audio.requested !== "SUB" && !anime.dubbed) {
      note.textContent = "Dub not ready for this episode";
    } else if (S.state.preferredAudio === "DUB" && !anime.dubbed) {
      note.textContent = "Dub not ready for this episode — playing SUB";
    } else {
      note.textContent = audio.mode === "DUB" ? "English dub · saved as your default" : "Japanese audio · subtitled";
    }

    // static audio toggle under the player (kept in sync with the in-player menu)
    const syncAudioButtons = (mode) => {
      view.querySelectorAll("[data-watch-audio]").forEach((b) => b.classList.toggle("is-active", b.getAttribute("data-watch-audio") === mode));
      const n = view.querySelector("#watch-audio-note");
      if (n) n.textContent = mode === "DUB" ? "English dub · saved as your default" : "Japanese audio · subtitled";
    };
    view.querySelectorAll("[data-watch-audio]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-watch-audio");
        if (!modes.includes(mode)) { S.toast("Dub not ready for this episode", "error"); return; }
        if (S.activePlayer && S.activePlayer.getAudio() !== mode) {
          S.playerSwitchAudio(mode);
          syncAudioButtons(mode);
        }
      });
    });

    // mount player
    const shell = view.querySelector("#player-shell");
    if (S.activePlayer) { try { S.activePlayer.destroy(); } catch (_) { /* ignore */ } }
    S.activePlayer = S.createPlayer(shell, {
      anime,
      season,
      episode,
      audioMode: audio.mode,
      onNext: (nextSeason, nextEp) => {
        S.navigate(`/watch/${anime.slug}/${nextSeason}/${nextEp}`);
      },
      onAudioChange: (mode) => syncAudioButtons(mode),
    });

    S.destroyWatch = () => {
      if (S.activePlayer) { try { S.activePlayer.destroy(); } catch (_) { /* ignore */ } S.activePlayer = null; }
    };
  };
})();

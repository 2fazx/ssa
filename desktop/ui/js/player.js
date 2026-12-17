/* SSA desktop — custom HLS player. hls.js when MSE is available, native HLS
   otherwise. Chapters drive skip intro / recap / credits and the next-episode
   countdown. Progress is written back through SSA.saveProgress. */

(() => {
  "use strict";
  const S = window.SSA;
  const { esc, ic, fmtClock } = S;

  function cueStyle(size, color, bgOpacity) {
    const px = S.SUB_SIZES[size] || 21;
    const rgba = `rgba(8, 9, 12, ${Number(bgOpacity) / 100})`;
    return `
      video::cue {
        font-family: "Segoe UI", system-ui, sans-serif;
        font-size: ${px}px;
        font-weight: 600;
        color: ${color};
        background: ${rgba};
        line-height: 1.35;
        text-shadow: 0 1px 3px rgba(0,0,0,.85);
      }`;
  }

  S.createPlayer = (shell, opts) => {
    const { anime, season, episode, audioMode: initialAudio, onNext, onAudioChange } = opts;
    const nextInfo = S.nextEpisode(anime, season.number, episode.number);
    const prevInfo = S.prevEpisode(anime, season.number, episode.number);
    const nextAnime = anime; // same series
    const chapters = Array.isArray(episode.chapters) ? episode.chapters : [];
    const introCh = chapters.find((c) => c.kind === "intro");
    const recapCh = chapters.find((c) => c.kind === "recap");
    const creditsCh = chapters.find((c) => c.kind === "credits");
    const dubbed = S.canDub(anime);
    const settings = () => S.state.settings;

    const resumeProg = S.getProgress(anime.id);
    const resumeAt = resumeProg && Number(resumeProg.episodeId) === episode.id && !resumeProg.completed
      ? Math.max(0, Math.min(resumeProg.positionSec, episode.durationSec - 5))
      : 0;

    let audioMode = S.resolveAudio(anime, initialAudio);
    let hls = null;
    let destroyed = false;
    let ready = false;
    let starting = true;
    let currentLevel = -1;
    let activeSub = "off";
    let settingsOpen = false;
    let idleTimer = null;
    let saveTimer = null;
    let countdownTimer = null;
    let countdownLeft = 0;
    let scrubbing = false;
    let ended = false;
    const autoSkipped = new Set();

    let subtitles = [];

    shell.classList.remove("is-playing", "is-idle");
    shell.tabIndex = 0;
    shell.innerHTML = `
      <video id="ssa-video" playsinline preload="auto" crossorigin="anonymous"></video>
      <div class="player__chrome">
        <div class="player__top">
          <div class="player__now">
            <strong id="pl-title">${esc(anime.title)} · ${esc(episode.title)}</strong>
            <span id="pl-sub">${esc(S.episodeLabel(season.number, episode.number))} · ${esc(episode.arc)}</span>
          </div>
          <div class="player__badges">
            <span class="badge badge--age">${esc(anime.ageRating)}</span>
            <span class="badge badge--sub" id="pl-audio-badge">${esc(audioMode.mode)}</span>
            <span class="badge badge--soft" id="pl-quality-badge">Auto</span>
          </div>
        </div>

        <div class="player__center">
          <div class="player__spinner" id="pl-spinner" role="status" aria-label="Loading stream"></div>
          <button class="player__big-play" id="pl-big-play" aria-label="Play" hidden>${ic("play")}</button>
        </div>

        <div class="player__overlay-host" id="pl-overlay-host">
          <div class="player__skip" id="pl-skip"></div>
          <div class="player__next" id="pl-next" hidden></div>
        </div>

        <div class="player__bottom">
          <div class="player__scrub" id="pl-scrub" role="slider" aria-label="Seek" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" tabindex="0">
            <div class="player__scrub-track">
              <div class="player__scrub-buffer" id="pl-buffer"></div>
              <div class="player__scrub-fill" id="pl-fill"></div>
              <div class="player__scrub-knob" id="pl-knob"></div>
              ${chapters.map((c) => `<span class="player__marker player__marker--${esc(c.kind)}" style="left:${Math.min(100, (c.startSec / episode.durationSec) * 100)}%" title="${esc(c.title)}"></span>`).join("")}
            </div>
          </div>
          <div class="player__controls">
            <button class="icon-btn" id="pl-play" aria-label="Play">${ic("play")}</button>
            <button class="icon-btn" id="pl-back" aria-label="Back 10 seconds" title="Back 10s (←)">${ic("skip-back")}</button>
            <button class="icon-btn" id="pl-fwd" aria-label="Forward 10 seconds" title="Forward 10s (→)">${ic("skip-forward")}</button>
            <span class="player__time" id="pl-time">0:00 / ${esc(fmtClock(episode.durationSec))}</span>
            <span class="player__controls-spacer"></span>
            <div class="player__volume">
              <button class="icon-btn" id="pl-mute" aria-label="Mute">${ic(settings().muted ? "muted" : "volume")}</button>
              <div class="player__volume-slider"><input type="range" id="pl-vol" min="0" max="1" step="0.02" value="${Number(settings().volume)}" aria-label="Volume" /></div>
            </div>
            <button class="icon-btn" id="pl-cc" aria-label="Subtitles" title="Captions (C)">${ic("cc")}</button>
            <button class="icon-btn" id="pl-pip" aria-label="Picture in picture" title="Picture in picture">${ic("pip")}</button>
            <button class="icon-btn" id="pl-settings" aria-label="Settings" title="Settings">${ic("settings")}</button>
            <button class="icon-btn" id="pl-full" aria-label="Fullscreen" title="Fullscreen (F)">${ic("fullscreen")}</button>
          </div>
        </div>
        <div class="player__toast" id="pl-toast" hidden></div>
      </div>
      <div class="player__error" id="pl-error" hidden></div>
      <style id="ssa-cue-style">${cueStyle(settings().subSize, settings().subColor, settings().subBackground)}</style>`;

    const $ = (sel) => shell.querySelector(sel);
    const video = $("#ssa-video");
    const el = {
      shell, video,
      bigPlay: $("#pl-big-play"), spinner: $("#pl-spinner"),
      playBtn: $("#pl-play"), time: $("#pl-time"), fill: $("#pl-fill"), buffer: $("#pl-buffer"), knob: $("#pl-knob"),
      scrub: $("#pl-scrub"), mute: $("#pl-mute"), vol: $("#pl-vol"), cc: $("#pl-cc"), pip: $("#pl-pip"),
      settingsBtn: $("#pl-settings"), full: $("#pl-full"), audioBadge: $("#pl-audio-badge"), qualityBadge: $("#pl-quality-badge"),
      skip: $("#pl-skip"), next: $("#pl-next"), error: $("#pl-error"), toast: $("#pl-toast"),
      settingsHost: null,
      cueStyle: $("#ssa-cue-style"),
    };

    video.volume = S.clamp(Number(settings().volume), 0, 1);
    video.muted = Boolean(settings().muted);

    // ── subtitles (sidecar VTT, styled through ::cue) ─────────────────────

    function applySubtitle() {
      const tracks = video.textTracks;
      for (let i = 0; i < tracks.length; i += 1) {
        const meta = subtitles[i];
        tracks[i].mode = activeSub !== "off" && meta && meta.id === activeSub ? "showing" : "disabled";
      }
      el.cc.classList.toggle("is-on", activeSub !== "off");
    }
    // Replaces the text tracks in place — used once with the seed catalog and
    // again whenever a live stream resolves its own sidecar subtitles.
    function setSubtitles(list) {
      for (const node of Array.from(video.querySelectorAll("track"))) node.remove();
      subtitles = (list || [])
        .map((t, i) => ({
          id: t.id || `trk-${i}`,
          label: t.label || (i === 0 ? "English" : `Track ${i + 1}`),
          lang: t.lang || t.srclang || (/eng/i.test(t.label || "") ? "en" : ""),
          src: t.src || t.url || "",
          isDefault: Boolean(t.isDefault || t.default),
        }))
        .filter((t) => t.src);
      for (const track of subtitles) {
        const t = document.createElement("track");
        t.kind = "subtitles";
        t.label = track.label;
        t.srclang = track.lang;
        t.src = track.src;
        t.id = `track-${track.id}`;
        video.appendChild(t);
      }
      const preferred = subtitles.find((t) => t.isDefault) || subtitles.find((t) => t.id === "en" || t.lang === "en") || subtitles[0];
      activeSub = preferred ? preferred.id : "off";
      applySubtitle();
    }
    setSubtitles(S.C.subtitles || []);
    const refreshCueStyle = () => {
      const s = settings();
      el.cueStyle.textContent = cueStyle(s.subSize, s.subColor, s.subBackground);
    };
    S.applySubtitleStyle = refreshCueStyle;

    // ── stream load ───────────────────────────────────────────────────────

    function streamUrl() {
      const base = S.streamUrlFor(anime, audioMode.mode);
      const sep = base.includes("?") ? "&" : "?";
      return `${base}${sep}audio=${encodeURIComponent(audioMode.mode)}&ep=${episode.id}`;
    }

    function destroyHls() {
      if (hls) { try { hls.destroy(); } catch (_) { /* ignore */ } hls = null; }
    }

    let liveToken = 0;

    function loadStream(preserveTime = 0, wasPlaying = false) {
      destroyHls();
      ready = false;
      starting = true;
      ended = false;
      el.spinner.hidden = false;
      el.bigPlay.hidden = true;
      el.error.hidden = true;
      if (anime.live) { loadLiveStream(preserveTime, wasPlaying); return; }
      startPlaybackUrl(streamUrl(), preserveTime, wasPlaying);
    }

    // Live titles resolve through the Rust bridge (AniList id → Miruro →
    // relay-scrubbed HLS). The returned URL already points at the local relay
    // with its token.
    async function loadLiveStream(preserveTime, wasPlaying) {
      const token = ++liveToken;
      try {
        const resolved = await S.live.resolveStream(anime, episode.number, audioMode.mode);
        if (destroyed || token !== liveToken) return;
        if (String(resolved.mode).toUpperCase() !== audioMode.mode) {
          audioMode = { mode: "SUB", requested: audioMode.mode, fallback: true };
          showToast("Dub not ready for this episode — playing SUB");
          if (el.audioBadge) el.audioBadge.textContent = "SUB";
          if (onAudioChange) onAudioChange("SUB");
        }
        anime.streamUrl = resolved.file;
        // Live sidecar subtitles ship from the provider's subtitle CDN, which
        // wants the same per-server Referer/Origin pair — route them through
        // the token relay.
        const relayParams = (referer, origin) => `${referer ? `&r=${encodeURIComponent(referer)}` : ""}${origin ? `&o=${encodeURIComponent(origin)}` : ""}`;
        const relayed = (resolved.tracks || []).map((t, i) => ({
          id: `live-${i}`,
          label: t.label,
          lang: /eng/i.test(t.label) ? "en" : "",
          isDefault: t.default || i === 0,
          src: resolved.proxy && resolved.proxyToken
            ? `${resolved.proxy}/hls?u=${encodeURIComponent(t.url)}&t=${encodeURIComponent(resolved.proxyToken)}${relayParams(t.referer, t.origin)}`
            : t.url,
        }));
        setSubtitles(relayed);
        startPlaybackUrl(resolved.file, preserveTime, wasPlaying);
      } catch (err) {
        if (destroyed || token !== liveToken) return;
        const detail = String(err && err.message ? err.message : err);
        showError("Couldn't resolve a stream for this episode.", `${detail} Try another episode, or retry in a moment.`);
      }
    }

    function startPlaybackUrl(url, preserveTime, wasPlaying) {
      const Hls = window.Hls;
      let netRetries = 0;
      let mediaRetries = 0;
      if (Hls && Hls.isSupported()) {
        hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          backBufferLength: 60,
          maxBufferLength: 40,
          maxMaxBufferLength: 90,
          startPosition: preserveTime > 0 ? preserveTime : -1,
          capLevelToPlayerSize: true,
          manifestLoadingMaxRetry: 4,
          levelLoadingMaxRetry: 4,
          fragLoadingMaxRetry: 4,
        });
        hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
          if (destroyed) return;
          netRetries = 0;
          mediaRetries = 0;
          ready = true;
          starting = false;
          el.spinner.hidden = true;
          applyQualityLabel();
          if (preserveTime > 0) video.currentTime = preserveTime;
          if (wasPlaying) video.play().catch(() => {});
        });
        hls.on(Hls.Events.LEVEL_SWITCHED, () => applyQualityLabel());
        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (destroyed || !data || !data.fatal) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR && netRetries < 3) {
            netRetries += 1;
            showToast("Stream hiccup — reconnecting…");
            hls.startLoad();
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 2) {
            mediaRetries += 1;
            showToast("Recovering playback…");
            hls.recoverMediaError();
          } else {
            showError("The stream could not be loaded.", "Check your connection and press retry. If it keeps failing, the source may still be uploading this episode.");
          }
        });
        hls.loadSource(url);
        hls.attachMedia(video);
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = url;
        video.addEventListener("loadedmetadata", function once() {
          video.removeEventListener("loadedmetadata", once);
          ready = true;
          starting = false;
          el.spinner.hidden = true;
          if (preserveTime > 0) video.currentTime = preserveTime;
          if (wasPlaying) video.play().catch(() => {});
        });
      } else {
        showError("HLS playback is not supported here.", "WebView2 should provide MSE. Update Windows WebView2 Runtime and restart SSA.");
      }
    }

    function applyQualityLabel() {
      if (!hls || currentLevel === -1) { el.qualityBadge.textContent = "Auto"; return; }
      const lvl = hls.levels && hls.levels[currentLevel];
      el.qualityBadge.textContent = lvl && lvl.height ? `${lvl.height}p` : "Auto";
    }

    function showError(title, text) {
      el.spinner.hidden = true;
      ready = false;
      starting = false;
      el.error.hidden = false;
      el.error.innerHTML = `
        <div>
          <strong>${esc(title)}</strong>
          <p>${esc(text)}</p>
          <button class="btn btn--primary" id="pl-retry">${ic("refresh")}Retry stream</button>
        </div>`;
      const retry = el.error.querySelector("#pl-retry");
      if (retry) retry.addEventListener("click", () => {
        el.error.hidden = true;
        if (anime.live && S.live) S.live.clearStreamCache();
        loadStream(video.currentTime || 0, true);
      });
    }

    // ── toast inside player ───────────────────────────────────────────────

    let toastTimer = null;
    function showToast(text) {
      if (!el.toast) return;
      el.toast.hidden = false;
      el.toast.textContent = text;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { if (el.toast) el.toast.hidden = true; }, 1800);
    }

    // ── play / pause ──────────────────────────────────────────────────────

    function setPlayIcon() {
      const paused = video.paused || video.ended;
      el.playBtn.innerHTML = ic(paused ? "play" : "pause");
      el.playBtn.setAttribute("aria-label", paused ? "Play" : "Pause");
      shell.classList.toggle("is-playing", !paused);
      el.bigPlay.hidden = !paused || starting || Boolean(el.error && !el.error.hidden);
    }

    function togglePlay() {
      if (el.error && !el.error.hidden) return;
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    }

    video.addEventListener("play", () => { setPlayIcon(); clearNext(); });
    video.addEventListener("pause", () => { setPlayIcon(); persist(); });
    video.addEventListener("playing", () => { el.spinner.hidden = true; setPlayIcon(); });
    video.addEventListener("waiting", () => { if (!ended) el.spinner.hidden = false; });
    video.addEventListener("canplay", () => { el.spinner.hidden = true; });
    video.addEventListener("loadedmetadata", () => {
      if (resumeAt > 0 && Math.abs(video.currentTime - resumeAt) > 2) {
        try { video.currentTime = resumeAt; } catch (_) { /* ignore */ }
      }
    });
    video.addEventListener("timeupdate", () => { if (!scrubbing) renderTime(); updateSkipUI(); });
    video.addEventListener("progress", renderBuffer);
    video.addEventListener("ended", onEnded);

    // ── progress persistence ──────────────────────────────────────────────

    function persist() {
      if (destroyed) return;
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : episode.durationSec;
      if (!Number.isFinite(video.currentTime)) return;
      if (video.currentTime < 1) return;
      S.saveProgress(anime.id, episode.id, video.currentTime, dur);
    }
    function startSaveLoop() {
      clearInterval(saveTimer);
      saveTimer = setInterval(() => { if (!video.paused && !video.ended) persist(); }, 5000);
    }

    // ── time / scrub ──────────────────────────────────────────────────────

    function effectiveDuration() {
      return Number.isFinite(video.duration) && video.duration > 0 ? video.duration : episode.durationSec;
    }

    function renderTime() {
      const cur = video.currentTime || 0;
      const dur = effectiveDuration();
      const pct = S.clamp((cur / dur) * 100, 0, 100);
      el.fill.style.width = `${pct}%`;
      el.knob.style.left = `${pct}%`;
      const buffered = video.buffered;
      let bufEnd = 0;
      for (let i = 0; i < buffered.length; i += 1) {
        if (buffered.start(i) <= cur + 0.5) bufEnd = Math.max(bufEnd, buffered.end(i));
      }
      el.buffer.style.width = `${S.clamp((bufEnd / dur) * 100, 0, 100)}%`;
      el.time.textContent = `${fmtClock(cur)} / ${fmtClock(dur)}`;
      el.scrub.setAttribute("aria-valuenow", String(Math.round(pct)));
      el.scrub.setAttribute("aria-valuetext", `${fmtClock(cur)} of ${fmtClock(dur)}`);
    }
    function renderBuffer() {
      if (!video.duration) return;
      renderTime();
    }
    function seekTo(sec) {
      const dur = effectiveDuration();
      video.currentTime = S.clamp(sec, 0, Math.max(0, dur - 0.2));
      renderTime();
    }
    function scrubFromEvent(e) {
      const rect = el.scrub.getBoundingClientRect();
      const ratio = S.clamp((e.clientX - rect.left) / rect.width, 0, 1);
      seekTo(ratio * effectiveDuration());
    }
    el.scrub.addEventListener("pointerdown", (e) => {
      scrubbing = true;
      el.scrub.setPointerCapture(e.pointerId);
      scrubFromEvent(e);
    });
    el.scrub.addEventListener("pointermove", (e) => { if (scrubbing) scrubFromEvent(e); });
    el.scrub.addEventListener("pointerup", (e) => { if (scrubbing) { scrubbing = false; scrubFromEvent(e); persist(); } });
    el.scrub.addEventListener("pointercancel", () => { scrubbing = false; });
    el.scrub.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); seekTo(video.currentTime - 5); }
      if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); seekTo(video.currentTime + 5); }
    });

    // ── chapters: skip chips + auto skip intro/recap ──────────────────────

    function chapterAt(t) {
      return chapters.find((c) => t >= c.startSec && t < c.endSec) || null;
    }

    function updateSkipUI() {
      if (!ready || ended) { el.skip.innerHTML = ""; return; }
      const t = video.currentTime;
      const ch = chapterAt(t);
      let html = "";
      if (ch && ch.kind === "recap" && t < ch.endSec - 1) {
        html += `<button class="skip-chip" data-skip="${ch.endSec}">${ic("skip-forward")}Skip recap</button>`;
        if (settings().skipRecap && !autoSkipped.has(`recap:${ch.startSec}`)) {
          autoSkipped.add(`recap:${ch.startSec}`);
          seekTo(ch.endSec);
          showToast("Skipped recap");
        }
      } else if (ch && ch.kind === "intro" && t < ch.endSec - 1) {
        html += `<button class="skip-chip" data-skip="${ch.endSec}">${ic("skip-forward")}Skip intro</button>`;
        if (settings().skipIntro && !autoSkipped.has(`intro:${ch.startSec}`)) {
          autoSkipped.add(`intro:${ch.startSec}`);
          seekTo(ch.endSec);
          showToast("Skipped intro");
        }
      } else if (ch && ch.kind === "credits" && t < ch.endSec - 1) {
        if (nextInfo) html += `<button class="skip-chip" data-skip-credits>${ic("skip-forward")}Skip to next episode</button>`;
      }
      if (el.skip.innerHTML !== html) {
        el.skip.innerHTML = html;
        el.skip.querySelectorAll("[data-skip]").forEach((b) => b.addEventListener("click", () => {
          const end = Number(b.getAttribute("data-skip"));
          if (ch) autoSkipped.add(`${ch.kind}:${ch.startSec}`);
          seekTo(end);
        }));
        const sc = el.skip.querySelector("[data-skip-credits]");
        if (sc) sc.addEventListener("click", () => goNext(true));
      }
    }

    // ── next episode countdown ────────────────────────────────────────────

    function clearNext() {
      if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
      if (el.next) { el.next.hidden = true; el.next.innerHTML = ""; }
    }

    function onEnded() {
      ended = true;
      persist();
      S.saveProgress(anime.id, episode.id, episode.durationSec, episode.durationSec);
      setPlayIcon();
      el.skip.innerHTML = "";
      if (!nextInfo) {
        shell.classList.remove("is-idle");
        el.next.hidden = false;
        el.next.innerHTML = `
          <small>Season finale</small>
          <strong>You finished ${esc(anime.title)} — ${esc(S.episodeLabel(season.number, episode.number))}.</strong>
          <div class="player__next-actions">
            <button class="btn btn--primary btn--sm" id="pl-replay">${ic("refresh")}Replay episode</button>
            <a class="btn btn--glass btn--sm" href="#/series/${esc(anime.slug)}">Series page</a>
          </div>`;
        el.next.querySelector("#pl-replay").addEventListener("click", () => { video.currentTime = 0; video.play().catch(() => {}); });
        return;
      }
      showNextCard();
    }

    function showNextCard() {
      const auto = Boolean(settings().autoplayNext);
      countdownLeft = 5;
      shell.classList.remove("is-idle");
      el.next.hidden = false;
      el.next.innerHTML = `
        <small>${auto ? `Up next in <span id="pl-countdown">${countdownLeft}</span>s` : "Up next"}</small>
        <strong>${esc(S.episodeLabel(nextInfo.season, nextInfo.episode.number))} · ${esc(nextInfo.episode.title)}</strong>
        <div class="player__next-actions">
          <button class="btn btn--primary btn--sm" id="pl-next-play">${ic("play")}Play now</button>
          <button class="btn btn--ghost btn--sm" id="pl-next-cancel">Cancel</button>
        </div>`;
      el.next.querySelector("#pl-next-play").addEventListener("click", () => goNext(true));
      el.next.querySelector("#pl-next-cancel").addEventListener("click", () => { clearNext(); S.state.settings.autoplayNext = false; });
      if (!auto) return;
      clearInterval(countdownTimer);
      countdownTimer = setInterval(() => {
        countdownLeft -= 1;
        const span = el.next.querySelector("#pl-countdown");
        if (span) span.textContent = String(Math.max(0, countdownLeft));
        if (countdownLeft <= 0) { clearNext(); goNext(true); }
      }, 1000);
    }

    function goNext(auto) {
      if (!nextInfo) return;
      clearNext();
      if (auto) showToast("Loading next episode…");
      if (typeof onNext === "function") onNext(nextInfo.season.number, nextInfo.episode.number);
      else S.navigate(`/watch/${anime.slug}/${nextInfo.season.number}/${nextInfo.episode.number}`);
    }

    // prefetch the next episode's manifest while this one plays
    S.prefetchStream(nextAnime);

    // ── controls wiring ───────────────────────────────────────────────────

    el.playBtn.addEventListener("click", togglePlay);
    el.bigPlay.addEventListener("click", togglePlay);
    video.addEventListener("click", togglePlay);
    video.addEventListener("dblclick", toggleFullscreen);
    shell.querySelector("#pl-back").addEventListener("click", () => seekTo(video.currentTime - 10));
    shell.querySelector("#pl-fwd").addEventListener("click", () => seekTo(video.currentTime + 10));

    el.mute.addEventListener("click", () => {
      video.muted = !video.muted;
      S.state.settings.muted = video.muted;
      S.save();
      updateVolumeUI();
    });
    el.vol.addEventListener("input", () => {
      const v = Number(el.vol.value);
      video.volume = v;
      video.muted = v === 0;
      S.state.settings.volume = v;
      S.state.settings.muted = video.muted;
      S.save();
      updateVolumeUI();
    });
    function updateVolumeUI() {
      el.mute.innerHTML = ic(video.muted || video.volume === 0 ? "muted" : "volume");
      el.vol.value = String(video.muted ? 0 : video.volume);
    }
    updateVolumeUI();

    el.cc.addEventListener("click", () => {
      if (!subtitles.length) { showToast("No subtitles for this title"); return; }
      if (activeSub === "off") activeSub = subtitles.find((t) => t.isDefault)?.id || subtitles[0].id;
      else activeSub = "off";
      applySubtitle();
      showToast(activeSub === "off" ? "Subtitles off" : `Subtitles: ${subtitles.find((t) => t.id === activeSub)?.label || activeSub}`);
    });

    el.pip.addEventListener("click", async () => {
      try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else if (document.pictureInPictureEnabled) await video.requestPictureInPicture();
        else showToast("Picture in picture is not available");
      } catch (_) { showToast("Picture in picture is not available"); }
    });

    el.full.addEventListener("click", toggleFullscreen);
    function toggleFullscreen() {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else if (shell.requestFullscreen) shell.requestFullscreen().catch(() => {});
      else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
    }
    document.addEventListener("fullscreenchange", onFsChange);
    function onFsChange() {
      const fs = document.fullscreenElement === shell;
      el.full.innerHTML = ic(fs ? "compress" : "fullscreen");
      el.full.setAttribute("aria-label", fs ? "Exit fullscreen" : "Fullscreen");
    }

    // ── settings panel ────────────────────────────────────────────────────

    function settingsHTML() {
      const s = settings();
      const modes = S.audioModes(anime);
      const levels = hls && hls.levels ? hls.levels : [];
      const qualityOptions = [{ idx: -1, label: "Auto" }, ...levels.map((l, i) => ({ idx: i, label: `${l.height || Math.round(l.bitrate / 1000)}p${l.height ? "" : " (bitrate)"}` }))];
      return `
        <div class="player__settings" id="pl-settings-panel" role="dialog" aria-label="Playback settings">
          <h4>Audio</h4>
          ${["SUB", "DUB"].map((m) => `<button class="settings-row ${audioMode.mode === m ? "is-active" : ""}" data-set-audio="${m}" ${!modes.includes(m) ? "disabled" : ""}>
            <span>${m === "SUB" ? "Japanese · Subtitled" : "English · Dubbed"}${!modes.includes(m) ? " (dub not ready)" : ""}</span>${audioMode.mode === m ? ic("check") : ""}
          </button>`).join("")}
          <h4>Speed</h4>
          <div class="settings-chips">
            ${S.SPEEDS.map((sp) => `<button class="mini-chip ${Math.abs(video.playbackRate - sp) < 0.01 ? "is-active" : ""}" data-set-speed="${sp}">${sp}×</button>`).join("")}
          </div>
          <h4>Quality</h4>
          <div class="settings-chips">
            ${qualityOptions.length > 1 ? qualityOptions.map((q) => `<button class="mini-chip ${currentLevel === q.idx ? "is-active" : ""}" data-set-quality="${q.idx}">${esc(q.label)}</button>`).join("") : `<span class="muted">Auto (adaptive)</span>`}
          </div>
          <h4>Subtitles</h4>
          <div class="settings-chips">
            <button class="mini-chip ${activeSub === "off" ? "is-active" : ""}" data-set-sub="off">Off</button>
            ${subtitles.map((t) => `<button class="mini-chip ${activeSub === t.id ? "is-active" : ""}" data-set-sub="${esc(t.id)}">${esc(t.label)}</button>`).join("")}
          </div>
          <h4>Subtitle size</h4>
          <div class="settings-chips">
            ${Object.keys(S.SUB_SIZES).map((sz) => `<button class="mini-chip ${s.subSize === sz ? "is-active" : ""}" data-set-subsize="${sz}">${sz.toUpperCase()}</button>`).join("")}
          </div>
          <h4>Subtitle color</h4>
          <div class="settings-chips">
            ${S.SUB_COLORS.map((c) => `<button class="swatch ${s.subColor === c ? "is-active" : ""}" data-set-subcolor="${c}" style="--sw:${c}" aria-label="Subtitle color ${c}"></button>`).join("")}
          </div>
          <h4>Subtitle background</h4>
          <div class="settings-chips">
            ${[0, 35, 60, 85].map((bg) => `<button class="mini-chip ${Number(s.subBackground) === bg ? "is-active" : ""}" data-set-subbg="${bg}">${bg === 0 ? "None" : `${bg}%`}</button>`).join("")}
          </div>
          <h4>Playback</h4>
          <button class="settings-row ${s.autoplayNext ? "is-active" : ""}" data-toggle-setting="autoplayNext"><span>Autoplay next episode</span>${ic(s.autoplayNext ? "check" : "plus")}</button>
          <button class="settings-row ${s.skipIntro ? "is-active" : ""}" data-toggle-setting="skipIntro"><span>Auto-skip intro</span>${ic(s.skipIntro ? "check" : "plus")}</button>
          <button class="settings-row ${s.skipRecap ? "is-active" : ""}" data-toggle-setting="skipRecap"><span>Auto-skip recap</span>${ic(s.skipRecap ? "check" : "plus")}</button>
        </div>`;
    }

    function closeSettings() {
      settingsOpen = false;
      if (el.settingsHost) { el.settingsHost.remove(); el.settingsHost = null; }
    }

    function openSettings() {
      closeSettings();
      settingsOpen = true;
      el.settingsHost = document.createElement("div");
      el.settingsHost.innerHTML = settingsHTML();
      shell.appendChild(el.settingsHost);
      const panel = el.settingsHost.querySelector("#pl-settings-panel");
      panel.addEventListener("click", (e) => e.stopPropagation());

      panel.querySelectorAll("[data-set-audio]").forEach((b) => b.addEventListener("click", () => {
        const m = b.getAttribute("data-set-audio");
        switchAudio(m);
        openSettings();
      }));
      panel.querySelectorAll("[data-set-speed]").forEach((b) => b.addEventListener("click", () => {
        const sp = Number(b.getAttribute("data-set-speed"));
        video.playbackRate = sp;
        showToast(`Speed ${sp}×`);
        openSettings();
      }));
      panel.querySelectorAll("[data-set-quality]").forEach((b) => b.addEventListener("click", () => {
        const idx = Number(b.getAttribute("data-set-quality"));
        currentLevel = idx;
        if (hls) hls.currentLevel = idx;
        applyQualityLabel();
        openSettings();
      }));
      panel.querySelectorAll("[data-set-sub]").forEach((b) => b.addEventListener("click", () => {
        activeSub = b.getAttribute("data-set-sub");
        applySubtitle();
        openSettings();
      }));
      panel.querySelectorAll("[data-set-subsize]").forEach((b) => b.addEventListener("click", () => {
        settings().subSize = b.getAttribute("data-set-subsize");
        S.save(); refreshCueStyle(); openSettings();
      }));
      panel.querySelectorAll("[data-set-subcolor]").forEach((b) => b.addEventListener("click", () => {
        settings().subColor = b.getAttribute("data-set-subcolor");
        S.save(); refreshCueStyle(); openSettings();
      }));
      panel.querySelectorAll("[data-set-subbg]").forEach((b) => b.addEventListener("click", () => {
        settings().subBackground = Number(b.getAttribute("data-set-subbg"));
        S.save(); refreshCueStyle(); openSettings();
      }));
      panel.querySelectorAll("[data-toggle-setting]").forEach((b) => b.addEventListener("click", () => {
        const key = b.getAttribute("data-toggle-setting");
        settings()[key] = !settings()[key];
        S.save();
        openSettings();
      }));
    }

    el.settingsBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (settingsOpen) closeSettings(); else openSettings();
    });
    document.addEventListener("click", onDocClick);
    function onDocClick(e) {
      if (settingsOpen && el.settingsHost && !el.settingsHost.contains(e.target) && e.target !== el.settingsBtn) closeSettings();
    }

    // ── audio switching (keeps position, persists preference) ─────────────

    function switchAudio(mode) {
      if (mode === audioMode.mode) return;
      if (!dubbed) { S.toast("Dub not ready for this episode", "error"); showToast("Dub not ready for this episode"); return; }
      const t = video.currentTime;
      const playing = !video.paused && !video.ended;
      audioMode = { mode, requested: mode, fallback: false };
      S.setPreferredAudio(mode);
      el.audioBadge.textContent = mode;
      if (typeof onAudioChange === "function") onAudioChange(mode);
      showToast(`Switched to ${mode === "DUB" ? "English dub" : "Japanese with subtitles"} — position kept`);
      ended = false;
      loadStream(t, playing);
    }
    S.playerSwitchAudio = switchAudio;

    // ── idle hiding ───────────────────────────────────────────────────────

    function wake() {
      shell.classList.remove("is-idle");
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        if (!video.paused && !settingsOpen && el.next.hidden) shell.classList.add("is-idle");
      }, 2600);
    }
    shell.addEventListener("mousemove", wake);
    shell.addEventListener("mouseleave", () => { if (!video.paused && !settingsOpen) shell.classList.add("is-idle"); });

    // ── keyboard ──────────────────────────────────────────────────────────

    function onKey(e) {
      if (destroyed) return;
      const a = document.activeElement;
      if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return;
      const inFull = document.fullscreenElement === shell;
      const tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      switch (e.key.toLowerCase()) {
        case " ":
        case "k":
          if (tag === "BUTTON" || tag === "A") return;
          e.preventDefault(); togglePlay(); break;
        case "arrowleft": e.preventDefault(); seekTo(video.currentTime - (e.shiftKey ? 30 : 10)); break;
        case "arrowright": e.preventDefault(); seekTo(video.currentTime + (e.shiftKey ? 30 : 10)); break;
        case "arrowup": e.preventDefault(); setVolume(video.volume + 0.05); break;
        case "arrowdown": e.preventDefault(); setVolume(video.volume - 0.05); break;
        case "m": video.muted = !video.muted; S.state.settings.muted = video.muted; S.save(); updateVolumeUI(); break;
        case "f": toggleFullscreen(); break;
        case "c": el.cc.click(); break;
        case "n": if (nextInfo) goNext(true); break;
        case "escape":
          if (settingsOpen) { closeSettings(); e.preventDefault(); }
          else if (!inFull && shell.classList.contains("is-idle")) wake();
          break;
        default: break;
      }
      wake();
    }
    function setVolume(v) {
      video.volume = S.clamp(v, 0, 1);
      video.muted = video.volume === 0;
      S.state.settings.volume = video.volume;
      S.state.settings.muted = video.muted;
      S.save();
      updateVolumeUI();
      showToast(`Volume ${Math.round(video.volume * 100)}%`);
    }
    document.addEventListener("keydown", onKey);

    // ── start ─────────────────────────────────────────────────────────────

    loadStream(resumeAt, true);
    startSaveLoop();
    if (resumeAt > 8) setTimeout(() => { if (!destroyed) showToast(`Resumed at ${fmtClock(resumeAt)}`); }, 900);
    setPlayIcon();
    wake();
    el.shell.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("beforeunload", persist);

    const api = {
      video,
      destroy() {
        if (destroyed) return;
        persist();
        destroyed = true;
        if (countdownTimer) clearInterval(countdownTimer);
        clearInterval(saveTimer);
        clearTimeout(idleTimer);
        clearTimeout(toastTimer);
        destroyHls();
        try { video.pause(); video.removeAttribute("src"); video.load(); } catch (_) { /* ignore */ }
        document.removeEventListener("keydown", onKey);
        document.removeEventListener("click", onDocClick);
        document.removeEventListener("fullscreenchange", onFsChange);
        window.removeEventListener("beforeunload", persist);
        shell.innerHTML = "";
        shell.classList.remove("is-playing", "is-idle");
      },
      getAudio: () => audioMode.mode,
    };
    return api;
  };
})();

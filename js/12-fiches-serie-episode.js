/* Mon TV Time — Fiche série et fiche épisode */
'use strict';
//////////////////////// Show detail ////////////////////////
route('show', async (el, rest) => {
  buildModel();
  const key = decodeURIComponent(rest.join('/'));
  const sh = MODEL.shows.get(key);
  if (!sh) { el.innerHTML = `<div class="empty">Série introuvable.</div>`; return; }
  const fresh = (lastShowKey !== key); // true only when arriving on this show (not on an in-page re-render)
  lastShowKey = key;

  let meta = null, tmdbId = null;
  if (hasKey()) {
    tmdbId = overrideShowTmdb(sh) || (sh.tvdbId ? await resolveTmdbId(sh.tvdbId) : null);
    if (tmdbId) { try { meta = await getShowMeta(tmdbId); } catch {} }
  }

  const genres = meta ? meta.genres.join(' · ') : '';
  el.innerHTML = `
    ${backBtn('#/home')}
    ${immHeroHtml({
      backdrop: meta && meta.backdrop, poster: meta && meta.poster, posterHtml: posterHtml(sh, meta && meta.poster),
      title: meta && meta.name ? fullTitle(meta.name, meta.originalName) : displayName(sh),
      sub: meta ? [(meta.firstAir || '').slice(0, 4), meta.status ? statusFr(meta.status) : '', genres].filter(Boolean).map(esc).join(' · ') : '',
      tags: `${sh.archived ? '<span class="chip chip-stop">' + icon('stop') + ' Arrêtée</span>' : ''}
        <span class="chip" id="showCount">${esc(showCountText(sh, meta))}</span>
        <span class="chip" id="showRwChip"${isRewatching(sh) ? '' : ' hidden'}>${esc(showRewatchText(sh))}</span>`,
    })}
    <div class="imm-body">
      <div class="detail-actions">
        <button class="btn ${isFavShow(sh) ? 'on' : ''}" id="btnFav">${isFavShow(sh) ? icon('heart', 'f') + ' Dans mes favoris' : icon('heart') + ' Ajouter aux favoris'}</button>
        ${sh.seenKeys.size === 0
          ? ((sh.archived || sh.custom) ? '' : `<button class="btn ${sh.followed ? '' : 'primary'}" id="btnLater">${sh.followed ? 'Retirer de mes séries' : icon('plus') + ' Ajouter à mes séries'}</button>`)
          : (sh.archived ? '' : `<button class="btn ${isPinnedWatching(sh) ? 'on' : ''}" id="btnPin">${icon('pin')} ${isPinnedWatching(sh) ? 'Épinglée' : 'Épingler'}</button>`)}
        ${sh.archived ? '<button class="btn primary" id="btnResume">▶ Reprendre la série</button>' : ''}
        <button class="btn" id="btnMore" aria-label="Plus d’actions">${icon('more')} Plus</button>
      </div>
      ${recoByHtml(sh.key)}
      <div id="pfSlot" class="pf-slot" data-show="${esc(sh.key)}">${sh.seenKeys.size ? pfLineHtml(showPlatformOf(sh.key)) : ''}</div>
      <div id="nextEpLine"></div>
      ${avisCardHtml({ cls: 'show-react', score: showScore(sh), locked: !sh.seenKeys.size, vote: meta && meta.vote })}
      ${sh.seenKeys.size === 0 && tmdbId ? '<div class="appr-slot" id="apprSlot"></div>' : ''}
      ${meta && meta.overview ? `<div class="glass imm-card"><div class="overview">${esc(meta.overview)}</div></div>` : ''}
    </div>
    <div class="detail-tabs">
      <button class="tab active" data-tab="episodes">Épisodes</button>
      <button class="tab" data-tab="about">À propos</button>
    </div>
    <div class="tab-panel active" data-panel="episodes"><div id="seasons">${meta ? '<div class="loading">Chargement des épisodes…</div>' : offlineSeasons(sh)}</div></div>
    <div class="tab-panel" data-panel="about"><div id="about">${meta ? showAboutHtml(sh, meta) : ''}</div></div>`;

  wireTabs(el);
  wireReactPicker(el.querySelector('.show-react'), () => showScore(sh), (v) => setShowScore(sh, v), () => sh.seenKeys.size > 0);
  wireTrailer(el);
  if (meta) fillRelated(el, 'tv', meta.id);
  el.querySelector('#btnFav').onclick = () => { toggleFavShow(sh); toast(isFavShow(sh) ? 'Ajoutée aux favoris' : 'Retirée des favoris'); render(); };
  const bPin = el.querySelector('#btnPin');
  if (bPin) bPin.onclick = () => { togglePinWatching(sh); toast(isPinnedWatching(sh) ? 'Série épinglée' : 'Série désépinglée'); render(); };
  const bLater = el.querySelector('#btnLater');
  if (bLater) bLater.onclick = () => afterMyShowToggle(sh, toggleMyShow(sh));
  const bResume = el.querySelector('#btnResume');
  if (bResume) bResume.onclick = () => { toggleArchived(sh); toast('Série reprise'); render(); };
  wireRecoBy(el, sh.key);
  const pfSlot = el.querySelector('#pfSlot');
  if (pfSlot) pfSlot.onclick = (ev) => { if (ev.target.closest('[data-pf]')) openShowPlatformSheet(sh); };
  el.querySelector('#btnMore').onclick = () => openActionSheet(displayName(sh), showActionItems(sh, { meta, tmdbId, page: true }).concat(recoActionItems('tv', tmdbId, (meta && meta.name) || displayName(sh), meta && meta.poster)));

  renderAppreciation(el.querySelector('#apprSlot'), 'tv', tmdbId, meta);
  if (meta) await renderSeasons(el.querySelector('#seasons'), sh, tmdbId, meta, fresh);
  if (meta) {
    fillNextEpLine(el, sh);
    // Après un « vu » dans la liste des épisodes, la ligne « Prochain épisode » suit (calcul mémorisé : instantané).
    const sea = el.querySelector('#seasons');
    if (sea) sea.addEventListener('click', () => setTimeout(() => fillNextEpLine(el, sh), 150));
    // Fenêtres « Marquer une saison vue » / « marquer les précédents » (hors de #seasons)
    const mr = document.getElementById('modalRoot');
    if (mr) {
      if (_nextLineModalFn) mr.removeEventListener('click', _nextLineModalFn);
      _nextLineModalFn = () => setTimeout(() => { if (location.hash.startsWith('#/show/')) fillNextEpLine(el, sh); }, 300);
      mr.addEventListener('click', _nextLineModalFn);
    }
  }
});

// ---- Lot 9-B : en-tête immersif et carte « Votre avis » (fiche série, fiche film, aperçu Explorer) ----
// o = { backdrop, poster (chemins TMDB), posterHtml, title (texte brut), sub (HTML déjà échappé), tags (HTML) }
function immHeroHtml(o) {
  const url = o.backdrop ? IMG(o.backdrop, 'w780') : (o.poster ? IMG(o.poster, 'w342') : '');
  const kind = o.backdrop ? 'bd' : (o.poster ? 'pst' : 'none'); // pas de décor : affiche floutée, sinon dégradé
  return `<div class="detail-hero title-top imm">
    <div class="bg bg-${kind}" style="${url ? `background-image:url(${url})` : ''}"></div>
    <div class="poster imm-poster">${o.posterHtml || ''}</div>
    <div class="imm-in">
      <h1>${esc(o.title)}</h1>
      ${o.sub ? `<div class="sub">${o.sub}</div>` : ''}
      ${o.tags ? `<div class="tags">${o.tags}</div>` : ''}
    </div>
  </div>`;
}
const fmtVoteFr = (v) => (Number(v) > 0 ? Number(v).toFixed(1).replace('.', ',') : '');
// Note moyenne du public (TMDB), « 7,8 ★ »
const avgHtml = (v) => fmtVoteFr(v) ? `<span class="avis-avg" title="Note moyenne du public (TMDB)">Note moyenne <b>${fmtVoteFr(v)} ★</b></span>` : '';
// Carte « Votre avis » : les 5 réactions en grand (même mécanique que reactPickerHtml / wireReactPicker) + note moyenne.
// o = { cls, score, locked, vote }
function avisCardHtml(o) {
  return `<div class="glass avis-card ${o.cls || ''}${o.locked ? ' is-locked' : ''}">
    <div class="avis-head"><span class="react-label">Votre avis</span>${avgHtml(o.vote)}</div>
    ${reactPickerHtml(o.score, true, o.locked)}
  </div>`;
}

// ---- En-tête de la fiche série : « N épisode(s) vu(s) / T » et revisionnage, remis à jour à chaque changement ----
// Épisodes réguliers vus (saison 0 = spéciaux exclue : sinon « 74 / 73 »).
const regularSeenCount = (sh) => { let c = 0; for (const k of sh.seenKeys) { const p = k.split('|'); if (+p[p.length - 2] > 0) c++; } return c; };
function showCountText(sh, meta) {
  const t = meta && meta.totalEpisodes ? airedTotal(meta) : 0;
  return `${regularSeenCount(sh)} ${plural(regularSeenCount(sh), 'épisode vu', 'épisodes vus')}${t ? ' / ' + t : ''}${meta && meta.totalEpisodes > t ? ` · ${meta.totalEpisodes - t} à venir` : ''}`;
}
function showRewatchText(sh) { const p = rewatchPass(sh); return '🔁 Revisionnage' + (p ? ` ${p.done}/${p.total}` : ''); }
function refreshShowHeader(sh) {
  const c = document.getElementById('showCount');
  if (c) c.textContent = showCountText(sh, metaFor(sh));
  const r = document.getElementById('showRwChip');
  if (r) { const on = isRewatching(sh); r.hidden = !on; if (on) r.textContent = showRewatchText(sh); }
  // Carte « Votre avis » : déverrouillée dès le 1er épisode coché sur la fiche (sinon smiley grisé), reverrouillée à 0.
  const av = document.querySelector('#app .show-react');
  if (av) { const locked = !sh.seenKeys.size; if (av.classList.contains('is-locked') !== locked) setReactLocked(av, locked, showScore(sh)); }
  paintShowPf(sh); // ligne « Vu sur … » : apparaît au 1er épisode vu, disparaît à 0
}
let _nextLineModalFn = null;
// Ligne « Prochain épisode » sous l'en-tête de la fiche série (même calcul que « Prochains épisodes » : nextEpisodeInfo).
async function fillNextEpLine(el, sh) {
  const slot = el.querySelector('#nextEpLine');
  if (!slot || !hasKey() || !(sh.seenKeys.size > 0 || isPinnedWatching(sh))) return;
  let info = null;
  try { info = await nextEpisodeInfo(sh); } catch {}
  if (!slot.isConnected) return;
  const e = info && !info.rewatch ? (info.next || info.soon) : null;
  if (!e) { slot.innerHTML = ''; return; }
  const tag = e.s != null ? epTag(sh, e.s, e.n) : '';
  let txt;
  if (info.next) {
    const d = e.air ? daysFromToday(e.air) : NaN;
    txt = `▶ Prochain épisode : ${tag} · ` + (isNaN(d) ? 'disponible' : d === 0 ? "disponible aujourd’hui" : `disponible depuis le ${fmtDayLong(e.air, false)}`);
  } else txt = `📅 Prochain épisode : ${tag ? tag + ' · ' : ''}${fmtDayLong(e.air)} (${inDays(e.air)})`;
  slot.innerHTML = `<button type="button" class="next-ep-line">${esc(txt)}</button>`;
  slot.querySelector('button').onclick = () => { if (e.s != null) openEpisode(sh.key, e.s, e.n); };
}

//////////////////////// Episode detail ////////////////////////
// Épisodes sortis et non vus AVANT (season, n) (hors spéciaux) : même règle que la liste des saisons.
async function prevUnseenOf(sh, tmdbId, season, n) {
  if (season === 0 || !tmdbId) return [];
  let meta = tmdbCache.shows[tmdbId]; if (!meta) { try { meta = await getShowMeta(tmdbId); } catch {} }
  if (!meta) return [];
  const out = [], now = new Date();
  for (const se of meta.seasons.map(s => s.n).filter(x => x > 0 && x <= season).sort((x, y) => x - y)) {
    let eps = []; try { eps = await getSeasonEpisodes(tmdbId, se); } catch {}
    for (const e of eps) {
      if (se === season && e.n >= n) continue;
      if ((!e.air || new Date(e.air) <= now) && !isSeen(sh, se, e.n)) out.push({ season: se, n: e.n });
    }
  }
  return out;
}
// Previous / next episode of the episode page (specials stay among specials).
async function episodeNeighbors(tmdbId, season, n) {
  const out = { prev: null, next: null };
  if (!tmdbId) return out;
  let meta = null; try { meta = await getShowMeta(tmdbId); } catch {}
  const seasons = season === 0 ? [0] : ((meta && meta.seasons) || []).map(s => s.n).filter(x => x > 0).sort((a, b) => a - b);
  const epsOf = async (s) => { try { return (await getSeasonEpisodes(tmdbId, s)).map(e => e.n).sort((a, b) => a - b); } catch { return []; } };
  const cur = await epsOf(season);
  const i = cur.indexOf(n);
  if (i > 0) out.prev = { s: season, n: cur[i - 1] };
  if (i >= 0 && i < cur.length - 1) out.next = { s: season, n: cur[i + 1] };
  const si = seasons.indexOf(season);
  if (!out.prev && si > 0) { const p = await epsOf(seasons[si - 1]); if (p.length) out.prev = { s: seasons[si - 1], n: p[p.length - 1] }; }
  if (!out.next && si >= 0 && si < seasons.length - 1) { const q = await epsOf(seasons[si + 1]); if (q.length) out.next = { s: seasons[si + 1], n: q[0] }; }
  return out;
}
route('episode', async (el, rest) => {
  buildModel();
  const showKey = decodeURIComponent(rest[0] || '');
  const season = parseInt(rest[1], 10);
  const n = parseInt(rest[2], 10);
  const sh = MODEL.shows.get(showKey);
  if (!sh || !isFinite(season) || !isFinite(n)) { el.innerHTML = `<div class="empty">Épisode introuvable.</div>`; return; }

  let ep = null, tmdbId = null;
  if (hasKey()) {
    tmdbId = overrideShowTmdb(sh) || (sh.tvdbId ? await resolveTmdbId(sh.tvdbId) : null);
    if (tmdbId) { try { ep = await getEpisodeMeta(tmdbId, season, n); } catch {} }
  }
  if (!ep && tmdbId && tmdbCache.seasons[tmdbId + '|' + season]) {
    ep = (tmdbCache.seasons[tmdbId + '|' + season] || []).find(e => e.n === n) || null;
  }

  if (tmdbId && !splitMapOf(sh)) { const mt = tmdbCache.shows[tmdbId]; if (mt && mt.seasons && mt.seasons.length === 1) { try { await getSeasonEpisodes(tmdbId, mt.seasons[0].n); } catch {} } }
  const dsp = epDisp(sh, season, n); // numéro affiché (saisons d'animé redécoupées)
  const k = epKey(sh.key, season, n);
  const seen = sh.seenKeys.has(k);
  const rating = MODEL.ratingMap.get(k) || 0;
  const emo = MODEL.emotionMap.get(k);
  const rw = MODEL.rewatchMap.get(k) || 0;
  const title = (ep && ep.name) || ('Épisode ' + dsp.n);
  const overviewTxt = ep ? (ep.overview || 'Pas de synopsis disponible pour cet épisode.') : (hasKey() ? 'Détails indisponibles.' : 'Ajoutez une clé TMDB (Réglages) pour voir les détails de l\'épisode.');
  const seenAt = seen ? episodeSeenAt(sh, season, n) : null;
  const rwTxt = rewatchListText(userState.rewatchDates && userState.rewatchDates[k], rw);
  const rows = [
    infoRow('Diffusion', ep && ep.air ? fmtFull(ep.air) : ''),
    infoRow('Mon visionnage', seen ? (seenAt ? `Vu le ${fmtFull(seenAt)}` : 'Vu (date non enregistrée)') + (rwTxt ? `<br>${rwTxt}` : '') : ''),
    infoRow('Durée', ep && ep.runtime ? `${ep.runtime} min` : ''),
    infoRow('Note du public', ep && ep.vote ? `⭐ ${ep.vote.toFixed(1)}/10 <span class="muted">(${ep.voteCount})</span>` : ''),
  ].join('');
  const guestsHtml = (ep && ep.guests && ep.guests.length)
    ? `<div class="about" style="margin-top:16px"><div class="about-block"><h3>Invités</h3><div class="cast-list">${ep.guests.map(castItemHtml).join('')}</div></div></div>`
    : '';

  const hideSpoil = antiSpoiler() && !seen; // anti-spoiler (Personnalisation)
  const stillImg = ep && ep.still ? `<img src="${IMG(ep.still, 'w780')}" alt="">` : `<div class="ep-still-ph">${epTag(sh, season, n)}</div>`;
  const nb = { key: sh.key, ...(await episodeNeighbors(tmdbId, season, n)) };
  el._epNb = nb; // read by the swipe to know the previous / next episode of this page
  const epLabel = (e) => epTag(sh, e.s, e.n);
  el.innerHTML = `
    ${backBtn('#/show/' + encodeURIComponent(sh.key))}
    <div class="ep-page">
      <h1 class="ep-title ${hideSpoil ? 'spoil' : ''}">${esc(title)}</h1>
      <div class="ep-num-row">
        <div class="ep-num">Saison ${dsp.s} · Épisode ${dsp.n}</div>
        <div class="ep-nav">
          ${nb.prev ? `<button class="btn sm ghost" data-epnav="prev" title="Épisode précédent">‹ ${epLabel(nb.prev)}</button>` : ''}
          ${nb.next ? `<button class="btn sm ghost" data-epnav="next" title="Épisode suivant">${epLabel(nb.next)} ›</button>` : ''}
        </div>
      </div>
      <div class="ep-visual ${hideSpoil ? 'spoil' : ''}">${stillImg}</div>
      ${hideSpoil ? '<p class="spoil-hint">🙈 Épisode pas encore vu : touchez pour afficher le titre, l\'image et le résumé</p>' : ''}
      <p class="synopsis-text ep-synopsis ${hideSpoil ? 'spoil' : ''}">${esc(overviewTxt)}</p>
      <div class="detail-actions">
        <button class="btn ${seen ? 'primary' : ''}" id="epSeen">${seen ? '✓ Vu' : '✓ Je l’ai vu'}</button>
        <button class="btn" id="epRw" ${seen ? '' : 'disabled title="Marquez d’abord l’épisode comme vu"'}>${icon('repeat')} Je l’ai revu${rw > 0 ? ` · Vu ${rw + 1} fois` : ''}</button>
        ${rw > 0 ? '<button class="btn" id="epRwMinus" title="Retirer un visionnage">−1</button>' : ''}
        ${seen ? '<button class="btn" id="epRwFix" title="Corriger le nombre de visionnages">' + icon('edit') + ' Corriger</button>' : ''}
      </div>
      <div id="epPfSlot" class="pf-slot">${seen ? pfLineHtml(epOwnPlatformOf(k), showPlatformOf(sh.key)) : ''}</div>
      <div class="ep-react">
        <span class="react-label">Ma réaction</span>
        ${reactPickerHtml(epScore(k), true, !seen)}
      </div>
    </div>
    ${rows ? `<div class="about" style="margin-top:16px">${infoBlock(rows)}</div>` : ''}
    ${guestsHtml}
    <div class="about" style="margin-top:16px">${(() => { const on = (tmdbId && tmdbCache.shows[tmdbId] && tmdbCache.shows[tmdbId].originalName) || ''; return musicBlockHtml(tfShowUrl(sh, dsp.s, on), `${tfTitle(on || originalNameOf(sh), sh.name) || displayName(sh)} season ${dsp.s} episode ${dsp.n}`, 'cet épisode'); })()}</div>
    ${reviewsSectionHtml()}`;

  const reviews = wireReviews(el, { lk: k, work: reviewWorkEp(tmdbId, season, n), seen, stars: () => epScore(k), what: 'l’épisode' });
  el.querySelectorAll('[data-epnav]').forEach(b => b.onclick = () => swipeTo(b.dataset.epnav));
  // Ligne « Vu sur … » de l'épisode (sa plateforme, sinon celle de la série) : seulement s'il est vu.
  const epPf = el.querySelector('#epPfSlot');
  const paintEpPf = () => { if (epPf) epPf.innerHTML = sh.seenKeys.has(k) ? pfLineHtml(epOwnPlatformOf(k), showPlatformOf(sh.key)) : ''; };
  if (epPf) epPf.onclick = (ev) => { if (ev.target.closest('[data-pf]')) openEpPlatformSheet(sh, season, n, paintEpPf); };
  el.querySelector('#epSeen').onclick = async () => {
    const wasComplete = isShowComplete(sh);
    _seenFlowPending++; // « 📺 Où ? » attend la fin de ce flux (question « épisodes précédents » après lecture TMDB)
    try {
      toggleSeen(sh, season, n);
      const now = sh.seenKeys.has(k);
      const b = el.querySelector('#epSeen');
      b.classList.toggle('primary', now); b.textContent = now ? '✓ Vu' : '✓ Je l’ai vu';
      const rwb = el.querySelector('#epRw'); if (rwb) rwb.disabled = !now;
      reviews.setSeen(now);
      if (now) revealSpoil(); // épisode vu : plus rien à cacher
      setReactLocked(el.querySelector('.ep-react'), !now, epScore(k));
      paintEpPf();
      updateSyncStatus();
      if (now) {
        // Comme dans la liste : proposer de marquer aussi les épisodes précédents non vus.
        const prev = await prevUnseenOf(sh, tmdbId, season, n);
        if (!sh.seenKeys.has(k)) return; // décoché entre-temps (double appui) : rien à proposer
        if (prev.length) { offerMarkPrevious(sh, prev, season, n); return; }
      }
      if (now && !wasComplete && isShowComplete(sh)) celebrateCompletion(sh);
    } finally { _seenFlowPending--; } // la fenêtre éventuelle est déjà ouverte : « Où ? » attendra sa fermeture
  };
  const seenNow = () => sh.seenKeys.has(k);
  const revealSpoil = () => { el.querySelectorAll('.spoil').forEach(x => x.classList.remove('spoil')); el.querySelector('.spoil-hint')?.remove(); };
  el.querySelectorAll('.spoil, .spoil-hint').forEach(x => x.addEventListener('click', revealSpoil));
  el.querySelector('#epRw').onclick = () => {
    if (!seenNow()) { toast('Marquez d’abord l’épisode comme vu'); return; }
    const prev = rewatchOf(sh, season, n);
    setRewatch(sh, season, n, prev + 1);
    updateSyncStatus();
    render(); // affiche la nouvelle date de revisionnage
    toastUndo(`🔁 Vu ${prev + 2} fois`, () => { setRewatch(sh, season, n, prev); render(); });
  };
  const epRwFix = el.querySelector('#epRwFix');
  if (epRwFix) epRwFix.onclick = () => openRewatchStepper(`${displayName(sh)} · ${epTag(sh, season, n)}`, () => rewatchOf(sh, season, n), (c) => setRewatch(sh, season, n, c), render);
  const epRwMinus = el.querySelector('#epRwMinus');
  if (epRwMinus) epRwMinus.onclick = () => { setRewatch(sh, season, n, rewatchOf(sh, season, n) - 1); render(); toast('Un visionnage retiré'); };
  wireReactPicker(el.querySelector('.ep-react'), () => epScore(k), (v) => setEpScore(sh, season, n, v), () => sh.seenKeys.has(k));
});

function offlineSeasons(sh) {
  // Build seasons from the seen keys + user-added episodes (no TMDB)
  const bySeason = {};
  for (const k of sh.seenKeys) { const [, s, n] = k.split('|'); (bySeason[s] = bySeason[s] || new Set()).add(parseInt(n, 10)); }
  for (const e of customEpsForShow(sh)) { (bySeason[e.s] = bySeason[e.s] || new Set()).add(e.n); }
  const seasons = Object.keys(bySeason).sort((a, b) => a - b);
  if (!seasons.length) return `<div class="empty">Aucun épisode enregistré. Ajoutez une clé TMDB (Réglages) pour voir la liste complète des épisodes, ou utilisez « ➕ Ajouter un épisode ».</div>`;
  return `<div class="panel"><p class="hint" style="color:var(--muted)">Sans clé TMDB, seuls vos épisodes vus / ajoutés sont affichés.</p></div>` +
    seasons.map(s => `<div class="season-head"><h3>Saison ${s}</h3><span class="count">${bySeason[s].size} ${plural(bySeason[s].size, 'épisode', 'épisodes')}</span></div>`).join('');
}

// Split a season's episodes into groups whenever there is a very long gap
// between consecutive air dates. Some anime are stored on TMDB as ONE season
// with continuous numbering spanning several years — this recovers the real
// broadcast seasons (cours) for display.
function splitByAirGaps(eps, thrDays) {
  const groups = []; let cur = []; let prev = null;
  for (const e of eps) {
    if (e.air) {
      const t = Date.parse(String(e.air).replace(' ', 'T'));
      if (!isNaN(t)) {
        if (prev != null && (t - prev) > thrDays * 86400000) { if (cur.length) groups.push(cur); cur = []; }
        prev = t;
      }
    }
    cur.push(e);
  }
  if (cur.length) groups.push(cur);
  return groups;
}

// Animés rangés par TMDB en une seule grande saison et redécoupés à l'écran : numéro AFFICHÉ
// dans la saison redécoupée (ex. 1×40 → 3×01). Les épisodes restent enregistrés sous leur numéro TMDB.
const _splitMaps = new Map(); // clé série -> { sn, map: Map(n -> { s, n }) } ou null (pas de découpage)
function setSplitMap(sh, sn, groups) {
  if (!groups || groups.length < 2) { _splitMaps.set(sh.key, null); return; }
  const map = new Map();
  groups.forEach((g, i) => g.forEach((e, j) => map.set(e.n, { s: i + 1, n: j + 1 })));
  _splitMaps.set(sh.key, { sn, map });
}
function splitMapOf(sh) {
  if (!sh) return null;
  if (_splitMaps.has(sh.key)) return _splitMaps.get(sh.key);
  const id = overrideShowTmdb(sh) || (sh.tvdbId != null ? tmdbCache.map[sh.tvdbId] : null);
  const meta = id && tmdbCache.shows[id];
  if (!meta) return null; // pas encore connu : on réessaiera plus tard
  const ms = meta.seasons || [];
  if (ms.length !== 1 || !(ms[0].n > 0)) { _splitMaps.set(sh.key, null); return null; }
  const eps = tmdbCache.seasons[id + '|' + ms[0].n];
  if (!eps || !eps.length) return null;
  // Comme renderSeasons : les épisodes ajoutés à la main (sans date) font partie de la saison découpée.
  const present = new Set(eps.map(e => e.n));
  const extra = customEpsForShow(sh).filter(e => e.s === ms[0].n && !present.has(e.n)).map(e => ({ n: e.n, name: e.name, air: null, custom: true }));
  setSplitMap(sh, ms[0].n, splitByAirGaps([...eps, ...extra].sort((a, b) => a.n - b.n), 120));
  return _splitMaps.get(sh.key);
}
function epDisp(sh, season, n) {
  const x = splitMapOf(sh);
  const d = x && x.sn === season && x.map.get(n);
  return d || { s: season, n };
}
const pad2 = (v) => String(v).padStart(2, '0');
const epTag = (sh, season, n) => { const d = epDisp(sh, season, n); return `${d.s}×${pad2(d.n)}`; };
const epSE = (sh, season, n) => { const d = epDisp(sh, season, n); return `S${pad2(d.s)}E${pad2(d.n)}`; };

// Nom propre d'une saison TMDB (« Tokyo Ghoul √A »), sauf les noms génériques (« Saison 2 », « Season 2 »…).
function seasonTitle(meta, sn) {
  const s = meta && meta.seasons && meta.seasons.find(x => x.n === sn);
  const nm = s && (s.name || '').trim();
  if (!nm || /^(saison|season|s[ée]rie|series|temporada|staffel|stagione|part|partie)s*d+$/i.test(nm) || nm === 'Saison ' + sn) return '';
  return nm;
}
// Titre de saison : le nom sur une ligne entière, « Saison 2 » en petit sur la ligne des boutons.
function applySeasonName(head, label, name) {
  const h3 = head.querySelector('h3'); if (!h3) return;
  head.classList.toggle('named', !!name);
  h3.textContent = name || label;
  let num = head.querySelector('.season-num');
  if (name && !num) { num = document.createElement('span'); num.className = 'season-num'; h3.after(num); }
  if (num) { if (name) num.textContent = label; else num.remove(); }
}
async function renderSeasons(container, sh, tmdbId, meta, fresh) {
  container.innerHTML = '';
  // Merge TMDB seasons with any user-added (custom) seasons/episodes.
  const custom = customEpsForShow(sh);
  const customBySeason = {};
  for (const e of custom) (customBySeason[e.s] = customBySeason[e.s] || []).push(e);
  const metaSeasons = meta ? meta.seasons : [];
  const tmdbSeasonNums = new Set(metaSeasons.map(s => s.n));
  const seasonNums = new Set(tmdbSeasonNums);
  for (const s of Object.keys(customBySeason)) seasonNums.add(Number(s));
  const sorted = Array.from(seasonNums).sort((a, b) => a - b);

  const buildEpsForSeason = async (sn) => {
    let eps = [];
    if (tmdbId && tmdbSeasonNums.has(sn)) { try { eps = await getSeasonEpisodes(tmdbId, sn); } catch { eps = []; } }
    const present = new Set(eps.map(e => e.n));
    const customEps = (customBySeason[sn] || []).filter(e => !present.has(e.n))
      .map(e => ({ n: e.n, name: e.name, air: null, custom: true }));
    return eps.concat(customEps).sort((a, b) => a.n - b.n);
  };

  // Display blocks: normally one per season. For a single-season anime with big
  // air-date gaps, split it into visual seasons.
  const blocks = []; // { sn, label, eps }
  if (metaSeasons.length === 1 && sorted.length === 1 && sorted[0] > 0) {
    const sn = sorted[0];
    const all = await buildEpsForSeason(sn);
    const groups = splitByAirGaps(all, 120);
    setSplitMap(sh, sn, groups);
    if (groups.length > 1) groups.forEach((g, i) => blocks.push({ sn, ds: i + 1, label: 'Saison ' + (i + 1), eps: g }));
    else blocks.push({ sn, ds: sn, label: 'Saison ' + sn, eps: all });
  } else {
    _splitMaps.set(sh.key, null);
    for (const sn of sorted) blocks.push({ sn, ds: sn, label: 'Saison ' + sn, name: seasonTitle(meta, sn), eps: null }); // fetched lazily below
  }

  // Flat list of rendered episodes, used to offer "mark all previous episodes".
  const renderedEps = [];
  const getPrevUnseen = (season, n) => {
    if (season === 0) return []; // don't chain from specials
    const out = [];
    for (const e of renderedEps) {
      if (e.season === 0) continue;
      const before = e.season < season || (e.season === season && e.n < n);
      if (!before) continue;
      const aired = !e.air || new Date(e.air) <= new Date();
      if (aired && !isSeen(sh, e.season, e.n)) out.push({ season: e.season, n: e.n });
    }
    return out;
  };

  let expandedChosen = false;
  let firstUnseenEl = null; // first unwatched aired episode row (to auto-scroll a show in progress)
  // Resume point = just AFTER the last watched episode, so intentionally-skipped
  // fillers earlier on don't send you back to an old gap.
  let lastSeenS = -1, lastSeenN = -1;
  for (const k of sh.seenKeys) {
    const p = k.split('|'); const S = +p[p.length - 2], N = +p[p.length - 1];
    if (S > lastSeenS || (S === lastSeenS && N > lastSeenN)) { lastSeenS = S; lastSeenN = N; }
  }
  // During a re-watch, the resume point is the first episode not yet seen in this viewing.
  const curPass = currentPass(sh);
  let blockIdx = 0;
  for (const block of blocks) {
    const sn = block.sn;
    const secId = 'sea_' + (blockIdx++);
    const all = block.eps != null ? block.eps : await buildEpsForSeason(sn);
    const total = all.length;
    for (const e of all) renderedEps.push({ season: sn, n: e.n, air: e.air });
    const seenInBlock = () => all.filter(e => isSeen(sh, sn, e.n)).length;
    const airedEps = () => all.filter(e => !e.air || new Date(e.air) <= new Date());

    // Expand the block holding the resume point (first aired unseen episode that
    // comes after the last watched one).
    const firstUnseen = curPass
      ? (sn > 0 ? all.find(e => isSeen(sh, sn, e.n) && !inCurrentPass(sh, sn, e.n, curPass)) : undefined)
      : all.find(e => (!e.air || new Date(e.air) <= new Date()) && !isSeen(sh, sn, e.n)
        && (sn > lastSeenS || (sn === lastSeenS && e.n > lastSeenN)));
    const hasUnseen = !!firstUnseen;
    const expand = !expandedChosen && hasUnseen;
    if (expand) expandedChosen = true;

    const head = document.createElement('div');
    head.className = 'season-head' + (expand ? '' : ' collapsed');
    head.innerHTML = `<span class="caret">▸</span><h3${block.name != null ? ' data-sn="' + sn + '"' : ''}>${esc(block.label)}</h3><span class="count" id="${secId}_c">${seenInBlock()} / ${total}</span> <div class="markall-group"><button class="btn sm ghost markall-seen">Tout vu</button><button class="btn sm ghost markall-unseen">Tout non vu</button></div>`;
    if (block.name) applySeasonName(head, block.label, block.name);
    container.appendChild(head);

    const body = document.createElement('div');
    body.id = secId; body.className = 'season-body' + (expand ? '' : ' collapsed'); body.dataset.season = sn; container.appendChild(body);

    const markBtn = head.querySelector('.markall-seen');
    const updateCount = () => {
      const c = document.getElementById(secId + '_c'); if (c) c.textContent = `${seenInBlock()} / ${total}`;
      const av = airedEps();
      markBtn.textContent = (av.length && av.every(e => isSeen(sh, sn, e.n))) ? '🔁 Tout revu' : 'Tout vu'; // saison déjà complète : +1 visionnage
      refreshShowHeader(sh);
    };
    const buildBody = () => {
      const pass = currentPass(sh);
      body.innerHTML = all.map(e => epHtml(sh, sn, e, pass)).join('') +
        `<button class="btn sm ghost add-ep" data-season="${block.ds}">${icon('plus')} Ajouter un épisode à la saison ${block.ds}</button>`;
      wireEpisodes(body, sh, sn, updateCount, { getPrevUnseen });
      body.querySelector('.add-ep').onclick = () => addEpisodePrompt(sh, meta, block.ds);
      updateCount();
    };
    buildBody();

    if (expand && firstUnseen) firstUnseenEl = body.querySelector('.ep[data-n="' + firstUnseen.n + '"]');

    head._update = updateCount; // pour remettre le bloc à jour depuis l'extérieur (offerMarkPrevious)
    const blockKeys = () => all.map(e => epKey(sh.key, sn, e.n));
    head.onclick = (ev) => {
      if (ev.target.closest('.markall-group')) return;
      const collapsed = head.classList.toggle('collapsed');
      body.classList.toggle('collapsed', collapsed);
    };

    // « Tout vu » : coche tous les épisodes sortis ; si TOUS sont déjà vus, c'est un revisionnage (+1 sur chacun, bouton « 🔁 Tout revu »).
    // Dans les deux cas : « Annuler ».
    const redraw = () => {
      buildBody(); repaintPass(sh); updateSyncStatus();
      // « Annuler » est touché dans le toast (hors de la liste) : remettre aussi l'en-tête et le prochain épisode à jour
      refreshShowHeader(sh);
      const pageEl = container.closest('.app-pane, #app');
      if (pageEl) fillNextEpLine(pageEl, sh);
    };
    markBtn.onclick = (ev) => {
      ev.stopPropagation();
      const aired = airedEps();
      if (!aired.length) { toast('Aucun épisode sorti dans cette saison'); return; }
      const wasComplete = isShowComplete(sh);
      const snap = snapshotEpisodes(sh, blockKeys()); // état exact avant l'action, pour « Annuler »
      if (aired.every(e => isSeen(sh, sn, e.n))) {
        aired.forEach(e => setRewatch(sh, sn, e.n, rewatchOf(sh, sn, e.n) + 1));
        redraw();
        toastUndo(`🔁 ${block.label} revue (+1 visionnage)`, () => { restoreSnapshot(snap); redraw(); });
      } else {
        const added = aired.filter(e => !isSeen(sh, sn, e.n));
        added.forEach(e => toggleSeen(sh, sn, e.n, true));
        redraw();
        toastUndo(`${block.label} marquée comme vue`, () => { restoreSnapshot(snap); redraw(); });
        if (!wasComplete && isShowComplete(sh)) celebrateCompletion(sh);
      }
    };
    // « Tout non vu » : décoche la saison ET efface ses revisionnages — après confirmation, avec « Annuler ».
    head.querySelector('.markall-unseen').onclick = async (ev) => {
      ev.stopPropagation();
      const seenEps = all.filter(e => isSeen(sh, sn, e.n)), rwEps = all.filter(e => rewatchOf(sh, sn, e.n) > 0);
      if (!seenEps.length && !rwEps.length) { toast('Rien à effacer dans cette saison'); return; }
      const ok = await askModal(`<h2>Tout marquer comme non vu ?</h2><p>${seenEps.length} ${plural(seenEps.length, 'épisode', 'épisodes')} de « ${esc(block.label)} » ${plural(seenEps.length, 'sera décoché', 'seront décochés')}${rwEps.length ? ` et leurs revisionnages (${rwEps.length} ${plural(rwEps.length, 'épisode', 'épisodes')}) effacés` : ''}.</p>`, 'Annuler', 'Tout non vu');
      if (!ok) return;
      const snap = snapshotEpisodes(sh, blockKeys());
      all.forEach(e => {
        if (rewatchOf(sh, sn, e.n) > 0) setRewatch(sh, sn, e.n, 0);
        if (isSeen(sh, sn, e.n)) toggleSeen(sh, sn, e.n, false);
      });
      redraw();
      toastUndo(`${block.label} marquée comme non vue`, () => { restoreSnapshot(snap); redraw(); });
    };
  }

  // Fiche gardée en mémoire avant l'ajout des noms de saison : on va les chercher une fois, discrètement.
  if (tmdbId && metaSeasons.length > 1 && !('name' in metaSeasons[0]) && blocks.some(b => b.name != null)) {
    getShowMeta(tmdbId, true).then(m => {
      container.querySelectorAll('.season-head h3[data-sn]').forEach(h => {
        const nm = seasonTitle(m, +h.dataset.sn);
        if (nm) applySeasonName(h.closest('.season-head'), 'Saison ' + h.dataset.sn, nm);
      });
    }).catch(() => {});
  }
  // On a fresh open of a show in progress, jump straight to the first unwatched
  // episode (after render() has done its scroll-to-top).
  if (fresh && firstUnseenEl && sh.seenKeys.size > 0) {
    setTimeout(() => { try { firstUnseenEl.scrollIntoView({ block: 'center' }); } catch {} }, 80);
  }
  // Back from an episode page: same open seasons and same position as before.
  const rs = showViewRestore;
  if (!fresh && rs && rs.key === sh.key) {
    showViewRestore = null;
    container.querySelectorAll('.season-body').forEach((b, i) => {
      const open = !!rs.open[i];
      b.classList.toggle('collapsed', !open);
      if (b.previousElementSibling) b.previousElementSibling.classList.toggle('collapsed', !open);
    });
    setTimeout(() => {
      const row = rs.bodyId ? document.querySelector('#' + rs.bodyId + ' .ep[data-n="' + rs.n + '"]') : null;
      window.scrollTo(0, row ? row.getBoundingClientRect().top + window.scrollY - rs.top : rs.y);
    }, 80);
  }
}

function epHtml(sh, season, e, pass) {
  const k = epKey(sh.key, season, e.n);
  const seen = sh.seenKeys.has(k);
  const cur = seen && (!pass || inPassKey(k, pass));
  const rating = MODEL.ratingMap.get(k) || 0;
  const emo = MODEL.emotionMap.get(k);
  const rw = MODEL.rewatchMap.get(k) || 0;
  const aired = e.air && new Date(e.air) <= new Date();
  return `<div class="ep ${seen ? 'seen' : ''} ${cur ? 'cur' : ''} ${e.custom ? 'custom' : ''}" data-n="${e.n}">
    <div class="check ${seen ? 'on' : ''}" data-act="seen" role="button" aria-label="Marquer comme vu">✓</div>
    <div class="num">${epTag(sh, season, e.n)}</div>
    <div class="epname" data-act="open"><span class="${antiSpoiler() && !seen && e.name ? 'spoil-name' : ''}">${esc(e.name || 'Épisode ' + epDisp(sh, season, e.n).n)}</span>${e.custom ? ' <span class="tag-custom">ajouté</span>' : ''}${epPfTagHtml(sh, k)}<small>${e.air ? esc(e.air) : ''}${!aired && e.air ? ' · à venir' : ''}</small></div>
    <div class="rw ${rw > 0 ? 'on' : ''}" data-act="rw" role="button" aria-label="Je l’ai revu" title="Je l’ai revu — appui long : corriger">🔁<span class="rw-n">${rw > 0 ? '×' + (rw + 1) : ''}</span></div>
    ${epReactBtnHtml(epScore(k))}
    ${e.custom ? `<button class="ep-del" data-act="delcustom" title="Supprimer cet épisode ajouté">${icon('trash')}</button>` : ''}
  </div>`;
}

// Liste d'épisodes : la réaction choisie seule (ou 😀 discret) ; masqué tant que l'épisode n'est pas vu (CSS .ep:not(.seen)).
function epReactBtnHtml(v) {
  const r = reactOfScore(v);
  return `<button type="button" class="ep-react-btn${r ? ' has' : ''}" data-act="react" aria-label="Ma réaction">${r ? r.emoji : '😀'}</button>`;
}
// Feuille de choix de la réaction : 5 grands boutons ; retoucher la réaction choisie l'enlève.
function openReactSheet(title, get, set, onDone) {
  const v = get();
  showModal(`<h2>${esc(title)}</h2>
    <p class="hint">Ma réaction · touchez la réaction choisie pour l’enlever</p>
    <div class="react-sheet">${REACT_SCALE.map(r => `<button type="button" data-v="${r.v}" class="${v === r.v ? 'on' : ''}"><span class="rsh-e">${r.emoji}</span><span class="rsh-l">${esc(r.label)}</span></button>`).join('')}</div>
    <div class="row"><button class="btn ghost" data-close>Fermer</button></div>`,
    (root) => {
      sheetStyle(root);
      root.querySelectorAll('.react-sheet button').forEach(b => b.onclick = () => {
        const x = parseInt(b.dataset.v, 10);
        set(get() === x ? 0 : x); closeModal(); if (onDone) onDone();
      });
    });
}

// ---- Fin de série : célébration + confettis ----
function isShowComplete(sh) {
  const m = metaFor(sh);
  return !!(m && airedTotal(m) > 0 && sh.seenKeys.size >= airedTotal(m));
}
function fmtDur(mins) {
  const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), mm = Math.round(mins % 60);
  if (d > 0) return h > 0 ? `${d} j ${h} h` : `${d} j`;
  if (h > 0) return mm > 0 ? `${h} h ${mm}` : `${h} h`;
  return `${mm} min`;
}
function celebrateCompletion(sh) {
  const m = metaFor(sh);
  const episodes = sh.seenKeys.size;
  const watchTime = fmtDur(episodes * ((m && m.runtime) || DEFAULT_RUNTIME));
  const wd = showWatchDates(sh);
  let spanTxt = null;
  if (wd.first && wd.last) {
    const days = Math.max(1, Math.round((Date.parse(String(wd.last).replace(' ', 'T')) - Date.parse(String(wd.first).replace(' ', 'T'))) / 86400000));
    spanTxt = days >= 365 ? `${Math.round(days / 365 * 10) / 10} ${plural(Math.round(days / 365 * 10) / 10, 'an', 'ans')}` : days >= 30 ? `${Math.round(days / 30)} mois` : `${days} j`;
  }
  const seasons = m ? m.seasons.length : 0;
  const rating = sh.showRating;
  showModal(`
    <div class="celebrate">
      <canvas class="confetti-cv"></canvas>
      <div class="cel-emoji">🎉</div>
      <h2>Série terminée !</h2>
      <p class="cel-name">${esc(displayName(sh))}</p>
      <div class="cel-stats">
        <div class="cel-stat"><b>${episodes}</b><span>épisodes vus</span></div>
        <div class="cel-stat"><b>${watchTime}</b><span>de visionnage</span></div>
        ${spanTxt ? `<div class="cel-stat"><b>${spanTxt}</b><span>pour la terminer</span></div>` : (seasons ? `<div class="cel-stat"><b>${seasons}</b><span>${plural(seasons, 'saison', 'saisons')}</span></div>` : '')}
      </div>
      ${wd.first ? `<p class="cel-msg">Du ${fmtFull(wd.first)} au ${fmtFull(wd.last)}${showScore(sh) ? ` · Ta réaction : ${reactCaption(showScore(sh))}` : ''}</p>` : ''}
      <button class="btn primary" data-close>🎊 Génial !</button>
    </div>`, (root) => { runConfetti(root.querySelector('.confetti-cv')); });
}
function runConfetti(canvas) {
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext('2d');
  const box = canvas.parentElement;
  canvas.width = box.clientWidth; canvas.height = Math.max(300, box.clientHeight);
  const colors = ['#f5c518', '#ff5e5e', '#5ec8ff', '#7CFC00', '#ff9ff3', '#ffd34e', '#a78bfa'];
  const parts = Array.from({ length: 150 }, () => ({
    x: Math.random() * canvas.width, y: Math.random() * -canvas.height,
    r: 4 + Math.random() * 6, c: colors[(Math.random() * colors.length) | 0],
    vy: 2 + Math.random() * 3.5, vx: -1.5 + Math.random() * 3,
    rot: Math.random() * 6.28, vr: -0.25 + Math.random() * 0.5,
  }));
  let frames = 0;
  const tick = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.03; p.rot += p.vr;
      if (p.y > canvas.height + 20) { p.y = -20; p.x = Math.random() * canvas.width; }
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillStyle = p.c; ctx.fillRect(-p.r / 2, -p.r / 2, p.r, p.r * 0.6);
      ctx.restore();
    }
    if (++frames < 260 && document.body.contains(canvas)) requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  };
  tick();
}

function wireEpisodes(container, sh, season, onChange, opts) {
  container.querySelectorAll('.ep').forEach(row => {
    const n = parseInt(row.dataset.n, 10);
    row.querySelector('[data-act="seen"]').onclick = () => {
      const wasSeen = isSeen(sh, season, n);
      const wasComplete = isShowComplete(sh);
      toggleSeen(sh, season, n);
      const seen = isSeen(sh, season, n);
      row.classList.toggle('seen', seen);
      row.querySelector('.check').classList.toggle('on', seen);
      const tag = row.querySelector('.epname .pf-tag'), want = epPfTagHtml(sh, epKey(sh.key, season, n)); // plateforme reprise de l'épisode précédent
      if (tag) tag.remove();
      if (want) row.querySelector('.epname small').insertAdjacentHTML('beforebegin', want);
      repaintPass(sh);
      updateSyncStatus(); onChange();
      // When checking (not unchecking) a mid-season episode, offer to also mark
      // every earlier aired episode as seen.
      if (seen && !wasSeen && opts && opts.getPrevUnseen) {
        const prev = opts.getPrevUnseen(season, n);
        if (prev.length) { offerMarkPrevious(sh, prev, season, n); return; }
      }
      if (seen && !wasComplete && isShowComplete(sh)) celebrateCompletion(sh);
    };
    const rwEl = row.querySelector('[data-act="rw"]');
    const paintRw = () => {
      const c = rewatchOf(sh, season, n);
      rwEl.classList.toggle('on', c > 0);
      rwEl.querySelector('.rw-n').textContent = c > 0 ? '×' + (c + 1) : '';
      const seen = isSeen(sh, season, n);
      row.classList.toggle('seen', seen);
      row.querySelector('.check').classList.toggle('on', seen);
      repaintPass(sh);
    };
    const epTitle = `${displayName(sh)} · ${epTag(sh, season, n)}`;
    rwEl.onclick = () => {
      if (!isSeen(sh, season, n)) { toast('Marquez d’abord l’épisode comme vu'); return; }
      const prev = rewatchOf(sh, season, n);
      setRewatch(sh, season, n, prev + 1); paintRw(); updateSyncStatus(); onChange();
      toastUndo(`🔁 ${epTag(sh, season, n)} : vu ${prev + 2} fois`, () => { setRewatch(sh, season, n, prev); paintRw(); onChange(); });
    };
    onLongPress(rwEl, () => !isSeen(sh, season, n) ? toast('Marquez d’abord l’épisode comme vu') : openRewatchStepper(epTitle, () => rewatchOf(sh, season, n), (c) => setRewatch(sh, season, n, c), () => { paintRw(); onChange(); }));
    const reactBtn = row.querySelector('[data-act="react"]');
    if (reactBtn) reactBtn.onclick = () => {
      const ek = epKey(sh.key, season, n);
      openReactSheet(epTitle, () => epScore(ek), (v) => setEpScore(sh, season, n, v), () => {
        const r = reactOfScore(epScore(ek));
        reactBtn.textContent = r ? r.emoji : '😀'; reactBtn.classList.toggle('has', !!r); onChange();
      });
    };
    const del = row.querySelector('[data-act="delcustom"]');
    if (del) del.onclick = () => { removeCustomEpisode(sh, season, n); render(); };
    const nameEl = row.querySelector('.epname[data-act="open"]');
    if (nameEl) nameEl.onclick = () => { saveShowView(sh, row); openEpisode(sh.key, season, n); };
  });
}

// Offer to mark every earlier aired episode as seen after checking a mid-run episode.
function offerMarkPrevious(sh, prevList, season, n) {
  const cnt = prevList.length;
  const label = epTag(sh, season, n);
  showModal(`<h2>Marquer les épisodes précédents ?</h2>
    <p>Vous avez marqué l'épisode <strong>${label}</strong> comme vu. Voulez-vous aussi marquer les <strong>${cnt}</strong> ${plural(cnt, 'épisode précédent', 'épisodes précédents')} comme ${plural(cnt, 'vu', 'vus')} ?</p>
    <div class="row"><button class="btn ghost" data-close>Non, juste celui-ci</button><button class="btn primary" id="mpGo">Oui, tout marquer avant</button></div>`,
    (root) => {
      root.querySelector('#mpGo').onclick = () => {
        prevList.forEach(p => toggleSeen(sh, p.season, p.n, true));
        // Update the affected rows in place so the page doesn't jump back to the top.
        prevList.forEach(p => {
          const row = document.querySelector('.season-body[data-season="' + p.season + '"] .ep[data-n="' + p.n + '"]');
          if (row) { row.classList.add('seen'); const ck = row.querySelector('.check'); if (ck) ck.classList.add('on'); }
        });
        repaintPass(sh);
        document.querySelectorAll('.season-body[data-season]').forEach(body => {
          const c = document.getElementById(body.id + '_c');
          if (c) c.textContent = body.querySelectorAll('.ep.seen').length + ' / ' + body.querySelectorAll('.ep').length;
        });
        document.querySelectorAll('.season-head').forEach(h => { if (h._update) h._update(); }); // compteurs + « Tout vu / 🔁 Tout revu » + en-tête
        updateSyncStatus(); refreshShowHeader(sh);
        closeModal();
        toast(`${cnt} ${plural(cnt, 'épisode marqué', 'épisodes marqués')} comme ${plural(cnt, 'vu', 'vus')}`);
        if (isShowComplete(sh)) celebrateCompletion(sh);
      };
    });
}

// Saisons telles qu'elles s'affichent : [{ ds (n° affiché), sn (saison TMDB interne), nums: [n° internes des épisodes] }].
// Animé redécoupé : « Saison 3 » affichée = un morceau de la saison TMDB 1.
function displaySeasonsOf(sh, meta) {
  const sm = splitMapOf(sh), out = [];
  const custom = customEpsForShow(sh);
  if (sm) {
    const g = {};
    for (const [n, d] of sm.map) (g[d.s] = g[d.s] || []).push(n);
    for (const ds of Object.keys(g).map(Number).sort((x, y) => x - y)) out.push({ ds, sn: sm.sn, nums: g[ds].sort((x, y) => x - y) });
    return out;
  }
  const id = overrideShowTmdb(sh) || (sh.tvdbId != null ? tmdbCache.map[sh.tvdbId] : null);
  const seasons = new Set(meta ? meta.seasons.map(s => s.n) : []);
  for (const e of custom) seasons.add(e.s);
  for (const sn of Array.from(seasons).sort((x, y) => x - y)) {
    const listed = ((id && tmdbCache.seasons[id + '|' + sn]) || []).map(e => e.n);
    const cnt = meta ? ((meta.seasons.find(x => x.n === sn) || {}).count || 0) : 0;
    const nums = new Set(listed.length ? listed : Array.from({ length: cnt }, (_, i) => i + 1));
    for (const e of custom) if (e.s === sn) nums.add(e.n);
    out.push({ ds: sn, sn, nums: Array.from(nums).sort((x, y) => x - y) });
  }
  return out;
}
// Numéro affiché (saison, épisode) -> clé interne. { s, n, exists, clash, noSeason }.
function displayToInternal(sh, meta, ds, dn) {
  const list = displaySeasonsOf(sh, meta), sm = splitMapOf(sh);
  const cur = list.find(x => x.ds === ds);
  if (sm && !cur) return { noSeason: true, max: list.length };
  if (!cur) return { s: ds, n: dn };
  if (dn <= cur.nums.length && sm) return { s: cur.sn, n: cur.nums[dn - 1], exists: true };
  if (!sm) return { s: cur.sn, n: dn, exists: cur.nums.includes(dn) };
  const n = cur.nums[cur.nums.length - 1] + (dn - cur.nums.length); // après le dernier épisode de ce morceau
  return { s: cur.sn, n, clash: sm.map.has(n) };
}
function addEpisodePrompt(sh, meta, presetSeason) {
  const list = displaySeasonsOf(sh, meta);
  const defSeason = presetSeason != null ? presetSeason : (list.length ? list[list.length - 1].ds : 1);
  const split = !!splitMapOf(sh);
  // Saison redécoupée : numéros affichés 1..N (pas les numéros TMDB internes) ; sinon dernier numéro + 1.
  const nextN = (ds) => { const c = list.find(x => x.ds === ds); return !c ? 1 : split ? c.nums.length + 1 : Math.max(c.nums.length, ...c.nums) + 1; };
  showModal(`<h2>Ajouter un épisode</h2>
    <p>Utile quand le nombre d'épisodes est incorrect (épisode manquant, spécial…).${split ? ' Les numéros sont ceux affichés dans la liste (saison redécoupée).' : ''}</p>
    <div class="modal-fields">
      <label class="field"><span>Saison</span><input class="input" id="aeS" type="number" min="1" ${split ? `max="${list.length}"` : ''} value="${defSeason}"></label>
      <label class="field"><span>Épisode n°</span><input class="input" id="aeN" type="number" min="1" value="${nextN(defSeason)}"></label>
    </div>
    <label class="field"><span>Titre (optionnel)</span><input class="input" id="aeT" placeholder="Titre de l'épisode"></label>
    <label class="check-row"><input type="checkbox" id="aeSeen" checked> Marquer comme vu tout de suite</label>
    <div class="row"><button class="btn ghost" data-close>Annuler</button><button class="btn primary" id="aeGo">Ajouter</button></div>`,
    (root) => {
      root.querySelector('#aeS').oninput = () => { const s = parseInt(root.querySelector('#aeS').value, 10); if (s > 0) root.querySelector('#aeN').value = nextN(s); };
      root.querySelector('#aeGo').onclick = () => {
        const ds = parseInt(root.querySelector('#aeS').value, 10);
        const dn = parseInt(root.querySelector('#aeN').value, 10);
        if (!ds || !dn || ds < 1 || dn < 1) { toast('Saison / épisode invalide'); return; }
        const t = displayToInternal(sh, meta, ds, dn);
        if (t.noSeason) { toast(`Cette série n’a que ${t.max} saisons affichées`); return; }
        if (t.exists) { toast(`L’épisode ${ds}×${pad2(dn)} existe déjà`); return; }
        if (t.clash) { toast(`Le numéro ${ds}×${pad2(dn)} est déjà pris par l’épisode suivant : choisissez le prochain numéro libre`); return; }
        const ok = addCustomEpisode(sh, t.s, t.n, root.querySelector('#aeT').value.trim());
        if (ok && root.querySelector('#aeSeen').checked) toggleSeen(sh, t.s, t.n, true); // pas de coche sur un épisode déjà existant
        closeModal(); render();
        toast(ok ? `Épisode ${ds}×${pad2(dn)} ajouté` : 'Cet épisode existe déjà');
      };
    });
}

// ---- Dates relatives en français (jours LOCAUX : les dates TMDB sont des jours AAAA-MM-JJ, sans heure) ----
const DAYS_FR = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS_FR = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
// Numéro de jour (entier) d'une date AAAA-MM-JJ ; NaN si ce n'est pas une date.
function dayNumOf(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ''));
  return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / MS_DAY) : NaN;
}
function todayDayNum() { const d = new Date(); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / MS_DAY); }
// Nombre de jours entre aujourd'hui et la date (> 0 : à venir, < 0 : passé) ; NaN si date invalide.
const daysFromToday = (dateStr) => dayNumOf(dateStr) - todayDayNum();
// « jeudi 20 nov. » (avec l'année si ce n'est pas l'année en cours) ; withWeekday = false → « 20 nov. ».
function fmtDayLong(dateStr, withWeekday = true) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ''));
  if (!m) return '';
  const wd = DAYS_FR[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()];
  return (withWeekday ? wd + ' ' : '') + (+m[3]) + ' ' + MONTHS_FR[+m[2] - 1] + (+m[1] !== new Date().getFullYear() ? ' ' + m[1] : '');
}
// « aujourd'hui », « demain », « hier », « jeudi » (dans moins de 7 jours), « jeudi dernier » (il y a moins de 7 jours),
// sinon « jeudi 20 nov. ».
function relDay(dateStr) {
  const d = daysFromToday(dateStr);
  if (isNaN(d)) return '';
  if (d === 0) return "aujourd'hui";
  if (d === 1) return 'demain';
  if (d === -1) return 'hier';
  const wd = DAYS_FR[((dayNumOf(dateStr) + 4) % 7 + 7) % 7]; // 1er janv. 1970 = jeudi
  if (d > 1 && d < 7) return wd;
  if (d < -1 && d > -7) return wd + ' dernier';
  return fmtDayLong(dateStr);
}
// « dans 3 jours » / « il y a 2 jours » (« demain », « hier », « aujourd'hui » pour les cas proches).
function inDays(dateStr) {
  const d = daysFromToday(dateStr);
  if (isNaN(d)) return '';
  if (d === 0) return "aujourd'hui";
  if (d === 1) return 'demain';
  if (d === -1) return 'hier';
  const a = Math.abs(d);
  const span = a >= 365 ? `${Math.round(a / 365)} an${Math.round(a / 365) > 1 ? 's' : ''}` : a >= 60 ? `${Math.round(a / 30)} mois` : `${a} jours`;
  return d > 0 ? 'dans ' + span : 'il y a ' + span;
}


//////////////////////// Où regarder : mes plateformes (prefs.myProviders = ids TMDB) ////////////////////////
// Remplace la version de 05-actions.js (ce fichier se charge après, donc celle-ci l'emporte).
const COMMON_PROVIDERS = [[8, 'Netflix'], [119, 'Amazon Prime Video'], [337, 'Disney Plus'], [381, 'Canal+'], [350, 'Apple TV+'], [1899, 'Max'],
  [531, 'Paramount Plus'], [283, 'Crunchyroll'], [415, 'ADN'], [56, 'OCS'], [236, 'France TV'], [234, 'Arte'], [2, 'Apple TV'], [3, 'Google Play Movies']];
const myProviderIds = () => ((prefs().myProviders) || []).map(Number);
// Une plateforme est « à moi » : par id, ou par nom pour les anciennes fiches du cache sans id.
function isMyProvider(x) {
  const ids = myProviderIds(), names = prefs().myProviderNames || {};
  return x.id != null ? ids.includes(Number(x.id)) : ids.some(i => (names[i] || '').toLowerCase() === (x.name || '').toLowerCase());
}
// Vrai si l'œuvre est en streaming sur l'une de mes plateformes (sans requête).
const onMyProviders = (p) => !!(p && (p.flatrate || []).some(isMyProvider));
// ---- 🎵 Musiques : liens vers Tunefind (chansons par épisode / film, avec la scène) et Shazam ; aucune donnée gardée ----
// Adresses Tunefind : /show/<nom>/season-N, /movie/<nom>-<année> (nom = titre anglais / original, minuscules, tirets).
function tfSlug(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
// Titre utilisable pour l'adresse : le premier en alphabet latin (titre original, puis nom de l'export TV Time, en anglais).
const tfTitle = (...names) => names.find(n => n && /[a-z0-9]/i.test(n) && !/[^\u0000-\u024f\s’'–—:!?.,&()-]/.test(n)) || '';
function tfShowUrl(sh, season, orig) {
  const t = tfSlug(tfTitle(orig || originalNameOf(sh), sh.name, displayName(sh)));
  return t ? `https://www.tunefind.com/show/${t}${season ? '/season-' + season : ''}` : '';
}
function tfMovieUrl(m, year) {
  const t = tfSlug(tfTitle(originalTitleOf(m), splitMovieKey(m.name).title, movieDisplayName(m)));
  return t ? `https://www.tunefind.com/movie/${t}${year ? '-' + year : ''}` : '';
}
// what = 'cet épisode' | 'ce film' | 'cette série' ; web = recherche de secours (« Pas trouvé ? »).
function musicBlockHtml(tfUrl, web, what) {
  return `<div class="about-block music-block"><h3>${emojiIcon('🎵')} Musiques</h3>
    <p class="hint">Une chanson vous plaît ? La liste des musiques de ${what}, scène par scène, est sur Tunefind. Shazam la reconnaît pendant qu’elle passe.</p>
    <div class="music-links">${tfUrl ? `<a class="btn sm" href="${esc(tfUrl)}" target="_blank" rel="noopener">${icon('list')} Musiques de ${what} ↗</a>` : ''}
      <a class="btn sm ghost" href="https://www.shazam.com/fr-fr" target="_blank" rel="noopener">${icon('search')} Ouvrir Shazam ↗</a></div>
    <a class="music-alt" href="https://www.google.com/search?q=${encodeURIComponent(web + ' soundtrack')}" target="_blank" rel="noopener">Pas trouvé ? Chercher sur le web ↗</a></div>`;
}
function providersHtml(p) {
  if (!p) return '';
  const chip = (x, mine) => `<span class="prov-chip${mine ? ' mine' : ''}" title="${esc(x.name)}">${x.logo ? `<img src="${IMG(x.logo, 'w92')}" alt="${esc(x.name)}">` : ''}<span>${esc(x.name)}</span></span>`;
  const grp = (title, arr, mine, cls) => arr && arr.length
    ? `<div class="prov-group${cls ? ' ' + cls : ''}"><span class="prov-title">${title}</span><div class="prov-logos">${arr.map(x => chip(x, mine)).join('')}</div></div>` : '';
  const flat = p.flatrate || [], mine = flat.filter(isMyProvider), others = flat.filter(x => !isMyProvider(x));
  const body = mine.length
    ? grp('✓ Sur vos plateformes', mine, true, 'prov-mine') + grp('Aussi en streaming', others, false) + grp('Location', p.rent) + grp('Achat', p.buy)
    : grp('Streaming', flat) + grp('Location', p.rent) + grp('Achat', p.buy);
  if (!body) return '';
  return `<div class="about-block"><h3>Où regarder <span class="src">(FR)</span></h3>${body}
    <div class="prov-actions">${p.link ? `<a class="btn ghost sm" href="${esc(p.link)}" target="_blank" rel="noopener">Voir sur JustWatch ↗</a>` : ''}<button type="button" class="btn ghost sm" data-pickprov>Choisir mes plateformes</button></div></div>`;
}
// Fenêtre de choix : plateformes courantes + celles déjà vues dans les fiches du cache.
function openProviderPicker() {
  const all = new Map(COMMON_PROVIDERS.map(([id, n]) => [id, n]));
  const names = prefs().myProviderNames || {};
  for (const i of myProviderIds()) if (!all.has(i)) all.set(i, names[i] || ('Plateforme ' + i));
  const scan = (c) => { for (const k of Object.keys(c || {})) { const pv = c[k] && c[k].providers; if (pv) for (const x of (pv.flatrate || [])) if (x.id != null && !all.has(Number(x.id))) all.set(Number(x.id), x.name); } };
  scan(tmdbCache.shows); scan(tmdbCache.movieMeta);
  const mine = new Set(myProviderIds());
  showModal(`<h2>Mes plateformes</h2><p class="hint" style="color:var(--muted)">Cochez vos abonnements : ils passent en premier dans « Où regarder ».</p>
    <div class="prov-pick">${[...all].map(([id, n]) => `<label class="check-row" style="display:flex;gap:10px;cursor:pointer;padding:6px 0"><input type="checkbox" data-pid="${id}" ${mine.has(id) ? 'checked' : ''}><span>${esc(n)}</span></label>`).join('')}</div>
    <div class="row"><button class="btn primary" data-close>Terminé</button></div>`, (root) => {
    root.querySelectorAll('[data-pid]').forEach(cb => cb.onchange = () => {
      const ids = [...root.querySelectorAll('[data-pid]')].filter(x => x.checked).map(x => Number(x.dataset.pid));
      const nm = {}; ids.forEach(i => { nm[i] = all.get(i); });
      setPref('myProviders', ids); setPref('myProviderNames', nm);
    });
    root.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => render()));
  });
}
document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('[data-pickprov]')) openProviderPicker(); });

//////////////////////// Plateforme de visionnage : « Vu sur … » (films, séries, épisodes) ////////////////////////
// Codes courts et stables : 'p:<id TMDB>' (nom gardé dans userState.platformNames), 'cinema', 'tv', 'dvd', 't:<texte libre>'.
// userState.showPlatform (showKey), epPlatform (epKey, l'emporte sur la série), moviePlatform (movieName).
// [code, icône dessinée (ICONS), libellé]
const PF_FIXED = [['cinema', 'cinema', 'Cinéma'], ['tv', 'antenna', 'Télévision'], ['dvd', 'disc', 'DVD / Blu-ray']];
function pfProviderName(id) {
  id = Number(id);
  const saved = (userState.platformNames || {})[id];
  if (saved) return saved;
  const c = COMMON_PROVIDERS.find(p => p[0] === id);
  if (c) return c[1];
  return (prefs().myProviderNames || {})[id] || (tmdbCache.providerNames || {})[id] || ('Plateforme ' + id);
}
// Logos des plateformes (chemins TMDB) : tmdbCache.providerLogos (liste TMDB FR, voir loadProviderLogos), sinon ceux
// des fiches « Où regarder » du cache (collecte paresseuse, mémorisée une minute ou jusqu'au remplacement de tmdbCache).
let _pfScan = null; // { src, at, logos: Map(id -> logo), names: Map(nom normalisé -> id) }
const pfNorm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\+/g, 'plus').replace(/[^a-z0-9]/g, '');
function pfScanCache() {
  if (_pfScan && _pfScan.src === tmdbCache && Date.now() - _pfScan.at < 60000) return _pfScan;
  const logos = new Map(), names = new Map();
  const scan = (c) => {
    for (const k of Object.keys(c || {})) {
      const pv = c[k] && c[k].providers; if (!pv) continue;
      for (const g of ['flatrate', 'rent', 'buy']) for (const x of (pv[g] || [])) {
        if (!x || x.id == null) continue;
        const id = Number(x.id), n = pfNorm(x.name);
        if (x.logo && !logos.has(id)) logos.set(id, x.logo);
        if (n && !names.has(n)) names.set(n, id);
      }
    }
  };
  scan(tmdbCache.shows); scan(tmdbCache.movieMeta);
  return (_pfScan = { src: tmdbCache, at: Date.now(), logos, names });
}
function pfProviderLogo(id) {
  id = Number(id);
  const L = tmdbCache.providerLogos;
  if (L && L[id]) return L[id];
  return pfScanCache().logos.get(id) || null;
}
// Liste des plateformes TMDB (FR) : au plus une fois tous les 30 jours, une seule requête à la fois, silencieuse
// (pas de clé, hors-ligne : on garde les pastilles). Résout true si de nouveaux logos sont arrivés.
let _pfLogoReq = null, _pfLogoFailAt = 0;
function loadProviderLogos() {
  if (tmdbCache.providerLogos && Date.now() - (tmdbCache.providerLogosAt || 0) < 30 * 86400000) return Promise.resolve(false);
  if (_pfLogoReq) return _pfLogoReq;
  if (!hasKey() || Date.now() - _pfLogoFailAt < 10 * 60000) return Promise.resolve(false);
  _pfLogoReq = (async () => {
    try {
      const res = await Promise.all(['movie', 'tv'].map(t => tmdbFetch(`/watch/providers/${t}?watch_region=FR`)));
      const logos = {}, names = {};
      for (const r of res) for (const x of ((r && r.results) || [])) {
        if (!x || x.provider_id == null) continue;
        if (x.logo_path) logos[x.provider_id] = x.logo_path;
        if (x.provider_name) names[x.provider_id] = x.provider_name;
      }
      if (!Object.keys(logos).length) { _pfLogoFailAt = Date.now(); return false; }
      tmdbCache.providerLogos = logos; tmdbCache.providerNames = names; tmdbCache.providerLogosAt = Date.now();
      scheduleSaveCache();
      return true;
    } catch { _pfLogoFailAt = Date.now(); return false; }
    finally { _pfLogoReq = null; }
  })();
  return _pfLogoReq;
}
// Retrouve un code à partir d'un nom (« Netflix », « Disney+ », « Cinéma »…) ; '' si inconnu.
function pfCodeFromName(name) {
  const n = pfNorm(name); if (!n) return '';
  const f = PF_FIXED.find(x => pfNorm(x[2]) === n || x[0] === n); if (f) return f[0];
  const c = COMMON_PROVIDERS.find(p => pfNorm(p[1]) === n); if (c) return 'p:' + c[0];
  for (const src of [userState.platformNames, prefs().myProviderNames, tmdbCache.providerNames])
    for (const id of Object.keys(src || {})) if (pfNorm(src[id]) === n) return 'p:' + id;
  const id = pfScanCache().names.get(n);
  return id != null ? 'p:' + id : '';
}
// Couleur de repli : couleur de marque connue, sinon teinte stable dérivée du nom.
const PF_COLORS = { 8: '#E50914', 119: '#00A8E1', 337: '#113CCF', 381: '#000', 350: '#000', 1899: '#002BE7', 531: '#0064FF',
  283: '#F47521', 415: '#0096FF', 56: '#FF6600', 236: '#1E2A78', 234: '#FA481C' };
function pfColor(name, id) {
  if (id != null && PF_COLORS[id]) return PF_COLORS[id];
  let h = 0; for (const ch of (pfNorm(name) || '?')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360}, 55%, 40%)`;
}
function pfInitials(name) {
  const w = String(name || '').trim().split(/[\s\-_/.]+/).filter(Boolean);
  if (!w.length) return '?';
  const first = (s) => Array.from(s)[0] || '';
  return (w.length > 1 ? first(w[0]) + first(w[1]) : first(w[0]) + (/\+$/.test(w[0]) && w[0].length > 1 ? '+' : '')).toUpperCase();
}
const pfBox = (size) => `width:${size}px;height:${size}px;border-radius:${Math.round(size * .25)}px`;
function pfInitBadge(name, size, id) {
  return `<span class="pf-badge pf-init" style="${pfBox(size)};background:${pfColor(name, id)};font-size:calc(${(size * .42).toFixed(1)}px * var(--fs, 1))"${id != null ? ` data-pfid="${Number(id)}" data-pfsz="${size}"` : ''} aria-hidden="true">${esc(pfInitials(name))}</span>`;
}
const pfIconBadge = (name, size) => `<span class="pf-badge pf-ic" style="width:${size}px;height:${size}px" aria-hidden="true">${icon(name)}</span>`;
// Pastille d'une plateforme : vrai logo pour 'p:<id>' (sinon initiales sur fond coloré), icône dessinée pour
// Cinéma / Télévision / DVD, logo ou icône 📺 pour le texte libre (« Netflix » tapé à la main garde son logo).
function pfBadgeHtml(code, size = 20) {
  if (!code || typeof code !== 'string') return '';
  if (code.startsWith('p:')) {
    const id = Number(code.slice(2)), logo = pfProviderLogo(id);
    if (logo) return `<img class="pf-logo" src="${esc(IMG(logo, 'w92'))}" width="${size}" height="${size}" style="${pfBox(size)}" loading="lazy" alt="" data-pfid="${id}" data-pfsz="${size}">`;
    return pfInitBadge(pfProviderName(id), size, id);
  }
  if (code.startsWith('t:')) {
    const c = pfCodeFromName(code.slice(2));
    return c ? pfBadgeHtml(c, size) : pfIconBadge('tv', size);
  }
  const f = PF_FIXED.find(x => x[0] === code);
  return pfIconBadge(f ? f[1] : 'tv', size);
}
// Même pastille à partir d'un simple nom (profil d'un ami : seul le libellé est publié).
function pfNameBadgeHtml(name, size = 16) {
  if (!name) return '';
  const c = pfCodeFromName(name);
  return c ? pfBadgeHtml(c, size) : pfInitBadge(name, size);
}
// Logos arrivés après l'affichage : remplace les pastilles d'initiales de root par les images.
function pfRefreshLogos(root) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('.pf-init[data-pfid]').forEach(el => {
    if (pfProviderLogo(el.dataset.pfid)) el.outerHTML = pfBadgeHtml('p:' + el.dataset.pfid, +el.dataset.pfsz || 20);
  });
}
// Libellé affichable d'un code ('' si vide).
function pfLabel(code) {
  if (!code || typeof code !== 'string') return '';
  if (code.startsWith('p:')) return pfProviderName(code.slice(2));
  if (code.startsWith('t:')) return code.slice(2);
  const f = PF_FIXED.find(x => x[0] === code);
  return f ? f[2] : code;
}
const pfSame = (a, b) => !!a && !!b && pfLabel(a).toLowerCase() === pfLabel(b).toLowerCase();
const showPlatformOf = (skey) => (userState.showPlatform || {})[skey] || '';
const epOwnPlatformOf = (k) => (userState.epPlatform || {})[k] || '';
const moviePlatformOf = (name) => (userState.moviePlatform || {})[name] || '';
// Enregistre (ou efface si code vide) dans userState[mapName] (créé s'il manque : ancienne sauvegarde).
function setPlatformCode(mapName, key, code) {
  if (!userState[mapName] || typeof userState[mapName] !== 'object') userState[mapName] = {};
  if (code) userState[mapName][key] = code; else delete userState[mapName][key];
  scheduleSaveState();
}
// Liste de choix (fenêtre du bas, même style que « ⋯ Plus ») : mes plateformes, les autres, Cinéma / Télévision / DVD,
// « Autre… » (texte libre) et « Effacer ». onPick(code) ; code '' = effacer. opts = { hint, clearLabel }.
function openPlatformSheet(title, cur, onPick, opts = {}) {
  const mineIds = myProviderIds(), names = prefs().myProviderNames || {};
  const items = [];
  const prov = (id, nm) => items.push({ code: 'p:' + id, label: nm, id });
  const curId = cur && cur.startsWith('p:') ? Number(cur.slice(2)) : null;
  if (mineIds.length) { items.push({ sec: 'Mes plateformes' }); mineIds.forEach(i => prov(i, names[i] || pfProviderName(i))); }
  const others = COMMON_PROVIDERS.filter(([i]) => !mineIds.includes(i));
  if (curId != null && !mineIds.includes(curId) && !others.some(([i]) => i === curId)) others.unshift([curId, pfLabel(cur)]); // plateforme choisie hors de la liste
  if (others.length) { items.push({ sec: mineIds.length ? 'Autres plateformes' : 'Plateformes' }); others.forEach(([i, n]) => prov(i, n)); }
  items.push({ sec: 'Ailleurs' });
  PF_FIXED.forEach(([c, , l]) => items.push({ code: c, label: l }));
  const isText = !!(cur && cur.startsWith('t:'));
  items.push({ code: 't:', ico: 'edit', label: isText ? 'Autre : ' + cur.slice(2) : 'Autre…', text: true });
  if (cur) items.push({ code: '', ico: 'trash', label: opts.clearLabel || 'Effacer', danger: true });
  const itemHtml = (it, i) => {
    if (it.sec) return `<div class="sheet-sec">${esc(it.sec)}</div>`;
    const on = it.text ? isText : (!!it.code && it.code === cur);
    return `<button type="button" class="sheet-item${on ? ' on' : ''}${it.danger ? ' danger' : ''}" data-i="${i}"${it.danger ? '' : ` role="radio" aria-checked="${on}"`}>
      <span class="si-ico">${it.ico ? pfIconBadge(it.ico, 28) : pfBadgeHtml(it.code, 28)}</span><span class="si-txt">${esc(it.label)}</span>${on ? `<span class="si-check">${icon('check')}</span>` : ''}</button>`;
  };
  showModal(`<h2>${icon('tv')} ${esc(title)}</h2>${opts.hint ? `<p class="hint">${esc(opts.hint)}</p>` : ''}
    <div class="sheet-list pf-sheet" role="radiogroup">${items.map(itemHtml).join('')}</div>
    <div class="row"><button class="btn ghost" data-close>Fermer</button></div>`,
    (root) => {
      sheetStyle(root);
      // Logos téléchargés pendant que la liste est ouverte : mis à jour sur place.
      loadProviderLogos().then(ok => { if (ok) pfRefreshLogos(document); });
      root.querySelectorAll('.sheet-item').forEach(b => b.onclick = () => {
        const it = items[+b.dataset.i];
        if (it.text) { openPlatformText(title, isText ? cur.slice(2) : '', onPick); return; }
        if (it.id != null) { if (!userState.platformNames || typeof userState.platformNames !== 'object') userState.platformNames = {}; userState.platformNames[it.id] = it.label; }
        closeModal(); onPick(it.code);
      });
    });
}
// « Autre… » : petite saisie libre (40 caractères).
function openPlatformText(title, val, onPick) {
  showModal(`<h2>${icon('edit')} Autre plateforme</h2>
    <p class="hint">${esc(title)}</p>
    <input class="input" id="pfText" maxlength="40" placeholder="Ex. : Molotov, chez des amis…" autocomplete="off" value="${esc(val)}">
    <div class="row"><button class="btn ghost" data-close>Annuler</button><button class="btn primary" id="pfTextOk">Enregistrer</button></div>`,
    (root) => {
      const input = root.querySelector('#pfText');
      const done = () => { const v = input.value.replace(/\s+/g, ' ').trim().slice(0, 40); closeModal(); if (v) onPick('t:' + v); };
      root.querySelector('#pfTextOk').onclick = done;
      input.onkeydown = (e) => { if (e.key === 'Enter') done(); };
      setTimeout(() => { try { input.focus(); } catch {} }, 60);
    });
}
// Ligne « 📺 Vu sur Netflix ✎ » des fiches ; code vide = « Où l'avez-vous vu ? » en grisé ; inherited = plateforme de la série
// (fiche épisode sans plateforme propre).
function pfLineHtml(code, inherited) {
  const c = code || inherited;
  if (!c) return `<button type="button" class="pf-line" data-pf>${icon('tv')} Où l’avez-vous vu ?</button>`;
  return `<button type="button" class="pf-line set" data-pf>${pfBadgeHtml(c, 20)} <span>Vu sur <b>${esc(pfLabel(c))}</b>${code ? '' : ' <span class="pf-inh">(comme la série)</span>'}</span> <span class="pf-edit" aria-hidden="true">✎</span></button>`;
}
// Petit rappel dans la liste des épisodes : épisode dont la plateforme propre diffère de celle de la série (masqué si non vu, CSS).
function epPfTagHtml(sh, k) {
  const own = epOwnPlatformOf(k);
  if (!own || pfSame(own, showPlatformOf(sh.key))) return '';
  return ` <span class="pf-tag" title="Vu sur ${esc(pfLabel(own))}">${pfBadgeHtml(own, 14)}<span>${esc(pfLabel(own))}</span></span>`;
}
// Fiche série : la ligne n'a de sens qu'avec au moins un épisode vu (repeinte par refreshShowHeader).
function paintShowPf(sh) {
  const slot = document.querySelector('#app #pfSlot');
  if (!slot || slot.dataset.show !== sh.key) return;
  const want = sh.seenKeys.size ? pfLineHtml(showPlatformOf(sh.key)) : '';
  if (slot.innerHTML !== want) slot.innerHTML = want;
}
function openShowPlatformSheet(sh, after) {
  const name = displayName(sh);
  openPlatformSheet(name, showPlatformOf(sh.key), (code) => {
    setPlatformCode('showPlatform', sh.key, code);
    toast(code ? `📺 ${name} : ${pfLabel(code)}` : 'Plateforme effacée');
    (after || render)();
  }, { hint: 'Sur quelle plateforme regardez-vous cette série ? (vaut pour tous les épisodes)' });
}
function openEpPlatformSheet(sh, season, n, after) {
  const k = epKey(sh.key, season, n), inh = showPlatformOf(sh.key);
  openPlatformSheet(`${displayName(sh)} · ${epTag(sh, season, n)}`, epOwnPlatformOf(k), (code) => {
    if (pfSame(code, inh)) code = ''; // même plateforme que la série : rien de propre à l'épisode
    setPlatformCode('epPlatform', k, code);
    (after || render)();
  }, { hint: 'Pour cet épisode seulement' + (inh ? ` (la série : ${pfLabel(inh)})` : ''), clearLabel: inh ? `Effacer (revenir à ${pfLabel(inh)}, comme la série)` : 'Effacer' });
}
function openMoviePlatformSheet(name, after) {
  const m = (DATA.movies || []).concat(userState.customMovies || []).find(x => x.name === name);
  const title = m ? movieDisplayName(m) : name;
  openPlatformSheet(title, moviePlatformOf(name), (code) => {
    setPlatformCode('moviePlatform', name, code);
    toast(code ? `📺 ${title} : ${pfLabel(code)}` : 'Plateforme effacée');
    (after || render)();
  }, { hint: 'Où avez-vous vu ce film ?' });
}
// Après un « vu » : « 📺 Où ? » dans le message du bas (voir queuePlatformOffer, 02-etat.js).
// Série (commencée ou non) : seulement sans plateforme, au plus une fois par série et par session.
const _pfOffered = new Set();
function offerShowPlatform(sh, season, n) {
  if (!sh || showPlatformOf(sh.key) || _pfOffered.has(sh.key)) return;
  _pfOffered.add(sh.key);
  queuePlatformOffer(() => openShowPlatformSheet(sh), `✓ ${displayName(sh)} · ${epTag(sh, season, n)} vu`);
}
// Épisode coché « vu » sans plateforme propre : il reprend celle de l'épisode vu juste avant (ordre saison / épisode),
// si celui-ci en a une différente de la série (ex. série sur Netflix, saison 4 sur Canal+ : on ne la remet pas à chaque épisode).
function prevEpPlatform(sh, season, n) {
  const k = epKey(sh.key, season, n);
  let best = null, bs = -1, bn = -1;
  for (const kk of sh.seenKeys) {
    if (kk === k) continue;
    const p = kk.split('|'), s = +p[p.length - 2], e = +p[p.length - 1];
    if (s <= 0 && season > 0) continue; // épisodes spéciaux : pas un « précédent »
    if ((s < season || (s === season && e < n)) && (s > bs || (s === bs && e > bn))) { bs = s; bn = e; best = kk; }
  }
  const code = best ? epOwnPlatformOf(best) : '';
  return code && !pfSame(code, showPlatformOf(sh.key)) ? code : '';
}
function inheritEpPlatform(sh, season, n) {
  const k = epKey(sh.key, season, n);
  if (!sh || epOwnPlatformOf(k)) return '';
  const code = prevEpPlatform(sh, season, n);
  if (code) setPlatformCode('epPlatform', k, code);
  return code;
}
// Décoché : on retire la plateforme si c'est celle reprise de l'épisode précédent (elle sera reprise à nouveau au prochain « vu »).
function dropInheritedEpPlatform(sh, season, n) {
  const k = epKey(sh.key, season, n), own = epOwnPlatformOf(k);
  if (own && own === prevEpPlatform(sh, season, n)) setPlatformCode('epPlatform', k, '');
}
function offerMoviePlatform(name) {
  if (moviePlatformOf(name)) return;
  queuePlatformOffer(() => openMoviePlatformSheet(name), '✓ Film marqué comme vu');
}
// Statistiques « Par plateforme » : films vus et épisodes vus (plateforme de l'épisode, sinon celle de sa série),
// regroupés par libellé (« Netflix » choisi dans la liste ou tapé à la main = une seule ligne), du plus grand au plus petit.
// shows = itérable de séries ({ key, seenKeys }), movies = tous les films (seuls les vus comptent).
function platformCounts(shows, movies) {
  const rows = new Map();
  let noneEps = 0, noneMovies = 0;
  const sp = userState.showPlatform || {}, ep = userState.epPlatform || {}, mp = userState.moviePlatform || {};
  const add = (code, f) => {
    if (typeof code !== 'string') return;
    const l = pfLabel(code), k = l.toLowerCase();
    const r = rows.get(k) || { label: l, code, eps: 0, movies: 0 };
    if (!r.code.startsWith('p:') && code.startsWith('p:')) r.code = code; // pour le logo : le code TMDB l'emporte
    r[f]++; rows.set(k, r);
  };
  for (const sh of shows) for (const k of sh.seenKeys) { const c = ep[k] || sp[sh.key]; if (c) add(c, 'eps'); else noneEps++; }
  const seenNames = new Set();
  for (const m of movies || []) {
    if (!m || seenNames.has(m.name) || movieStatus(m) !== 'watched') continue;
    seenNames.add(m.name);
    const c = mp[m.name]; if (c) add(c, 'movies'); else noneMovies++;
  }
  const list = [...rows.values()].sort((a, b) => (b.eps + b.movies) - (a.eps + a.movies) || a.label.localeCompare(b.label));
  return { list, noneEps, noneMovies };
}

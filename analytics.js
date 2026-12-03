const intensityBands = [
  ["baixa", "Baixa", "#86d5b0"], ["media", "Média", "#e4c075"],
  ["alta", "Alta", "#ee9985"], ["unset", "Sem dado", "#788581"],
];
const popularityBands = [
  ["classic", "Clássicas", "#dbbc75"], ["common", "Comuns", "#83b4d5"],
  ["rare", "Raras", "#b59cda"],
];

function repertoireHealth(culto, ids, analysis) {
  const songs = [...new Set(ids)].map(getSong).filter(Boolean);
  const health = {
    total: songs.length, notes: [], repeated: [], unavailable: [], released: [],
    affinity: new Map(), synergy: new Map(),
  };
  if (!songs.length) return health;
  const affinityWeights = { "very-high": 1, high: .78, medium: .5, low: .12 };
  const affinitiesBySong = songs.map(song => new Map(
    computeSongMemberInsights(song.id, culto).members.map(({member, affinity}) => [member.id, affinityWeights[affinity]]),
  ));
  const members = getAgendaMembers(culto);
  members.forEach(({id}) => health.affinity.set(id, avg(affinitiesBySong.map(scores => scores.get(id)))));
  health.synergy = repertoireSynergy(songs);

  if (!analysis) return health;
  health.intensity = analysis.intensityCounts;
  health.popularity = analysis.popCounts;
  const comparison = historico.filter(ev => ev.dataObj && ev.dataObj < today() &&
    ev.dataObj < culto.dataObj && ev.musicas.length).sort((a, b) => b.dataObj - a.dataObj).slice(0, 4);
  const recentSongs = new Set(comparison.flatMap(ev => ev.musicas));
  health.compared = comparison.length;
  for (const song of songs) {
    if (recentSongs.has(song.id)) health.repeated.push(song.titulo);
    if (getSongStatus(song.id, culto).status !== "available") {
      health.unavailable.push(song.titulo);
    } else {
      const last = getLastPlayedBefore(song.id, culto.dataObj);
      if (last && daysBetween(last, culto.dataObj) <= COOLDOWN_DAYS + 7) health.released.push(song.titulo);
    }
  }
  if (health.unavailable.length) health.notes.push("Revise a disponibilidade de " + health.unavailable.join(", ") + ".");
  if (health.intensity.alta > 1) health.notes.push("Há " + health.intensity.alta + " músicas de intensidade alta. Considere intercalar uma mais leve.");
  if (health.repeated.length >= songs.length / 2) health.notes.push("Já passaram pelos cultos recentes: " + health.repeated.join(", ") + ".");
  if (members.length && analysis.familiarity < .4) health.notes.push("A escala tem pouca familiaridade com este repertório. Priorize a passagem das músicas no ensaio.");
  if ((health.popularity.rare || 0) > songs.length / 2) health.notes.push("Predominam músicas raras. Combine entradas e transições com a equipe.");
  if (analysis.renewal < .3) health.notes.push("Renovação baixa. Uma música menos frequente pode variar o repertório.");
  if (health.released.length) health.notes.push("Na primeira semana após a liberação: " + health.released.join(", ") + ".");
  if (!health.notes.length) {
    health.notes.push(comparison.length && !health.repeated.length
      ? "Nenhuma faixa se repete nos últimos " + comparison.length + " cultos com repertório."
      : "A seleção não apresenta alertas de intensidade ou disponibilidade.");
  }
  return health;
}

function repertoireSynergy(songs) {
  if (songs.length < 2) return new Map();
  const songIds = new Set(songs.map(song => song.id));
  const totals = new Map(songs.map(song => [song.id, 0]));
  const asOf = today();
  const pairKey = (first, second) => first < second ? first + "/" + second : second + "/" + first;
  const pairCounts = new Map();
  historico.filter(event => event.dataObj && event.dataObj < asOf).forEach(event => {
    const idsInEvent = [...new Set(event.musicas || [])].filter(id => songIds.has(id));
    for (let index = 0; index < idsInEvent.length; index++) for (let next = index + 1; next < idsInEvent.length; next++) {
      const key = pairKey(idsInEvent[index], idsInEvent[next]);
      pairCounts.set(key, (pairCounts.get(key) || 0) + 1);
    }
  });
  const maxPairCount = Math.max(0, ...pairCounts.values());
  for (let index = 0; index < songs.length; index++) for (let next = index + 1; next < songs.length; next++) {
    const first = songs[index], second = songs[next];
    const count = pairCounts.get(pairKey(first.id, second.id)) || 0;
    const shared = first.categorias.filter(category => second.categorias.includes(category)).length;
    const categoryScore = first.categorias.length && second.categorias.length
      ? shared / new Set([...first.categorias, ...second.categorias]).size : 0;
    const score = (maxPairCount ? .7 * count / maxPairCount : 0) + .3 * categoryScore;
    totals.set(first.id, totals.get(first.id) + score);
    totals.set(second.id, totals.get(second.id) + score);
  }
  return new Map([...totals].map(([id, total]) => [id, Math.round(100 * total / (songs.length - 1))]));
}

function analyticsPanel(title, className = "") {
  const section = document.createElement("section");
  section.className = "analytics-panel " + className;
  const heading = document.createElement("h3");
  heading.textContent = title;
  section.append(heading);
  return section;
}

function distribution(label, counts, bands) {
  const box = div("distribution");
  const bar = div("distribution-bar");
  bar.setAttribute("aria-hidden", "true");
  const legend = div("distribution-legend");
  box.append(div("distribution-title", label), bar, legend);
  for (const [key, name, color] of bands) {
    const count = counts[key] || 0;
    if (!count) continue;
    const segment = document.createElement("i");
    segment.style.flex = count;
    segment.style.backgroundColor = color;
    bar.append(segment);
    const item = div("legend-item", name + " · " + count);
    item.style.setProperty("--swatch", color);
    legend.append(item);
  }
  return box;
}

// Reconstitui a disponibilidade antes de aplicar filtros de período ou de escala.
function historyRecords(events, asOf) {
  const releaseDays = new Map();
  const records = [];
  for (const event of events.filter(ev => ev.dataObj && ev.dataObj < asOf && ev.musicas.length)
    .sort((a, b) => a.dataObj - b.dataObj)) {
    const songs = [...new Set(event.musicas)].map(getSong).filter(Boolean);
    if (!songs.length) continue;
    const date = event.dataObj;
    const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
    const eligible = [...releaseDays].filter(([, release]) => release <= day).map(([id]) => id);
    const tracks = songs.map(song => {
      const release = releaseDays.get(song.id);
      releaseDays.set(song.id, day + COOLDOWN_DAYS + 1);
      return { song, debut: release === undefined, waitDays: day >= release ? day - release : null };
    });
    const headers = [...new Set(getHeaderIds(event))].filter(id => getMember(id));
    const members = getAgendaMembers(event).map(member => member.id);
    records.push({ event, members, headers, tracks, eligible });
  }
  return records;
}

function historySlice(records, memberId, start, end) {
  return records.filter(({event, members}) =>
    (!start || event.dataObj >= start) && event.dataObj < end && (!memberId || members.includes(memberId)));
}

function summarizeHistory(records) {
  const waits = new Map();
  const intensity = {}, popularity = {};
  for (const { tracks } of records) {
    for (const { song, waitDays } of tracks) {
      const level = song.intensidade || "unset";
      intensity[level] = (intensity[level] || 0) + 1;
      const tier = getPopularity(song.id).nivel;
      popularity[tier] = (popularity[tier] || 0) + 1;
      if (waitDays !== null) {
        const tally = waits.get(song.id) || { song, days: 0, returns: 0 };
        tally.days += waitDays;
        tally.returns++;
        waits.set(song.id, tally);
      }
    }
  }
  const delays = [...waits.values()].map(row => ({ ...row, mean: row.days / row.returns }))
    .sort((a,b) => a.mean - b.mean || b.returns - a.returns || a.song.titulo.localeCompare(b.song.titulo, "pt-BR"));
  return { intensity, popularity, delays };
}

function historyChoicePatterns(selected, memberId) {
  const pairs = new Map();
  const songs = new Map(musicas.map(song => [song.id, song]));
  for (const { headers, eligible, tracks } of selected) {
    const chosen = new Set(tracks.map(track => track.song.id));
    for (const id of headers) {
      if (memberId && memberId !== id) continue;
      // Também conta o culto em que o header preferiu outra música.
      for (const songId of eligible) {
        const key = id + "/" + songId;
        const pair = pairs.get(key) || { member: getMember(id), song: songs.get(songId), hits: 0, chances: 0 };
        pair.chances++;
        if (chosen.has(songId)) pair.hits++;
        pairs.set(key, pair);
      }
    }
  }
  return [...pairs.values()].filter(pair => pair.hits >= 2)
    .sort((a, b) => b.hits / b.chances - a.hits / a.chances || b.hits - a.hits ||
      a.member.nome.localeCompare(b.member.nome, "pt-BR") || a.song.titulo.localeCompare(b.song.titulo, "pt-BR"));
}

function analyticsSelect(label, options, value) {
  const field = document.createElement("label");
  field.append(label);
  const select = document.createElement("select");
  select.className = "select";
  for (const [key, text] of options) select.add(new Option(text, key));
  select.value = value;
  field.append(select);
  return { field, select };
}

function historyCover(song) {
  const cover = document.createElement("span");
  cover.className = "history-cover";
  cover.innerHTML = songArtworkHTML(song, "history-cover-img");
  cover.title = song.titulo;
  return cover;
}

function historyPortrait(member) {
  const img = document.createElement("img");
  img.className = "history-avatar";
  img.src = memberImg(member);
  img.alt = member.nome;
  img.title = member.nome;
  img.loading = "lazy";
  img.onerror = () => { img.onerror = null; img.src = "integrantes/default.jpeg"; };
  return img;
}

function historyInsightList(panel, rows, render, empty) {
  if (!rows.length) { panel.append(div("pattern-empty", empty)); return; }
  const first = div("pattern-grid");
  rows.slice(0, 4).forEach(row => first.append(render(row)));
  panel.append(first);
  if (rows.length > 4) {
    const extra = document.createElement("details"), summary = document.createElement("summary");
    summary.textContent = "Ver mais (" + (rows.length - 4) + ")";
    extra.append(summary);
    extra.addEventListener("toggle", () => {
      if (extra.open && extra.childElementCount === 1) {
        const grid = div("pattern-grid");
        rows.slice(4).forEach(row => grid.append(render(row)));
        extra.append(grid);
      }
    });
    panel.append(extra);
  }
}

function insightPanel(title, explanation) {
  const panel = analyticsPanel(title, "history-patterns");
  const help = document.createElement("details");
  help.className = "pattern-help";
  const toggle = document.createElement("summary");
  toggle.textContent = "ⓘ";
  toggle.setAttribute("aria-label", "Como ler “" + title + "”");
  help.append(toggle, div("pattern-explanation", explanation));
  panel.append(help);
  return panel;
}

function releaseInsights(delays) {
  const panel = insightPanel("Espera média após liberar", "Os dias contam da liberação até o próximo culto com a música. O símbolo de repetição mostra quantas voltas entraram na média.");
  historyInsightList(panel, delays, ({song, mean, returns}) => {
    const row = div("pattern-tile");
    const name = document.createElement("strong");
    name.textContent = song.titulo;
    const copy = div("pattern-copy");
    const sample = document.createElement("span");
    sample.className = "pattern-sample";
    sample.title = returns + (returns === 1 ? " volta ao repertório" : " voltas ao repertório");
    sample.setAttribute("aria-label", sample.title);
    sample.innerHTML = musicIcon("repeat") + returns;
    copy.append(name, sample);
    const days = mean.toLocaleString("pt-BR", {maximumFractionDigits: 1});
    row.append(historyCover(song), div("pattern-value", days + (mean === 1 ? " dia" : " dias")), copy);
    return row;
  }, "Sem retornos após a liberação neste período.");
  return panel;
}

function choiceInsights(pairs) {
  const panel = insightPanel("Escolhas recorrentes", "A fração mostra as escolhas do header entre os cultos em que a música estava livre. Cultos com mais de um header contam para cada um deles.");
  historyInsightList(panel, pairs, ({member, song, hits, chances}) => {
    const row = div("pattern-tile");
    const copy = div("pattern-copy"), name = document.createElement("strong");
    name.textContent = song.titulo;
    const byline = div("pattern-member");
    byline.append(historyPortrait(member), document.createTextNode(member.nome));
    copy.append(name, byline);
    const tally = div("pattern-value", hits + "/" + chances);
    tally.title = hits + " escolhas em " + chances + " oportunidades";
    tally.setAttribute("aria-label", tally.title);
    const meter = document.createElement("i");
    meter.style.width = 100 * hits / chances + "%";
    tally.append(meter);
    row.append(historyCover(song), tally, copy);
    return row;
  }, "Sem escolhas recorrentes neste período.");
  return panel;
}

function historyTimeline(records) {
  const panel = analyticsPanel("Cultos do período", "history-timeline");
  let offset = records.length;
  const list = div("history-events");
  const more = button("Ver cultos anteriores", "ghost-button", () => {
    const next = list.childElementCount;
    appendPage();
    list.children[next]?.querySelector("summary").focus();
  });
  function appendPage() {
    const start = Math.max(0, offset - 3);
    for (const {event, tracks, members} of records.slice(start, offset).reverse()) {
      const item = document.createElement("details");
      const summary = document.createElement("summary");
      const date = document.createElement("strong");
      date.textContent = formatDateCompact(event.dataObj);
      const covers = document.createElement("span");
      covers.className = "history-covers";
      covers.setAttribute("aria-hidden", "true");
      for (const {song} of tracks) covers.append(historyCover(song));
      const roster = document.createElement("span");
      roster.className = "history-roster";
      members.forEach(id => roster.append(historyPortrait(getMember(id))));
      summary.append(date, covers, roster);
      const songs = document.createElement("ol");
      tracks.forEach(({song}) => {
        const li = document.createElement("li");
        const open = button("", "history-track-link", () => openSongDetail(song, event));
        const copy = document.createElement("span"), title = document.createElement("strong");
        title.textContent = song.titulo;
        const artist = document.createElement("small");
        artist.textContent = song.artista;
        copy.append(title, artist);
        open.append(historyCover(song), copy);
        li.append(open);
        songs.append(li);
      });
      item.append(summary, songs);
      list.append(item);
    }
    offset = start;
    more.hidden = !offset;
  }
  panel.append(list, more);
  appendPage();
  return panel;
}

function historyMetricAverages(scores) {
  return Object.fromEntries(repertoireMetrics.map(({key}) => {
    const values = scores.map(score => score[key]).filter(Number.isFinite);
    return [key, values.length ? Math.round(100 * avg(values)) : null];
  }));
}

function historyMetricReport(records, selected, memberId) {
  const buckets = new Map();
  for (const { event, members, headers, tracks } of selected) {
    const priorEvents = records.filter(record => record.event.dataObj < event.dataObj).map(record => record.event);
    const songs = tracks.map(track => track.song);
    const roster = (memberId ? [memberId] : members).map(getMember).filter(Boolean);
    const scores = repertoireScores({
      songs, members: roster, memberSongStats: buildMemberSongStats(songs, roster, priorEvents),
      pastEvents: priorEvents, date: event.dataObj, memberId, creditRenewal: !memberId || headers.includes(memberId),
      blockedShare: tracks.filter(t => !t.debut && t.waitDays === null).length / tracks.length,
    });
    const date = event.dataObj;
    const month = date.getFullYear() * 12 + date.getMonth();
    if (!buckets.has(month)) buckets.set(month, []);
    buckets.get(month).push(scores);
  }
  const months = [];
  for (let key = Math.min(...buckets.keys()); key <= Math.max(...buckets.keys()); key++) {
    const events = buckets.get(key) || [];
    const values = historyMetricAverages(events);
    months.push({ date: new Date(Math.floor(key / 12), key % 12, 1), count: events.length, values });
  }
  return {months, average: historyMetricAverages([...buckets.values()].flat())};
}

function monthlyChart({months, average}, member, days) {
  const panel = analyticsPanel("Indicadores mensais", "monthly-chart");
  const monthName = month => month.date.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const latest = months[months.length - 1];
  const baseline = days ? "média dos últimos " + days + " dias" : "média de todo o histórico";
  const context = div("chart-context");
  context.append(member ? historyPortrait(member) : div("chart-group-icon"));
  if (!member) context.firstChild.innerHTML = musicIcon("people");
  context.append(document.createTextNode((member?.nome || "Toda a equipe") + " · Média por culto"));
  const legend = div("chart-legend");
  const graph = div("chart-plot");
  const axis = div("chart-scale");
  axis.setAttribute("aria-hidden", "true");
  for (const value of ["100%", "50%", "0%"]) axis.append(div("", value));
  const viewport = div("chart-scroll");
  viewport.tabIndex = 0;
  viewport.setAttribute("role", "region");
  viewport.setAttribute("aria-label", "Evolução mensal dos quatro indicadores");
  const columns = div("chart-columns");
  viewport.append(columns);
  graph.append(axis, viewport);
  for (const month of months) {
    const column = div("chart-month");
    const description = month.count ? repertoireMetrics.map(({key, label}) =>
      label + " " + (month.values[key] == null ? "sem dados" : month.values[key] + "%")).join(", ") : "Sem cultos";
    column.title = monthName(month) + " · " + description;
    column.setAttribute("role", "img");
    column.setAttribute("aria-label", column.title);
    const bars = div("chart-bars");
    if (!month.count) bars.textContent = "—";
    else for (const metric of repertoireMetrics) {
      const bar = document.createElement("i");
      bar.style.height = (month.values[metric.key] ?? 0) + "%";
      bar.style.background = metric.color;
      bars.append(bar);
    }
    const label = div("chart-month-label", monthShort(month.date));
    label.append(div("chart-year", String(month.date.getFullYear())));
    column.append(bars, label);
    columns.append(column);
  }
  for (const metric of repertoireMetrics) {
    const entry = div("chart-key");
    entry.style.setProperty("--swatch", metric.color);
    const value = document.createElement("strong");
    const current = latest.values[metric.key], mean = average[metric.key];
    value.textContent = current == null ? "—" : current + "%";
    entry.append(div("legend-item", metric.icon + " " + metric.label), value);
    legend.append(entry);
    if (current == null || mean == null) {
      const reason = metric.key === "renewal" && member ? "Sem escolhas como header no mês" : "Sem níveis cadastrados para o mês";
      entry.title = metric.label + " · " + reason;
      value.setAttribute("aria-label", reason);
      continue;
    }
    const delta = current - mean;
    const arrow = delta > 0 ? "↑" : delta < 0 ? "↓" : "→";
    const trend = div("chart-trend", arrow + " " + Math.abs(delta) + " p.p.");
    if (delta) trend.classList.add(delta > 0 ? "trend-up" : "trend-down");
    entry.title = metric.label + " · " + monthName(latest) + " " + current + "% · " + baseline + " " + mean + "%";
    trend.setAttribute("role", "img");
    trend.setAttribute("aria-label", delta ? Math.abs(delta) + (Math.abs(delta) === 1 ? " ponto percentual" : " pontos percentuais") +
      (delta > 0 ? " acima" : " abaixo") + " da média de " + mean + "%" : "Igual à média de " + mean + "%");
    entry.append(trend);
  }
  panel.append(context, graph, legend);
  return panel;
}

function memberMetricLeaders(records, selected, month, memberId) {
  const events = selected.filter(({event}) => event.dataObj.getMonth() === month.date.getMonth() &&
    event.dataObj.getFullYear() === month.date.getFullYear());
  const candidates = [];
  for (const member of integrantes) {
    if (member.ativo === false || (memberId && member.id !== memberId)) continue;
    const appearances = events.filter(event => event.members.includes(member.id));
    if (!appearances.length) continue;
    const {average} = historyMetricReport(records, appearances, member.id);
    candidates.push({member, average, count: appearances.length});
  }
  if (!candidates.length) return [];
  return repertoireMetrics.map(metric => {
    const ranked = candidates.filter(row => row.average[metric.key] != null);
    ranked.sort((a, b) => b.average[metric.key] - a.average[metric.key] || b.count - a.count ||
      a.member.nome.localeCompare(b.member.nome, "pt-BR") || a.member.id - b.member.id);
    const winner = ranked[0];
    return {metric, member: winner?.member, value: winner?.average[metric.key] ?? null};
  });
}

function memberMetricCards(leaders, month, showMember) {
  const panel = analyticsPanel("Integrantes · " + month.date.toLocaleDateString("pt-BR", {month:"short", year:"numeric"}), "member-metrics");
  const grid = div("member-metric-grid");
  for (const {metric, member, value} of leaders) {
    if (!member) {
      const tile = div("member-metric-tile member-metric-empty", metric.icon + " —");
      tile.title = metric.label + " · Sem dados no mês";
      grid.append(tile);
      continue;
    }
    const tile = button("", "member-metric-tile", () => showMember(member.id));
    tile.title = metric.label + " · " + member.nome + " · " + value + "%";
    tile.setAttribute("aria-label", tile.title + ". Ver histórico do integrante.");
    tile.append(historyPortrait(member), div("member-metric-value", metric.icon + " " + value + "%"));
    grid.append(tile);
  }
  panel.append(grid.childElementCount ? grid : div("pattern-empty", "Sem participações neste mês."));
  return panel;
}

function renderHistorico() {
  const root = document.getElementById("view-historico");
  const end = today();
  const records = historyRecords(historico, end);
  const controls = div("history-filters");
  const periods = new Map([["90","Últimos 90 dias"], ["180","Últimos 180 dias"], ["365","Últimos 365 dias"], ["all","Todo o histórico"]]);
  const savedPeriod = localStorage.getItem(STORAGE.historyPeriod);
  const period = analyticsSelect("Período", periods, periods.has(savedPeriod) ? savedPeriod : "90");
  const participant = analyticsSelect("Participante", [["","Toda a equipe"],
    ...integrantes.filter(member => member.ativo !== false).map(member => [member.id, member.nome])], "");
  period.select.id = "history-period";
  participant.select.id = "history-member";
  period.select.addEventListener("change", applyPeriod);
  participant.select.addEventListener("change", draw);
  controls.append(period.field, participant.field);
  const content = div("history-dashboard");
  root.replaceChildren(controls, content);
  function draw() {
    const days = Number(period.select.value) || 0;
    const start = days ? new Date(end.getFullYear(), end.getMonth(), end.getDate() - days) : null;
    const memberId = Number(participant.select.value);
    const selected = historySlice(records, memberId, start, end);
    content.replaceChildren();
    if (!selected.length) {
      content.append(emptyState("Nenhum culto com repertório para estes filtros."));
      return;
    }
    const stats = summarizeHistory(selected);
    const metrics = historyMetricReport(records, selected, memberId);
    const pairs = historyChoicePatterns(selected, memberId);
    const profile = analyticsPanel("Perfil do repertório");
    profile.append(distribution("Intensidade das execuções", stats.intensity, intensityBands),
      distribution("Popularidade atual das músicas tocadas", stats.popularity, popularityBands));
    const chart = monthlyChart(metrics, getMember(memberId), days);
    const latest = metrics.months[metrics.months.length - 1];
    const people = memberMetricCards(memberMetricLeaders(records, selected, latest, memberId), latest, id => {
      participant.select.value = String(id);
      draw();
      participant.select.focus();
    });
    const patterns = div("history-pattern-panels");
    patterns.append(releaseInsights(stats.delays), choiceInsights(pairs));
    content.append(chart, profile, people, patterns, historyTimeline(selected));
  }
  function applyPeriod() {
    localStorage.setItem(STORAGE.historyPeriod, period.select.value);
    draw();
  }
  applyPeriod();
}

function scaleCopyButton(culto, {draft = false} = {}) {
  const label = draft ? "Copiar rascunho" : "Copiar Escala";
  const control = button(label, "pill-button", async () => {
    control.disabled = true;
    control.textContent = "Preparando cópia…";
    try {
      await copyScale(culto, draft);
    } finally {
      control.disabled = false;
      control.textContent = label;
    }
  });
  return control;
}

function scaleExportData(culto, draft) {
  const ids = culto.musicas || [];
  const date = culto.dataObj || parseDate(culto.data);
  const analysis = analyzeSet(culto, ids);
  const health = repertoireHealth(culto, ids);
  return {
    title: draft ? "Rascunho de escala" : "Escala do culto",
    date: date ? date.toLocaleDateString("pt-BR", {day: "numeric", month: "long", year: "numeric"}) : "Data a definir",
    header: formatMembersLine([...new Set(getHeaderIds(culto))], "A definir"),
    minister: formatMembersLine([...new Set(getMinisterIds(culto))], "A definir"),
    members: getAgendaMembers(culto).map(member => ({
      name: member.nome,
      source: memberImg(member),
      affinity: health.affinity.has(member.id) ? repertoireDotLevel(Math.round(100 * health.affinity.get(member.id))) : null,
    })),
    metrics: getMetricItems(analysis).map(metric => ({
      ...metric,
      value: analysis.songCount ? repertoireMetricValue(metric.score) : "—",
    })),
    songs: ids.map(getSong).filter(Boolean).map(song => ({
      title: song.titulo,
      artist: song.artista,
      categories: song.categorias,
      link: song.referLink ? "https://www.youtube.com/watch?v=" + encodeURIComponent(song.referLink) : "",
      sources: songArtworkSources(song),
      synergy: health.synergy.has(song.id) ? repertoireDotLevel(health.synergy.get(song.id)) : null,
    })),
  };
}

function scaleExportText(scale) {
  return [
    `🎼 ${scale.title} · ${scale.date}`,
    "",
    `👑 Header: ${scale.header}`,
    `🎤 Ministrante: ${scale.minister}`,
    `👥 Equipe: ${scale.members.map(({name, affinity}) => affinity ? `${name} (afinidade ${affinity.label})` : name).join(", ") || "A definir"}`,
    "",
    ...scale.metrics.map(({icon, label, value}) => `${icon} ${label}: ${value}`),
    "",
    "🎵 Repertório",
    ...scale.songs.map(({title, artist, categories, link, synergy}, index) =>
      `${index + 1}. ${title} · ${artist}${synergy ? ` · Sinergia ${synergy.label}` : ""}${categories.length ? "\n   Categorias · " + categories.join(", ") : ""}${link ? "\n   " + link : ""}`),
  ].join("\n");
}

async function copyScale(culto, draft = false) {
  const scale = scaleExportData(culto, draft);
  const clipboard = navigator.clipboard;
  if (clipboard?.write && typeof ClipboardItem === "function") {
    try {
      const png = renderScaleImage(scale);
      // A chamada deve começar durante o clique, antes de as fotos terminarem de carregar.
      png.catch(() => {});
      await clipboard.write([new ClipboardItem({"image/png": png})]);
      toast("Imagem da escala copiada.");
      return;
    } catch {
      // Alguns navegadores permitem copiar texto mesmo quando não aceitam PNG.
    }
  }
  const text = scaleExportText(scale);
  try {
    if (clipboard?.writeText) {
      await clipboard.writeText(text);
      toast("Escala copiada como texto.");
      return;
    }
  } catch {
    // A seleção de texto continua disponível mesmo com a permissão negada.
  }
  copyScaleTextFallback(text);
}

function copyScaleTextFallback(text) {
  const previousFocus = document.activeElement;
  const dialog = document.createElement("dialog");
  dialog.className = "scale-copy-dialog";
  dialog.setAttribute("aria-label", "Copiar escala em texto");
  const heading = document.createElement("h3");
  heading.textContent = "Escala em texto";
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.autofocus = true;
  field.rows = 12;
  field.setAttribute("aria-label", "Texto da escala");
  dialog.append(heading, div("muted-line", "Copie o texto selecionado."), field,
    button("Fechar", "ghost-button", () => dialog.close()));
  dialog.addEventListener("close", () => {
    dialog.remove();
    previousFocus?.focus();
  }, {once: true});
  document.body.append(dialog);
  dialog.showModal();
  field.select();
  try {
    if (document.execCommand?.("copy")) {
      dialog.close();
      toast("Escala copiada como texto.");
    }
  } catch {
    // O texto permanece selecionado para cópia manual.
  }
}

async function loadScaleImage(sources) {
  for (const source of sources) {
    const image = await new Promise(resolve => {
      const image = new Image();
      const remote = source.startsWith("https://img.youtube.com/");
      let timer;
      const finish = (result) => {
        clearTimeout(timer);
        image.onload = image.onerror = null;
        resolve(result);
      };
      // Imagens externas precisam autorizar exportação para um canvas.
      if (remote) image.crossOrigin = "anonymous";
      image.onload = () => finish(!remote || image.naturalWidth > 120 ? image : null);
      image.onerror = () => finish(null);
      timer = setTimeout(() => finish(null), 1200);
      image.src = source;
    });
    if (image) return image;
  }
  return null;
}

async function renderScaleImage(scale) {
  const [artwork, portraits] = await Promise.all([
    Promise.all(scale.songs.map(song => loadScaleImage(song.sources))),
    Promise.all(scale.members.map(member => loadScaleImage([member.source, "integrantes/default.jpeg"]))),
  ]);
  const canvas = document.createElement("canvas");
  const width = 1000;
  const margin = 52;
  const contentWidth = width - margin * 2;
  const heroHeight = 320;
  const metricsY = heroHeight + 24;
  const teamY = metricsY + 152;
  const portraitsY = teamY + 123;
  const portraitRows = Math.ceil(scale.members.length / 8);
  const songsY = portraitsY + portraitRows * 122 + 14;
  canvas.width = width;
  const ctx = canvas.getContext("2d");
  const songTextX = margin + 211;
  const categoryWidth = width - margin - songTextX - 22;
  const categoryFontSize = 19;
  const categoryWeight = 600;
  const categoryLineHeight = 34;
  ctx.font = `${categoryWeight} ${categoryFontSize}px system-ui, sans-serif`;
  let songY = songsY + 48;
  const songCards = scale.songs.map(song => {
    let line = 0;
    let left = 0;
    const badges = song.categories.map(label => {
      const badgeWidth = Math.min(categoryWidth, Math.ceil(ctx.measureText(label).width) + 20);
      if (left && left + badgeWidth > categoryWidth) {
        line++;
        left = 0;
      }
      const badge = {label, x: songTextX + left, offsetY: 93 + line * categoryLineHeight, width: badgeWidth};
      left += badgeWidth + 8;
      return badge;
    });
    const height = badges.length ? 128 + line * categoryLineHeight : 108;
    const card = {song, badges, y: songY, height};
    songY += height + 12;
    return card;
  });
  const footerY = songY + 26;
  canvas.height = footerY + 70;
  const dots = {low: "#ff777d", medium: "#ffd067", high: "#68e69a"};
  const bright = "#f2fbf4";
  const muted = "#a8c5b2";
  const accent = "#9bf0b7";
  const text = (value, x, y, size, color, weight = 500, maxWidth) => {
    ctx.font = `${weight} ${size}px system-ui, sans-serif`;
    ctx.fillStyle = color;
    if (maxWidth == null) ctx.fillText(value, x, y);
    else ctx.fillText(value, x, y, maxWidth);
  };
  const roundedPath = (x, y, w, h, radius) => {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, radius);
    else ctx.rect(x, y, w, h);
  };
  const box = (x, y, w, h, radius, fill) => {
    roundedPath(x, y, w, h, radius);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  const imageCover = (image, x, y, w, h, radius = 0) => {
    if (!image) return;
    const remote = image.src.startsWith("https://img.youtube.com/");
    const crop = remote && image.naturalWidth / image.naturalHeight < 1.5 ? 1.33 : 1;
    const zoom = crop * Math.max(w / image.naturalWidth, h / image.naturalHeight);
    const imageWidth = image.naturalWidth * zoom;
    const imageHeight = image.naturalHeight * zoom;
    ctx.save();
    roundedPath(x, y, w, h, radius);
    ctx.clip();
    ctx.drawImage(image, x + (w - imageWidth) / 2, y + (h - imageHeight) * .38, imageWidth, imageHeight);
    ctx.restore();
  };
  const dot = (x, y, level) => {
    box(x - 11, y - 11, 22, 22, 11, "#111c16");
    box(x - 7, y - 7, 14, 14, 7, dots[level]);
  };

  const background = ctx.createLinearGradient(0, 0, width, canvas.height);
  background.addColorStop(0, "#183426");
  background.addColorStop(.6, "#101b15");
  background.addColorStop(1, "#0c1610");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, canvas.height);
  imageCover(artwork[0], 292, 0, width - 292, heroHeight);
  const shade = ctx.createLinearGradient(0, 0, width, 0);
  shade.addColorStop(0, "#10291c");
  shade.addColorStop(.38, "#10291c");
  shade.addColorStop(.7, "#10291cba");
  shade.addColorStop(1, "#10291c16");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, heroHeight);
  const fade = ctx.createLinearGradient(0, 110, 0, heroHeight);
  fade.addColorStop(0, "#14271a00");
  fade.addColorStop(1, "#14271a");
  ctx.fillStyle = fade;
  ctx.fillRect(0, 110, width, heroHeight - 110);

  box(margin, 53, 7, 33, 4, accent);
  text("Projeto Asafe", margin + 21, 79, 27, accent, 720);
  text(scale.title, margin, 187, 71, bright, 800, contentWidth * .8);
  text(scale.date, margin + 2, 244, 32, "#d7eddd", 580, contentWidth);

  const metricWidth = (contentWidth - 36) / 4;
  scale.metrics.forEach(({label, icon, value, color}, index) => {
    const x = margin + index * (metricWidth + 12);
    box(x, metricsY, metricWidth, 108, 18, "#20352a");
    text(icon, x + 16, metricsY + 41, 24, color);
    text(label, x + 51, metricsY + 40, 20, color, 680, metricWidth - 61);
    text(value, x + 16, metricsY + 84, 37, bright, 780);
  });

  text("Equipe", margin, teamY + 22, 30, bright, 760);
  text("Header", margin, teamY + 61, 20, "#e5c989", 670);
  text(scale.header, margin, teamY + 91, 25, bright, 650, contentWidth / 2 - 18);
  const secondRole = margin + contentWidth / 2;
  text("Ministrante", secondRole, teamY + 61, 20, accent, 670);
  text(scale.minister, secondRole, teamY + 91, 25, bright, 650, contentWidth / 2);

  const step = contentWidth / Math.min(8, scale.members.length || 1);
  scale.members.forEach(({name, affinity}, index) => {
    const x = margin + index % 8 * step + step / 2;
    const y = portraitsY + Math.floor(index / 8) * 122;
    box(x - 41, y - 2, 82, 82, 41, "#365344");
    imageCover(portraits[index], x - 39, y, 78, 78, 39);
    if (affinity) dot(x + 31, y + 70, affinity.key);
    ctx.textAlign = "center";
    text(name, x, y + 108, 21, bright, 650, step - 8);
    ctx.textAlign = "left";
  });

  text("Repertório", margin, songsY + 27, 30, bright, 760);
  songCards.forEach(({song: {title, artist, synergy}, badges, y, height}, index) => {
    const coverHeight = Math.min(height - 12, 116);
    const coverY = y + Math.floor((height - coverHeight) / 2);
    box(margin, y, contentWidth, height, 16, "#1c2b22");
    box(margin + 6, coverY, 184, coverHeight, 12, "#2b4737");
    imageCover(artwork[index], margin + 6, coverY, 184, coverHeight, 12);
    box(margin + 17, coverY + 11, 39, 33, 8, "#0c1b13ed");
    ctx.textAlign = "center";
    text(String(index + 1).padStart(2, "0"), margin + 36.5, coverY + 34, 19, bright, 700);
    ctx.textAlign = "left";
    text(title, songTextX, y + 48, 31, bright, 750, contentWidth - 267);
    text(artist, margin + 212, y + 80, 23, muted, 520, contentWidth - 268);
    badges.forEach(badge => {
      const badgeY = y + badge.offsetY;
      box(badge.x, badgeY, badge.width, 26, 7, "#294034");
      text(badge.label, badge.x + 10, badgeY + 19, categoryFontSize, "#ccedda", categoryWeight, badge.width - 20);
    });
    if (synergy) dot(width - margin - 26, y + 25, synergy.key);
  });

  if (scale.members.some(member => member.affinity) || scale.songs.some(song => song.synergy)) {
    ctx.fillStyle = "#314b3b";
    ctx.fillRect(margin, footerY - 10, contentWidth, 1);
    text("Afinidade e sinergia", margin, footerY + 28, 21, muted, 580);
    [["low", "Baixa"], ["medium", "Média"], ["high", "Alta"]].forEach(([level, label], index) => {
      const x = width - margin - 280 + 99 * index;
      dot(x, footerY + 21, level);
      text(label, x + 14, footerY + 28, 20, muted, 580);
    });
  }
  return new Promise((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error("Falha ao gerar imagem da escala")),
    "image/png",
  ));
}

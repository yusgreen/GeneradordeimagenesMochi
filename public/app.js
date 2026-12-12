/* ============================================================
   Mochi — lógica de la interfaz
   ============================================================ */
(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const VIEWS = ["create", "gallery", "settings"];

  const state = {
    view: "create",
    keys: [],
    items: [],
    size: "1024x1024",
    selected: new Set(),
    busy: false,
    busyDownload: false,
    format: "png",
    lightbox: -1,
    lastResult: null,
    meta: null,
  };

  /* ----------------------------------------------------------
     Utilidades
     ---------------------------------------------------------- */

  const esc = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[ch]));

  const fileUrl = (filename) => `/outputs/${encodeURIComponent(filename)}`;

  function fmtDate(ts) {
    if (!ts) return "";
    const date = new Date(ts * 1000);
    if (Number.isNaN(date.getTime())) return "";
    return (
      date.toLocaleDateString("es-ES", { day: "2-digit", month: "short" }) +
      " · " +
      date.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })
    );
  }

  async function api(path, options = {}) {
    const opts = { ...options };
    if (typeof opts.body === "string") {
      opts.headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
    }

    let res;
    try {
      res = await fetch(path, opts);
    } catch {
      throw new Error("No se pudo conectar con el servidor.");
    }

    const raw = await res.text();
    let data = null;
    if (raw) {
      try {
        data = JSON.parse(raw);
      } catch {
        data = null;
      }
    }

    if (!res.ok) {
      const detail = data && (data.detail || data.error || data.message);
      throw new Error(
        typeof detail === "string" && detail.trim() ? detail : `Error ${res.status}`
      );
    }

    return data;
  }

  function toast(message, kind = "ok") {
    const el = document.createElement("div");
    el.className = "toast";
    el.dataset.kind = kind;
    el.textContent = message;
    $("#toasts").appendChild(el);
    window.setTimeout(() => {
      el.classList.add("is-out");
      window.setTimeout(() => el.remove(), 220);
    }, 3200);
  }

  function setStatus(message, mode = "") {
    const box = $("#status");
    box.textContent = message;
    box.dataset.mode = mode;
  }

  /* ----------------------------------------------------------
     Descarga con formato y compartir
     ---------------------------------------------------------- */

  const FORMATS = {
    png: { mime: "image/png", ext: "png", label: "PNG" },
    jpg: { mime: "image/jpeg", ext: "jpg", label: "JPG" },
    webp: { mime: "image/webp", ext: "webp", label: "WebP" },
  };

  const wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

  let webpSupport = null;

  function canEncodeWebp() {
    if (webpSupport !== null) return webpSupport;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      webpSupport = canvas.toDataURL("image/webp").indexOf("data:image/webp") === 0;
    } catch {
      webpSupport = false;
    }
    return webpSupport;
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("No se pudo cargar la imagen"));
      img.src = src;
    });
  }

  function baseName(filename) {
    return String(filename).replace(/\.[a-z0-9]+$/i, "");
  }

  function setFormat(format) {
    if (!FORMATS[format]) return;
    if (format === "webp" && !canEncodeWebp()) {
      toast("Tu navegador no puede exportar WebP. Usa PNG o JPG.", "err");
      return;
    }

    state.format = format;
    $$("[data-format]").forEach((chip) => {
      const on = chip.dataset.format === format;
      chip.classList.toggle("is-active", on);
      chip.setAttribute("aria-checked", String(on));
    });
  }

  function applyFormatAvailability() {
    if (canEncodeWebp()) return;
    $$('[data-format="webp"]').forEach((chip) => {
      chip.disabled = true;
      chip.title = "Tu navegador no puede exportar WebP";
    });
  }

  async function imageBlob(filename, format) {
    const response = await fetch(fileUrl(filename));
    if (!response.ok) throw new Error("No se pudo leer la imagen");

    const original = await response.blob();
    if (format === "png" && original.type === "image/png") return original;

    const url = URL.createObjectURL(original);
    try {
      const img = await loadImage(url);
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;

      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("No se pudo convertir la imagen");

      if (format === "jpg") {
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, 0, 0);

      const converted = await new Promise((resolve) => {
        canvas.toBlob(resolve, FORMATS[format].mime, 0.9);
      });
      if (!converted) throw new Error("No se pudo convertir la imagen");
      return converted;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function syncDownloadUI() {
    const total = state.selected.size;
    const dl = $("#downloadSelected");
    const sh = $("#shareSelected");
    const delSel = $("#deleteSelected");
    const delAll = $("#deleteAll");

    if (dl) {
      dl.disabled = total === 0 || state.busyDownload;
      dl.textContent = state.busyDownload ? "Descargando…" : total ? `Descargar (${total})` : "Descargar";
    }
    if (sh) {
      sh.disabled = total === 0 || state.busyDownload;
      sh.textContent = total ? `Compartir (${total})` : "Compartir";
    }
    if (delSel) delSel.disabled = state.busyDownload || total === 0;
    if (delAll) delAll.disabled = state.busyDownload || state.items.length === 0;
  }

  async function downloadMany(filenames, format) {
    for (let index = 0; index < filenames.length; index += 1) {
      const blob = await imageBlob(filenames[index], format);
      saveBlob(blob, `${baseName(filenames[index])}.${FORMATS[format].ext}`);
      if (index < filenames.length - 1) await wait(320);
    }
  }

  async function downloadItems(filenames) {
    const list = filenames.filter(Boolean);
    if (!list.length || state.busyDownload) return;

    if (list.length > 10) {
      const ok = await confirmDialog({
        title: `¿Descargar ${list.length} imágenes?`,
        text: "Se guardarán una detrás de otra. El navegador puede pedirte permiso para varias descargas.",
        okLabel: "Descargar igualmente",
      });
      if (!ok) return;
    }

    const format = FORMATS[state.format] ? state.format : "png";
    state.busyDownload = true;
    syncDownloadUI();

    try {
      await downloadMany(list, format);
      toast(
        list.length === 1
          ? `Descargado en ${FORMATS[format].label}`
          : `${list.length} imágenes en ${FORMATS[format].label}`
      );
    } catch (err) {
      toast(err.message || "No se pudo descargar", "err");
    } finally {
      state.busyDownload = false;
      syncDownloadUI();
    }
  }

  async function shareFallback(files, filenames, format) {
    if (files.length === 1 && navigator.clipboard && window.ClipboardItem) {
      try {
        const png =
          files[0].type === "image/png"
            ? files[0]
            : new File([await imageBlob(filenames[0], "png")], `${baseName(filenames[0])}.png`, {
                type: "image/png",
              });
        await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
        toast("Imagen copiada al portapapeles");
        return;
      } catch {
        /* sin permiso de portapapeles: seguimos con la descarga */
      }
    }

    const prompts = filenames.map((file) => {
      const item = state.items.find((entry) => entry.filename === file);
      return item && item.prompt ? item.prompt : file;
    });

    let copied = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(prompts.join("\n\n"));
        copied = true;
      } catch {
        copied = false;
      }
    }

    await downloadMany(filenames, format);

    toast(
      copied
        ? "Sin compartir nativo: copié los prompts y descargué las imágenes"
        : "Sin compartir nativo: descargué las imágenes",
      copied ? "ok" : "err"
    );
  }

  async function shareItems(filenames) {
    const list = filenames.filter(Boolean);
    if (!list.length || state.busyDownload) return;

    const format = FORMATS[state.format] ? state.format : "png";
    state.busyDownload = true;
    syncDownloadUI();

    const files = [];
    try {
      for (const file of list) {
        const blob = await imageBlob(file, format);
        files.push(
          new File([blob], `${baseName(file)}.${FORMATS[format].ext}`, {
            type: FORMATS[format].mime,
          })
        );
      }

      let canShareFiles = false;
      if (typeof navigator.share === "function") {
        if (typeof navigator.canShare !== "function") {
          canShareFiles = true;
        } else {
          try {
            canShareFiles = navigator.canShare({ files });
          } catch {
            canShareFiles = false;
          }
        }
      }

      if (canShareFiles) {
        await navigator.share({
          files,
          title: "Mochi Studio",
          text:
            list.length === 1
              ? "Imagen creada en Mochi Studio"
              : `${files.length} imágenes creadas en Mochi Studio`,
        });
        toast("Compartido");
        return;
      }

      await shareFallback(files, list, format);
    } catch (err) {
      if (err && err.name === "AbortError") return;
      if (err && err.name === "NotAllowedError") {
        try {
          await shareFallback(files, list, format);
          return;
        } catch {
          /* se muestra el aviso genérico */
        }
      }
      toast(err.message || "No se pudo compartir", "err");
    } finally {
      state.busyDownload = false;
      syncDownloadUI();
    }
  }

  /* ----------------------------------------------------------
     Navegación
     ---------------------------------------------------------- */

  function setView(view, push = true) {
    if (!VIEWS.includes(view)) view = "create";
    state.view = view;

    $$(".view").forEach((section) => {
      section.hidden = section.dataset.view !== view;
    });
    $$(".nav-item").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.nav === view);
    });

    if (push) history.replaceState(null, "", `#${view}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (view === "settings") renderKeyList();
  }

  /* ----------------------------------------------------------
     Claves
     ---------------------------------------------------------- */

  function renderKeyChip() {
    const dot = $("#keyDot");
    const text = $("#keyChipText");
    if (!state.keys.length) {
      dot.classList.add("is-off");
      text.textContent = "Sin claves de API";
      return;
    }
    dot.classList.remove("is-off");
    const def = state.keys.find((k) => k.isDefault) || state.keys[0];
    text.textContent = `${state.keys.length} ${state.keys.length === 1 ? "clave" : "claves"} · ${def.label}`;
  }

  function renderKeySelect() {
    const select = $("#keySelect");
    const previous = select.value;
    select.innerHTML = "";

    if (!state.keys.length) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "Sin claves guardadas";
      select.appendChild(opt);
      select.disabled = true;
      refreshGenBtn();
      return;
    }

    select.disabled = false;
    for (const key of state.keys) {
      const opt = document.createElement("option");
      opt.value = key.id;
      opt.textContent = `${key.label} · ${key.preview}${key.isDefault ? " (predeterminada)" : ""}`;
      select.appendChild(opt);
    }

    const fallback = state.keys.find((k) => k.isDefault) || state.keys[0];
    select.value = state.keys.some((k) => k.id === previous) ? previous : fallback.id;
    refreshGenBtn();
  }

  function renderKeyList() {
    const list = $("#keyList");
    $("#keyCount").textContent = `${state.keys.length} ${state.keys.length === 1 ? "clave" : "claves"}`;

    if (!state.keys.length) {
      list.innerHTML =
        '<div class="key-empty">Todavía no hay claves. Añade una arriba para empezar.</div>';
      return;
    }

    list.innerHTML = state.keys
      .map(
        (key) => `
      <div class="key-card" data-id="${esc(key.id)}">
        <div class="key-main">
          <div class="key-title">
            <span>${esc(key.label)}</span>
            ${key.isDefault ? '<span class="badge">Predeterminada</span>' : ""}
          </div>
          <div class="key-value">${esc(key.preview)}</div>
        </div>
        <div class="key-actions">
          <button class="btn-ghost" type="button" data-act="test">Probar</button>
          ${
            key.id === "env"
              ? '<span class="badge">Variable de entorno</span>'
              : `${
                  key.isDefault ? "" : '<button class="btn-ghost" type="button" data-act="default">Usar por defecto</button>'
                }<button class="btn-danger" type="button" data-act="delete">Eliminar</button>`
          }
        </div>
      </div>`
      )
      .join("");
  }

  async function loadKeys() {
    const data = await api("/api/keys");
    state.keys = Array.isArray(data && data.keys) ? data.keys : [];
    renderKeyChip();
    renderKeySelect();
    renderKeyList();
  }

  async function loadMeta() {
    try {
      state.meta = await api("/api/meta");
    } catch {
      state.meta = null;
    }
    renderMeta();
  }

  function renderMeta() {
    const meta = state.meta;
    const isPublic = Boolean(meta && !meta.settingsEditable);

    // Sin contraseña no hay sesión que cerrar.
    const logout = $("#logoutWrap");
    if (logout) logout.hidden = Boolean(meta && !meta.authRequired);

    // En modo público las claves solo se gestionan en el servidor.
    const formPanel = $("#keyFormPanel");
    if (formPanel) formPanel.hidden = isPublic;
    const lede = $("#settingsLede");
    if (lede) lede.hidden = isPublic;
    const note = $("#settingsNote");
    if (note) note.hidden = !isPublic;

    const hint = $("#quotaHint");
    if (!hint) return;

    const left = meta && meta.remaining ? meta.remaining.images : null;
    if (left === null || left === undefined) {
      hint.hidden = true;
      return;
    }

    hint.hidden = false;
    if (left > 0) {
      hint.textContent = `Te quedan ${left} ${left === 1 ? "imagen" : "imágenes"} hoy.`;
      hint.dataset.mode = "";
    } else {
      hint.textContent = "Has agotado tus imágenes por hoy. Vuelve mañana.";
      hint.dataset.mode = "err";
    }
  }

  /* ----------------------------------------------------------
     Galería
     ---------------------------------------------------------- */

  function syncSelectionUI() {
    const total = state.items.length;
    const selected = state.selected.size;

    const all = $("#selectAll");
    all.checked = total > 0 && selected === total;
    all.indeterminate = selected > 0 && selected < total;
    all.disabled = total === 0;

    const bulk = $("#deleteSelected");
    bulk.disabled = selected === 0;
    bulk.textContent = selected ? `Borrar seleccionadas (${selected})` : "Borrar seleccionadas";

    $$(".card").forEach((card) => {
      const on = state.selected.has(card.dataset.file);
      card.classList.toggle("is-selected", on);
      const box = $(".pick", card);
      if (box) box.checked = on;
    });

    syncDownloadUI();
  }

  function renderGallery() {
    const grid = $("#gallery");
    const total = state.items.length;

    $("#countLabel").textContent = `${total} ${total === 1 ? "imagen" : "imágenes"}`;
    $("#deleteAll").disabled = total === 0;
    $("#navCount").textContent = String(total);

    if (!total) {
      grid.innerHTML = `
        <div class="gallery-empty">
          <svg class="mochi" aria-hidden="true"><use href="#i-mochi"/></svg>
          <p>La galería está vacía</p>
          <small>Genera tu primera imagen y aparecerá aquí.</small>
        </div>`;
      syncSelectionUI();
      return;
    }

    grid.innerHTML = state.items
      .map((item) => {
        const file = esc(item.filename);
        const prompt = esc(item.prompt || "Sin descripción");
        const url = fileUrl(item.filename);
        const checked = state.selected.has(item.filename) ? "checked" : "";
        return `
        <article class="card${checked ? " is-selected" : ""}" data-file="${file}">
          <div class="card-media">
            <button class="card-open" type="button" data-act="open" aria-label="Ampliar imagen">
              <img src="${url}" alt="${prompt}" loading="lazy" decoding="async" />
            </button>
            <label class="card-pick" title="Seleccionar">
              <input type="checkbox" class="pick" data-file="${file}" ${checked} aria-label="Seleccionar imagen" />
              <span class="pick-box" aria-hidden="true"></span>
            </label>
            <div class="card-tools">
              <button class="tool-btn" type="button" data-act="download" title="Descargar" aria-label="Descargar">
                <svg class="ico" aria-hidden="true"><use href="#i-download"/></svg>
              </button>
              <button class="tool-btn danger" type="button" data-act="delete" title="Borrar" aria-label="Borrar">
                <svg class="ico" aria-hidden="true"><use href="#i-trash"/></svg>
              </button>
            </div>
          </div>
          <div class="card-body">
            <p class="card-prompt" title="${prompt}">${prompt}</p>
            <span class="card-date">${esc(fmtDate(item.created_at))}</span>
          </div>
        </article>`;
      })
      .join("");

    syncSelectionUI();
  }

  function renderRecent() {
    const row = $("#recentRow");
    const recent = state.items.slice(0, 8);

    if (!recent.length) {
      row.innerHTML =
        '<div class="recent-empty">Aún no has generado nada. ¡Pruébalo arriba!</div>';
      return;
    }

    row.innerHTML = recent
      .map(
        (item, index) => `
      <button class="recent-item" type="button" data-index="${index}" aria-label="Ampliar imagen">
        <img src="${fileUrl(item.filename)}" alt="" loading="lazy" />
      </button>`
      )
      .join("");
  }

  async function loadItems() {
    const data = await api("/api/items");
    state.items = Array.isArray(data && data.items) ? data.items : [];

    const alive = new Set(state.items.map((item) => item.filename));
    state.selected = new Set([...state.selected].filter((file) => alive.has(file)));

    if (state.lastResult && !alive.has(state.lastResult.filename)) {
      state.lastResult = null;
      $("#slotA").hidden = true;
      $("#slotB").hidden = true;
      $("#resultDownload").hidden = true;
      $("#resultPrompt").hidden = true;
      $("#resultImg").removeAttribute("src");
      $("#resultImgB").removeAttribute("src");
      $("#resultEmpty").hidden = false;
    }

    renderGallery();
    renderRecent();
  }

  /* ----------------------------------------------------------
     Lightbox
     ---------------------------------------------------------- */

  function openLightbox(index) {
    if (index < 0 || index >= state.items.length) return;
    const item = state.items[index];
    state.lightbox = index;

    const img = $("#lbImg");
    img.src = fileUrl(item.filename);
    img.alt = item.prompt || "Imagen generada";
    $("#lbCaption").textContent = item.prompt || "";
    $("#lbPrev").disabled = index === 0;
    $("#lbNext").disabled = index === state.items.length - 1;

    $("#lightbox").hidden = false;
    document.body.style.overflow = "hidden";
    $(".lightbox-body").focus();
  }

  function closeLightbox() {
    $("#lightbox").hidden = true;
    $("#lbImg").removeAttribute("src");
    state.lightbox = -1;
    document.body.style.overflow = "";
  }

  function moveLightbox(delta) {
    if (state.lightbox < 0) return;
    openLightbox(state.lightbox + delta);
  }

  /* ----------------------------------------------------------
     Generación
     ---------------------------------------------------------- */

  function refreshGenBtn() {
    const btn = $("#genBtn");
    btn.disabled = state.busy || state.keys.length === 0;
    $("#genLabel").textContent = state.busy ? "Generando…" : "Generar imagen";
  }

  let loaderTimer = null;
  let loaderToken = 0;

  function startLoader(label, expectedMs) {
    const token = ++loaderToken;
    const loader = $("#resultLoader");
    const fill = $("#loaderFill");
    const timeEl = $("#loaderTime");
    const bar = loader.querySelector("[role='progressbar']");
    const started = Date.now();
    const expected = Math.max(expectedMs || 18000, 4000);

    $("#loaderLabel").textContent = label;
    loader.hidden = false;

    fill.style.transition = "none";
    fill.style.transform = "scaleX(0.02)";
    void fill.offsetWidth;
    fill.style.transition = "";

    timeEl.textContent = "0 s";
    if (bar) bar.setAttribute("aria-valuenow", "2");

    window.clearInterval(loaderTimer);
    loaderTimer = window.setInterval(() => {
      if (token !== loaderToken) return;
      const elapsed = Date.now() - started;
      const pct = Math.min(92, 92 * (1 - Math.exp(-elapsed / expected)));
      fill.style.transform = `scaleX(${(pct / 100).toFixed(3)})`;
      timeEl.textContent = `${Math.round(elapsed / 1000)} s`;
      if (bar) bar.setAttribute("aria-valuenow", String(Math.round(pct)));
    }, 200);
  }

  function finishLoader(ok) {
    const token = loaderToken;
    window.clearInterval(loaderTimer);
    loaderTimer = null;

    const loader = $("#resultLoader");
    const fill = $("#loaderFill");
    const bar = loader.querySelector("[role='progressbar']");

    if (!ok) {
      loader.hidden = true;
      fill.style.transform = "scaleX(0)";
      return;
    }

    fill.style.transform = "scaleX(1)";
    if (bar) bar.setAttribute("aria-valuenow", "100");

    window.setTimeout(() => {
      if (token !== loaderToken) return;
      loader.hidden = true;
      fill.style.transform = "scaleX(0)";
    }, 340);
  }

  function showResults(items) {
    const list = Array.isArray(items) ? items.filter(Boolean) : [];
    if (!list.length) return;

    const first = list[0];
    const frames = [$("#resultImg"), $("#resultImgB")];
    const slots = [$("#slotA"), $("#slotB")];

    slots.forEach((slot) => {
      slot.hidden = true;
    });
    frames.forEach((img) => {
      img.removeAttribute("src");
      delete img.dataset.file;
    });

    $("#resultEmpty").hidden = true;
    $("#resultFrame").dataset.count = String(Math.min(list.length, 2));

    list.slice(0, 2).forEach((item, index) => {
      const img = frames[index];
      const slot = slots[index];
      if (!img || !slot) return;
      img.src = fileUrl(item.filename);
      img.alt = item.prompt || "Imagen generada";
      img.dataset.file = item.filename;
      slot.hidden = false;
    });

    const download = $("#resultDownload");
    download.href = fileUrl(first.filename);
    download.setAttribute("download", first.filename);
    download.hidden = false;

    const promptBox = $("#resultPrompt");
    promptBox.textContent = first.prompt || "";
    promptBox.hidden = false;

    if (first.size) $("#resultFrame").dataset.ratio = first.size;
    state.lastResult = first;
  }

  async function generate() {
    if (state.busy) return;

    const area = $("#prompt");
    if (area.value.length > 900) {
      area.value = area.value.slice(0, 900);
      updateCounter();
    }
    const prompt = area.value.trim();
    if (!prompt) {
      setStatus("Escribe un prompt para empezar.", "err");
      $("#prompt").focus();
      return;
    }
    if (!state.keys.length) {
      setStatus("Añade una clave de API en Configuración.", "err");
      setView("settings");
      return;
    }

    state.busy = true;
    refreshGenBtn();

    const frame = $("#resultFrame");
    frame.dataset.count = "1";
    frame.dataset.ratio = state.size;
    $("#slotA").hidden = true;
    $("#slotB").hidden = true;
    $("#resultEmpty").hidden = true;
    $("#resultDownload").hidden = true;
    $("#resultPrompt").hidden = true;

    const variants = $("#variantsToggle").checked ? 2 : 1;
    setStatus(
      variants > 1 ? "Mochi está dibujando 2 variantes…" : "Mochi está dibujando…",
      "work"
    );
    startLoader(
      variants > 1 ? "Generando 2 variantes…" : "Generando imagen…",
      variants > 1 ? 32000 : 18000
    );

    try {
      const data = await api("/api/image", {
        method: "POST",
        body: JSON.stringify({
          prompt,
          size: state.size,
          keyId: $("#keySelect").value,
          variants,
        }),
      });

      if (!data || !data.item) throw new Error("Respuesta inesperada del servidor.");

      const items = Array.isArray(data.items) && data.items.length ? data.items : [data.item];
      showResults(items);
      finishLoader(true);

      if (items.length > 1) {
        setStatus("Listo. 2 variantes guardadas en tu galería.", "ok");
        toast("2 variantes generadas");
      } else {
        setStatus("Listo. La imagen ya está en tu galería.", "ok");
        toast("Imagen generada");
      }

      await Promise.all([loadItems(), loadMeta()]);
    } catch (err) {
      finishLoader(false);
      if (state.lastResult) showResults([state.lastResult]);
      else $("#resultEmpty").hidden = false;
      setStatus(`No se pudo generar: ${err.message}`, "err");
      toast("No se pudo generar la imagen", "err");
    } finally {
      state.busy = false;
      refreshGenBtn();
    }
  }

  /* ----------------------------------------------------------
     Borrado
     ---------------------------------------------------------- */

  let confirmResolve = null;
  let confirmReturnFocus = null;

  function confirmDialog({ title, text, okLabel = "Borrar", cancelLabel = "Cancelar", thumbs = [] }) {
    const modal = $("#confirmModal");
    const preview = $("#confirmPreview");

    if (!modal.hidden && confirmResolve) {
      const previous = confirmResolve;
      confirmResolve = null;
      previous(false);
    }

    $("#confirmTitle").textContent = title;
    $("#confirmText").textContent = text;
    $("#confirmOk").textContent = okLabel;
    $("#confirmCancel").textContent = cancelLabel;

    preview.innerHTML = "";
    thumbs.slice(0, 4).forEach((src) => {
      const img = new Image();
      img.src = src;
      img.alt = "";
      preview.appendChild(img);
    });

    if (thumbs.length > 4) {
      const more = document.createElement("span");
      more.className = "modal-more";
      more.textContent = `+${thumbs.length - 4}`;
      preview.appendChild(more);
    }

    preview.hidden = thumbs.length === 0;
    confirmReturnFocus = document.activeElement;

    return new Promise((resolve) => {
      confirmResolve = resolve;
      modal.hidden = false;
      document.body.classList.add("modal-open");
      window.setTimeout(() => $("#confirmCancel").focus(), 40);
    });
  }

  function closeConfirm(result) {
    const modal = $("#confirmModal");
    if (modal.hidden) return;

    modal.hidden = true;
    document.body.classList.remove("modal-open");

    const resolve = confirmResolve;
    const back = confirmReturnFocus;
    confirmResolve = null;
    confirmReturnFocus = null;

    if (back && typeof back.focus === "function") back.focus();
    if (resolve) resolve(result);
  }

  async function removeItems(files) {
    if (!files.length) return;

    const single = files.length === 1;
    const ok = await confirmDialog({
      title: single ? "¿Borrar esta imagen?" : `¿Borrar ${files.length} imágenes?`,
      text: "Se eliminarán del disco y de la galería. Esta acción no se puede deshacer.",
      okLabel: single ? "Borrar imagen" : `Borrar ${files.length}`,
      thumbs: files.slice(0, 4).map((file) => fileUrl(file)),
    });
    if (!ok) return;

    try {
      if (files.length === 1) {
        await api(`/api/items/${encodeURIComponent(files[0])}`, { method: "DELETE" });
      } else {
        await api("/api/items/delete-bulk", {
          method: "POST",
          body: JSON.stringify({ filenames: files }),
        });
      }
      files.forEach((file) => state.selected.delete(file));
      await loadItems();
      toast(files.length === 1 ? "Imagen borrada" : `${files.length} imágenes borradas`);
    } catch (err) {
      toast(err.message, "err");
    }
  }

  /* ----------------------------------------------------------
     Asistente
     ---------------------------------------------------------- */

  const chat = { history: [], busy: false, attachments: [], token: 0 };
  const CHAT_MAX_ATTACHMENTS = 5;
  let attaching = false;

  function fileToDataUrl(file, maxSide = 1024, quality = 0.86) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();

      img.onload = () => {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const width = Math.max(1, Math.round(img.naturalWidth * scale));
        const height = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("No pude procesar la imagen"));
          return;
        }

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };

      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("No pude leer la imagen"));
      };

      img.src = url;
    });
  }

  function refreshChatSend() {
    const hasText = $("#chatInput").value.trim().length > 0;
    const ready = hasText || chat.attachments.length > 0;
    const send = $("#chatSend");

    send.disabled = chat.busy || !ready;
    send.classList.toggle("is-ready", ready && !chat.busy);
    $("#chatAttach").disabled = chat.busy;
  }

  function renderAttachments() {
    const bar = $("#chatAttachBar");
    bar.innerHTML = "";

    chat.attachments.forEach((att) => {
      const wrap = document.createElement("div");
      wrap.className = "chat-thumb";

      const img = new Image();
      img.src = att.dataUrl;
      img.alt = att.name || "Imagen adjunta";

      const remove = document.createElement("button");
      remove.type = "button";
      remove.setAttribute("aria-label", "Quitar imagen");
      remove.innerHTML = '<svg class="ico" aria-hidden="true"><use href="#i-close"/></svg>';
      remove.addEventListener("click", () => {
        chat.attachments = chat.attachments.filter((item) => item.id !== att.id);
        renderAttachments();
      });

      wrap.append(img, remove);
      bar.appendChild(wrap);
    });

    bar.hidden = chat.attachments.length === 0;

    const counter = $("#chatAttachCount");
    if (counter) {
      counter.textContent = `${chat.attachments.length}/${CHAT_MAX_ATTACHMENTS}`;
      counter.hidden = chat.attachments.length === 0;
    }

    refreshChatSend();
  }

  async function addChatFiles(fileList) {
    if (attaching) return;
    const files = Array.from(fileList || []).filter((file) => file && /^image\//i.test(file.type));
    if (!files.length) {
      toast("Eso no es una imagen", "err");
      return;
    }

    const room = CHAT_MAX_ATTACHMENTS - chat.attachments.length;
    if (room <= 0) {
      toast(`Máximo ${CHAT_MAX_ATTACHMENTS} imágenes a la vez`, "err");
      return;
    }

    attaching = true;
    try {
      for (const file of files.slice(0, room)) {
        try {
          const dataUrl = await fileToDataUrl(file);
          chat.attachments.push({
            id: Math.random().toString(36).slice(2),
            name: file.name,
            dataUrl,
          });
        } catch (err) {
          toast(err.message || "No pude leer la imagen", "err");
        }
      }
    } finally {
      attaching = false;
      if (files.length > room) toast(`Solo ${CHAT_MAX_ATTACHMENTS} imágenes a la vez`, "err");
      renderAttachments();
    }
  }

  function chatOpen(open) {
    $("#chatPanel").hidden = !open;
    document.body.classList.toggle("chat-open", open);
    $("#chatFab").setAttribute("aria-expanded", String(open));
    if (open) window.setTimeout(() => $("#chatInput").focus(), 140);
  }

  function botHtml(text) {
    const pattern = /<prompt>([\s\S]*?)<\/prompt>/gi;
    const blocks = [];
    let cursor = 0;
    let match;

    while ((match = pattern.exec(text))) {
      blocks.push({ before: text.slice(cursor, match.index), prompt: match[1].trim() });
      cursor = match.index + match[0].length;
    }

    const tail = text.slice(cursor);
    const total = blocks.filter((block) => block.prompt).length;

    let html = "";
    let index = 0;

    for (const block of blocks) {
      html += esc(block.before);
      if (!block.prompt) continue;

      index += 1;
      html += `<div class="prompt-card">
        ${total > 1 ? `<span class="prompt-label">Opción ${index}</span>` : ""}
        <p class="prompt-text">${esc(block.prompt)}</p>
        <div class="prompt-actions">
          <button class="prompt-use" type="button" data-prompt="${esc(block.prompt)}">
            <svg class="ico" aria-hidden="true"><use href="#i-spark"/></svg>
            <span>Usar este prompt</span>
          </button>
          <button class="prompt-go" type="button" data-prompt="${esc(block.prompt)}">
            <svg class="ico" aria-hidden="true"><use href="#i-image"/></svg>
            <span>Usar y generar</span>
          </button>
        </div>
      </div>`;
    }

    html += esc(tail);
    return html.trim() || esc(text);
  }

  function appendMsg(role, text, attachments = []) {
    const log = $("#chatLog");
    const el = document.createElement("div");
    el.className = `msg msg-${role === "user" ? "user" : "bot"}`;

    if (role === "user") {
      const bubble = document.createElement("div");
      bubble.className = "msg-bubble";

      if (attachments.length) {
        const strip = document.createElement("div");
        strip.className = "msg-thumbs";
        attachments.forEach((att) => {
          const img = new Image();
          img.src = att.dataUrl;
          img.alt = att.name || "Imagen adjunta";
          strip.appendChild(img);
        });
        bubble.appendChild(strip);
      }

      if (text) {
        const span = document.createElement("span");
        span.textContent = text;
        bubble.appendChild(span);
      }

      el.appendChild(bubble);
    } else {
      el.innerHTML = `<span class="msg-avatar"><svg class="mochi" aria-hidden="true"><use href="#i-mochi"/></svg></span>
        <div class="msg-bubble">${botHtml(text)}</div>`;
    }

    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }

  function appendTyping() {
    const log = $("#chatLog");
    const el = document.createElement("div");
    el.className = "msg msg-bot";
    el.innerHTML = `<span class="msg-avatar"><svg class="mochi" aria-hidden="true"><use href="#i-mochi"/></svg></span>
      <div class="typing"><span></span><span></span><span></span><em class="typing-label">Pensando…</em></div>`;
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }

  function autoGrowChat() {
    const area = $("#chatInput");
    area.style.height = "auto";
    area.style.height = `${Math.min(area.scrollHeight, 120)}px`;
  }

  async function requestReply(attachmentUrls, typingEl) {
    const token = chat.token;
    try {
      const data = await api("/api/chat", {
        method: "POST",
        body: JSON.stringify({
          messages: chat.history.slice(-12),
          keyId: $("#keySelect").value,
          attachments: attachmentUrls,
        }),
      });

      if (typingEl) typingEl.remove();
      if (token !== chat.token) return;
      const reply = data && typeof data.reply === "string" ? data.reply.trim() : "";
      if (!reply) throw new Error("El asistente no devolvió texto.");

      chat.history.push({ role: "assistant", content: reply });
      appendMsg("bot", reply);
    } catch (err) {
      if (typingEl) typingEl.remove();
      if (token !== chat.token) return;
      appendChatError(err.message, attachmentUrls);
    } finally {
      if (token === chat.token) {
        chat.busy = false;
        refreshChatSend();
      }
    }
  }

  function appendChatError(message, attachmentUrls) {
    const log = $("#chatLog");
    const el = document.createElement("div");
    el.className = "msg msg-bot";
    el.innerHTML = `<span class="msg-avatar"><svg class="mochi" aria-hidden="true"><use href="#i-mochi"/></svg></span>
      <div class="msg-bubble msg-error">
        <p class="msg-error-text">${esc(message)}</p>
        <button class="msg-retry" type="button">
          <svg class="ico" aria-hidden="true"><use href="#i-refresh"/></svg>
          <span>Reintentar</span>
        </button>
      </div>`;

    log.appendChild(el);
    log.scrollTop = log.scrollHeight;

    const retry = el.querySelector(".msg-retry");
    if (!retry) return;

    retry.addEventListener("click", async () => {
      if (chat.busy) return;
      el.remove();
      chat.busy = true;
      refreshChatSend();
      const typing = appendTyping();
      await requestReply(attachmentUrls, typing);
    });
  }

  async function sendChat(text) {
    const value = String(text || "").trim();
    if (chat.busy) return;
    if (!value && !chat.attachments.length) return;

    if (!state.keys.length) {
      chatOpen(false);
      setView("settings");
      toast("Añade una clave de API para usar el asistente", "err");
      return;
    }

    const attachments = chat.attachments.slice();
    const forModel = value || "Usa esta imagen como referencia y propón un prompt.";

    chat.busy = true;
    $("#chatStart").hidden = true;

    appendMsg("user", value, attachments);
    chat.history.push({ role: "user", content: forModel });

    chat.attachments = [];
    renderAttachments();
    $("#chatInput").value = "";
    autoGrowChat();
    refreshChatSend();
    const typing = appendTyping();

    await requestReply(attachments.map((att) => att.dataUrl), typing);
  }

  function improveCurrentPrompt() {
    const current = $("#prompt").value.trim();
    if (!current) {
      chatOpen(false);
      $("#prompt").focus();
      toast("Escribe primero una idea en el prompt", "err");
      return;
    }
    sendChat(`Mejora este prompt para generar una imagen: ${current}`);
  }

  function bindChat() {
    $("#chatFab").addEventListener("click", () => chatOpen(true));
    $("#chatClose").addEventListener("click", () => chatOpen(false));

    $("#chatReset").addEventListener("click", () => {
      chat.token += 1;
      chat.history = [];
      chat.busy = false;
      chat.attachments = [];
      $("#chatLog").innerHTML = "";
      $("#chatStart").hidden = false;
      $("#chatInput").value = "";
      renderAttachments();
      autoGrowChat();
      $("#chatInput").focus();
    });

    $("#chatForm").addEventListener("submit", (event) => {
      event.preventDefault();
      sendChat($("#chatInput").value);
    });

    $("#chatAttach").addEventListener("click", () => $("#chatFile").click());

    $("#chatFile").addEventListener("change", (event) => {
      addChatFiles(event.target.files);
      event.target.value = "";
    });

    $("#chatPanel").addEventListener("dragover", (event) => event.preventDefault());
    $("#chatPanel").addEventListener("drop", (event) => {
      if (!event.dataTransfer || !event.dataTransfer.files.length) return;
      event.preventDefault();
      addChatFiles(event.dataTransfer.files);
    });

    $("#chatInput").addEventListener("input", () => {
      autoGrowChat();
      refreshChatSend();
    });

    $("#chatInput").addEventListener("paste", (event) => {
      const files = event.clipboardData && event.clipboardData.files;
      if (!files || !files.length) return;
      event.preventDefault();
      addChatFiles(files);
    });
    $("#chatInput").addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        sendChat($("#chatInput").value);
      }
    });

    $("#chatStart").addEventListener("click", (event) => {
      const idea = event.target.closest("[data-idea]");
      if (idea) {
        sendChat(idea.dataset.idea);
        return;
      }
      const ask = event.target.closest("[data-ask]");
      if (!ask) return;
      if (ask.dataset.ask === "improve") improveCurrentPrompt();
      else if (ask.dataset.ask === "help") sendChat("Explícame en 3 pasos cómo uso esta página.");
      else if (ask.dataset.ask === "attach") $("#chatFile").click();
    });

    $("#chatLog").addEventListener("click", (event) => {
      const button = event.target.closest(".prompt-use, .prompt-go");
      if (!button) return;

      const area = $("#prompt");
      area.value = String(button.dataset.prompt || "").slice(0, 900);
      syncChips();
      updateCounter();
      setView("create");

      const go = button.classList.contains("prompt-go");
      setStatus(go ? "Listo en Crear. Generando…" : "Listo en Crear: pulsa Generar.", "ok");
      toast("Listo en Crear");

      if (window.innerWidth < 900) chatOpen(false);
      area.focus();

      if (go) generate();
    });

    $("#askMochi").addEventListener("click", () => {
      const current = $("#prompt").value.trim();
      chatOpen(true);
      if (current) sendChat(`Convierte esta idea en un prompt de imagen: ${current}`);
      else window.setTimeout(() => $("#chatInput").focus(), 180);
    });

    document.addEventListener("keydown", (event) => {
      if (
        event.key === "Escape" &&
        !$("#chatPanel").hidden &&
        $("#lightbox").hidden &&
        $("#confirmModal").hidden
      ) {
        chatOpen(false);
      }
    });

    refreshChatSend();
  }

  /* ----------------------------------------------------------
     Eventos
     ---------------------------------------------------------- */

  function updateCounter() {
    $("#promptCount").textContent = `${$("#prompt").value.length} / 900`;
  }

  function syncChips() {
    const value = $("#prompt").value;
    $$(".chip[data-add]").forEach((chip) => {
      const text = chip.dataset.add || "";
      chip.classList.toggle("is-on", Boolean(text) && value.includes(text));
    });
  }

  function bindEvents() {
    document.addEventListener("click", (event) => {
      const nav = event.target.closest("[data-nav]");
      if (nav) {
        event.preventDefault();
        setView(nav.dataset.nav);
      }
    });

    $("#genForm").addEventListener("submit", (event) => {
      event.preventDefault();
      generate();
    });

    $("#prompt").addEventListener("input", updateCounter);

    $("#presetRow").addEventListener("click", (event) => {
      const chip = event.target.closest(".chip");
      if (!chip) return;
      const text = chip.dataset.add || "";
      if (!text) return;
      const area = $("#prompt");

      if (area.value.includes(text)) {
        area.value = area.value.split(text).join("").replace(/\s{2,}/g, " ").trimStart();
      } else {
        area.value = area.value.trim() ? `${area.value.trim()} ${text}` : text;
      }

      area.value = area.value.slice(0, 900);
      area.focus();
      syncChips();
      updateCounter();
    });

    $("#sizeRow").addEventListener("click", (event) => {
      const chip = event.target.closest(".size-chip");
      if (!chip) return;
      state.size = chip.dataset.size;

      $$(".size-chip", $("#sizeRow")).forEach((option) => {
        const active = option === chip;
        option.classList.toggle("is-active", active);
        option.setAttribute("aria-checked", String(active));
      });

      if ($("#slotA").hidden) $("#resultFrame").dataset.ratio = state.size;
    });

    /* galería */
    $("#gallery").addEventListener("click", (event) => {
      const card = event.target.closest(".card");
      if (!card) return;
      const action = event.target.closest("[data-act]");
      if (!action) return;

      if (action.dataset.act === "open") {
        openLightbox(state.items.findIndex((item) => item.filename === card.dataset.file));
      } else if (action.dataset.act === "download") {
        downloadItems([card.dataset.file]);
      } else if (action.dataset.act === "delete") {
        event.preventDefault();
        removeItems([card.dataset.file]);
      }
    });

    $("#gallery").addEventListener("change", (event) => {
      const box = event.target.closest(".pick");
      if (!box) return;
      if (box.checked) state.selected.add(box.dataset.file);
      else state.selected.delete(box.dataset.file);
      syncSelectionUI();
    });

    $("#recentRow").addEventListener("click", (event) => {
      const button = event.target.closest(".recent-item");
      if (button) openLightbox(Number(button.dataset.index));
    });

    $("#selectAll").addEventListener("change", (event) => {
      if (event.target.checked) state.items.forEach((item) => state.selected.add(item.filename));
      else state.selected.clear();
      syncSelectionUI();
    });

    $("#deleteSelected").addEventListener("click", () => {
      removeItems([...state.selected]);
    });

    document.addEventListener("click", (event) => {
      const chip = event.target.closest("[data-format]");
      if (!chip) return;
      setFormat(chip.dataset.format);
    });

    $("#downloadSelected").addEventListener("click", () => downloadItems([...state.selected]));
    $("#shareSelected").addEventListener("click", () => shareItems([...state.selected]));

    $("#lbDownload").addEventListener("click", () => {
      const item = state.items[state.lightbox];
      if (item) downloadItems([item.filename]);
    });

    $("#lbShare").addEventListener("click", () => {
      const item = state.items[state.lightbox];
      if (item) shareItems([item.filename]);
    });

    $("#deleteAll").addEventListener("click", async () => {
      if (!state.items.length) return;

      const total = state.items.length;
      const ok = await confirmDialog({
        title: total === 1 ? "¿Vaciar la galería?" : `¿Borrar las ${total} imágenes?`,
        text:
          total === 1
            ? "Se borrará la única imagen guardada. Esta acción no se puede deshacer."
            : `Se borrarán las ${total} imágenes guardadas, incluidos los archivos del disco. Esta acción no se puede deshacer.`,
        okLabel: "Vaciar galería",
        thumbs: state.items.slice(0, 4).map((item) => fileUrl(item.filename)),
      });
      if (!ok) return;

      try {
        await api("/api/items", { method: "DELETE" });
        state.selected.clear();
        await loadItems();
        toast("Galería vaciada");
      } catch (err) {
        toast(err.message, "err");
      }
    });

    /* claves */
    $("#keyForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      const label = $("#keyLabel").value.trim();
      const key = $("#keyValue").value.trim();
      const msg = $("#keyMsg");
      msg.textContent = "";
      msg.dataset.mode = "";

      if (key.length < 12) {
        msg.textContent = "La clave parece incompleta (mínimo 12 caracteres).";
        msg.dataset.mode = "err";
        $("#keyValue").focus();
        return;
      }

      const button = $("#keyAddBtn");
      button.disabled = true;
      try {
        await api("/api/keys", { method: "POST", body: JSON.stringify({ label, key }) });
        $("#keyLabel").value = "";
        $("#keyValue").value = "";
        msg.textContent = "Clave añadida correctamente.";
        msg.dataset.mode = "ok";
        toast("Clave añadida");
        await loadKeys();
      } catch (err) {
        msg.textContent = err.message;
        msg.dataset.mode = "err";
      } finally {
        button.disabled = false;
      }
    });

    $("#keyList").addEventListener("click", async (event) => {
      const button = event.target.closest("[data-act]");
      if (!button) return;
      const card = button.closest(".key-card");
      if (!card) return;

      const id = card.dataset.id;
      const action = button.dataset.act;
      button.disabled = true;

      try {
        if (action === "test") {
          const quick = await api(`/api/keys/${encodeURIComponent(id)}/test`, { method: "POST" });
          if (quick.auth === "invalid" || quick.images === "missing") {
            toast(quick.message, "err");
            button.disabled = false;
            return;
          }

          const deep = await confirmDialog({
            title: "¿Hacer una prueba real?",
            text: `${quick.message} ¿Genero una imagen de prueba para confirmar que funciona? Puede consumir créditos y tarda unos segundos.`,
            okLabel: "Generar prueba",
            cancelLabel: "Ahora no",
          });
          if (!deep) {
            toast(quick.message);
            button.disabled = false;
            return;
          }

          toast("Generando imagen de prueba…");
          const full = await api(`/api/keys/${encodeURIComponent(id)}/test`, {
            method: "POST",
            body: JSON.stringify({ generate: true }),
          });
          toast(full.message, full.generated ? "ok" : "err");
          button.disabled = false;
          return;
        }
        if (action === "default") {
          await api(`/api/keys/${encodeURIComponent(id)}/default`, { method: "POST" });
          toast("Clave predeterminada actualizada");
        } else if (action === "delete") {
          const entry = state.keys.find((key) => key.id === id);
          const name = entry ? entry.label : "esta clave";
          const ok = await confirmDialog({
            title: "¿Eliminar la clave?",
            text: `Se quitará «${name}» de este equipo. Las imágenes ya generadas se conservan.`,
            okLabel: "Eliminar clave",
          });
          if (!ok) {
            button.disabled = false;
            return;
          }
          await api(`/api/keys/${encodeURIComponent(id)}`, { method: "DELETE" });
          toast("Clave eliminada");
        }
        await loadKeys();
      } catch (err) {
        toast(err.message, "err");
        button.disabled = false;
      }
    });

    /* confirmación */
    $("#confirmOk").addEventListener("click", () => closeConfirm(true));
    $("#confirmCancel").addEventListener("click", () => closeConfirm(false));
    $("#confirmModal").addEventListener("click", (event) => {
      if (event.target.closest("[data-confirm='cancel']")) closeConfirm(false);
    });

    document.addEventListener("keydown", (event) => {
      if ($("#confirmModal").hidden) return;
      if (event.key === "Escape") {
        event.preventDefault();
        closeConfirm(false);
      } else if (event.key === "Enter" && document.activeElement === $("#confirmOk")) {
        event.preventDefault();
        closeConfirm(true);
      }
    });

    /* lightbox */
    $("#lightbox").addEventListener("click", (event) => {
      if (event.target.closest(".lb-figure") || event.target.closest(".lb-nav")) return;
      closeLightbox();
    });
    $("#lbPrev").addEventListener("click", () => moveLightbox(-1));
    $("#lbNext").addEventListener("click", () => moveLightbox(1));

    $("#resultFrame").addEventListener("click", (event) => {
      const img = event.target.closest("img[data-file]");
      if (!img) return;
      const index = state.items.findIndex((item) => item.filename === img.dataset.file);
      if (index >= 0) openLightbox(index);
    });

    document.addEventListener("keydown", (event) => {
      if (!$("#lightbox").hidden) {
        if (event.key === "Escape") closeLightbox();
        else if (event.key === "ArrowLeft") moveLightbox(-1);
        else if (event.key === "ArrowRight") moveLightbox(1);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && state.view === "create") {
        event.preventDefault();
        generate();
      }
    });

    window.addEventListener("hashchange", () => {
      const view = location.hash.replace("#", "");
      if (VIEWS.includes(view) && view !== state.view) setView(view, false);
    });

    bindChat();
  }

  /* ----------------------------------------------------------
     Arranque
     ---------------------------------------------------------- */

  async function init() {
    bindEvents();
    updateCounter();
    applyFormatAvailability();

    const hash = location.hash.replace("#", "");
    setView(VIEWS.includes(hash) ? hash : "create", false);

    try {
      await Promise.all([loadKeys(), loadItems(), loadMeta()]);
    } catch (err) {
      toast("No se pudo conectar con el servidor", "err");
      setStatus(err.message, "err");
    }

    refreshGenBtn();
    syncDownloadUI();
  }

  init();
})();

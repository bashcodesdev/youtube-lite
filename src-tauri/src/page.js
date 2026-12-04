// Injetado em cada página do YouTube (só no quadro principal).
//
// - Mini player: a janela do app vira uma janela pequena e flutuante, só com o
//   vídeo. Aqui fica a parte da página: o modo "só o vídeo", a barra de cima
//   (arrastar, voltar, fechar) e os controles de baixo, que aparecem com o mouse.
// - PiP nativo do WebKit em ⌥⌘P: precisa de um gesto do usuário, por isso o
//   atalho é tratado aqui (uma tecla de verdade conta como gesto, um eval do Rust não).
//
// O YouTube exige Trusted Types: nada de innerHTML, só DOM montado à mão.
(() => {
  if (window.__ytLite) return;

  const KEY = 'ytlite-mini';
  const SVG = 'http://www.w3.org/2000/svg';
  const invoke = (cmd) => {
    const ipc = window.__TAURI_INTERNALS__;
    return ipc ? ipc.invoke(cmd).catch((e) => console.warn('[YouTube Lite]', cmd, e)) : Promise.resolve();
  };

  const player = () => document.querySelector('#movie_player');
  const video = () =>
    document.querySelector('#movie_player video') ||
    [...document.querySelectorAll('video')].find((v) => v.readyState > 0) ||
    null;

  // ---------- Modo "só o vídeo" ----------

  const CSS = `
    html.ytlite-mini, html.ytlite-mini body { overflow: hidden !important; background: #000 !important; }
    html.ytlite-mini body * { visibility: hidden !important; }
    html.ytlite-mini #movie_player, html.ytlite-mini #movie_player *,
    html.ytlite-mini #ytlite-ov, html.ytlite-mini #ytlite-ov * { visibility: visible !important; }
    html.ytlite-mini #movie_player {
      position: fixed !important; inset: 0 !important;
      width: 100vw !important; height: 100vh !important;
      z-index: 2147483000 !important; background: #000 !important;
    }
    html.ytlite-mini #movie_player .html5-video-container {
      position: absolute !important; inset: 0 !important;
      width: 100% !important; height: 100% !important;
    }
    html.ytlite-mini #movie_player video {
      position: absolute !important; left: 0 !important; top: 0 !important;
      width: 100% !important; height: 100% !important; object-fit: contain !important;
    }
    html.ytlite-mini .ytp-chrome-top, html.ytlite-mini .ytp-chrome-bottom,
    html.ytlite-mini .ytp-gradient-top, html.ytlite-mini .ytp-gradient-bottom,
    html.ytlite-mini .ytp-ce-element, html.ytlite-mini .ytp-pause-overlay,
    html.ytlite-mini .ytp-paid-content-overlay, html.ytlite-mini .ytp-tooltip,
    html.ytlite-mini .ytp-contextmenu { display: none !important; }

    #ytlite-ov {
      position: fixed; inset: 0; z-index: 2147483600; pointer-events: none;
      font: 12px/1.3 -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; color: #fff;
      opacity: 0; transition: opacity .18s ease;
    }
    html.ytlite-mini:hover #ytlite-ov, #ytlite-ov.ytlite-peek { opacity: 1; }
    #ytlite-ov .yl-bar, #ytlite-ov .yl-ctl { position: absolute; left: 0; right: 0; pointer-events: auto; }
    #ytlite-ov .yl-bar {
      top: 0; height: 34px; display: flex; align-items: center; gap: 6px; padding: 0 6px 0 12px;
      background: linear-gradient(rgba(0,0,0,.78), rgba(0,0,0,0)); cursor: grab;
    }
    #ytlite-ov .yl-title { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #ytlite-ov .yl-title b { font-weight: 600; }
    #ytlite-ov .yl-title span { color: rgba(255,255,255,.7); }
    #ytlite-ov .yl-tag { font-size: 10px; font-weight: 700; letter-spacing: .04em; padding: 1px 5px;
      border-radius: 4px; background: #f61c0d; display: none; }
    #ytlite-ov .yl-ctl {
      bottom: 0; padding: 18px 12px 8px;
      background: linear-gradient(rgba(0,0,0,0), rgba(0,0,0,.82));
    }
    #ytlite-ov .yl-prog { height: 14px; display: flex; align-items: center; cursor: pointer; }
    #ytlite-ov .yl-track { position: relative; flex: 1; height: 3px; border-radius: 2px; background: rgba(255,255,255,.28); transition: height .12s; }
    #ytlite-ov .yl-prog:hover .yl-track { height: 5px; }
    #ytlite-ov .yl-fill { position: absolute; left: 0; top: 0; bottom: 0; width: 0; border-radius: 2px; background: #f61c0d; }
    #ytlite-ov .yl-row { display: flex; align-items: center; justify-content: space-between; margin-top: 2px; }
    #ytlite-ov .yl-time { width: 64px; font-variant-numeric: tabular-nums; color: rgba(255,255,255,.85); font-size: 11px; }
    #ytlite-ov .yl-time.yl-end { text-align: right; }
    #ytlite-ov .yl-btns { display: flex; align-items: center; gap: 6px; }
    #ytlite-ov button {
      all: unset; box-sizing: border-box; width: 28px; height: 28px; border-radius: 14px;
      display: grid; place-items: center; cursor: pointer; color: rgba(255,255,255,.88);
    }
    #ytlite-ov button:hover { color: #fff; background: rgba(255,255,255,.16); }
    #ytlite-ov button.yl-big { width: 34px; height: 34px; border-radius: 17px; }
    #ytlite-ov svg { width: 16px; height: 16px; }
    #ytlite-ov button.yl-big svg { width: 20px; height: 20px; }
    #ytlite-ov.yl-live .yl-prog, #ytlite-ov.yl-live .yl-time { visibility: hidden !important; }

    /* Botão ao lado do "Salvar": usa as classes de botão do próprio YouTube (fundo, cor,
       tamanho); aqui só o que elas não cobrem sem os elementos internos dele. */
    #ytlite-pip-btn {
      position: relative; margin-left: 8px; flex: none; overflow: visible; box-sizing: border-box;
      display: inline-flex; align-items: center; justify-content: center;
      padding: 0 !important; border: none; cursor: pointer; font: inherit;
    }
    #ytlite-pip-btn::before {
      content: ""; position: absolute; inset: 0; border-radius: inherit;
      background: currentColor; opacity: 0; transition: opacity .1s; pointer-events: none;
    }
    #ytlite-pip-btn:hover::before { opacity: .1; }
    #ytlite-pip-btn:active::before { opacity: .2; }
    #ytlite-pip-btn .yt-spec-button-shape-next__icon { width: 24px; height: 24px; }
    #ytlite-pip-btn svg { display: block; width: 24px; height: 24px; fill: currentColor; }
    #ytlite-pip-btn::after {
      content: attr(data-tip); position: absolute; top: calc(100% + 8px); right: 0;
      white-space: nowrap; pointer-events: none;
      padding: 8px; border-radius: 4px; background: rgba(97,97,97,.92); color: #fff;
      font: 400 12px/1.2 Roboto, Arial, sans-serif; opacity: 0; transition: opacity .1s;
      z-index: 2300;
    }
    #ytlite-pip-btn:hover::after { opacity: 1; transition-delay: .4s; }

    #ytlite-toast {
      position: fixed; left: 50%; bottom: 32px; transform: translateX(-50%); z-index: 2147483647;
      padding: 10px 16px; border-radius: 10px; background: rgba(20,20,20,.92); color: #fff;
      font: 13px -apple-system, BlinkMacSystemFont, sans-serif; box-shadow: 0 6px 24px rgba(0,0,0,.35);
      pointer-events: none; transition: opacity .25s;
    }`;

  const ensureStyle = () => {
    if (document.getElementById('ytlite-style') || !document.documentElement) return;
    const style = document.createElement('style');
    style.id = 'ytlite-style';
    style.textContent = CSS;
    document.documentElement.appendChild(style);
  };

  // ---------- Ícones ----------

  const icon = (paths, filled) => {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    for (const [d, fill] of paths) {
      const p = document.createElementNS(SVG, 'path');
      p.setAttribute('d', d);
      if (fill || filled) p.setAttribute('fill', 'currentColor');
      svg.appendChild(p);
    }
    return svg;
  };
  const ICONS = {
    expand: () => icon([['M15 3h6v6'], ['M9 21H3v-6'], ['M21 3l-7 7'], ['M3 21l7-7']]),
    close: () => icon([['M18 6 6 18'], ['M6 6l12 12']]),
    play: () => icon([['M7 4.5v15l12.5-7.5z', true]]),
    pause: () => icon([['M7 5h3v14H7z', true], ['M14 5h3v14h-3z', true]]),
    prev: () => icon([['M18 19 8 12l10-7z', true], ['M5 5v14']]),
    next: () => icon([['M6 5l10 7-10 7z', true], ['M19 5v14']]),
    // "picture_in_picture_alt" do Material Icons (Apache 2.0): mesma família e peso dos
    // ícones do YouTube, cheio em vez de traçado.
    pip: () => {
      const svg = document.createElementNS(SVG, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      const p = document.createElementNS(SVG, 'path');
      p.setAttribute('d', 'M19 11h-8v6h8v-6zm4 8V4.98C23 3.88 22.1 3 21 3H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-2 .02H3V4.97h18v14.05z');
      svg.appendChild(p);
      return svg;
    },
  };

  const el = (tag, cls, parent) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (parent) parent.appendChild(node);
    return node;
  };
  const button = (parent, name, hint, onClick, big) => {
    const b = el('button', big ? 'yl-big' : '', parent);
    b.title = hint;
    b.setAttribute('aria-label', hint);
    b.appendChild(ICONS[name]());
    b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    b.addEventListener('mousedown', (e) => e.stopPropagation());
    return b;
  };
  const setIcon = (b, name) => { b.replaceChildren(ICONS[name]()); };

  // ---------- Camada da barra e dos controles ----------

  let ov = null;
  let ui = null;
  let timer = 0;

  const fmt = (s) => {
    if (!isFinite(s) || s < 0) s = 0;
    s = Math.floor(s);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  };

  const buildOverlay = () => {
    ov = el('div');
    ov.id = 'ytlite-ov';

    const bar = el('div', 'yl-bar', ov);
    const title = el('div', 'yl-title', bar);
    const tag = el('span', 'yl-tag', bar);
    button(bar, 'expand', 'Voltar para a janela (⌘⇧P)', () => exitMini());
    button(bar, 'close', 'Fechar: pausa o vídeo e volta para a janela', () => { video()?.pause(); exitMini(); });
    bar.addEventListener('mousedown', (e) => { if (e.button === 0) invoke('mini_drag'); });
    bar.addEventListener('dblclick', () => exitMini());

    const ctl = el('div', 'yl-ctl', ov);
    const prog = el('div', 'yl-prog', ctl);
    const track = el('div', 'yl-track', prog);
    const fill = el('div', 'yl-fill', track);
    prog.addEventListener('click', (e) => {
      const v = video();
      if (!v || !isFinite(v.duration)) return;
      const r = track.getBoundingClientRect();
      v.currentTime = Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1) * v.duration;
    });
    const row = el('div', 'yl-row', ctl);
    const now = el('span', 'yl-time', row);
    const btns = el('div', 'yl-btns', row);
    button(btns, 'prev', 'Anterior', previous);
    const play = button(btns, 'play', 'Tocar ou pausar', () => {
      const v = video();
      if (v) v.paused ? v.play() : v.pause();
    }, true);
    button(btns, 'next', 'Próximo', () => document.querySelector('.ytp-next-button')?.click());
    const end = el('span', 'yl-time yl-end', row);

    ui = { title, tag, fill, now, end, play, playing: null };
    document.documentElement.appendChild(ov);
  };

  const previous = () => {
    const v = video();
    const prev = document.querySelector('.ytp-prev-button');
    if (v && v.currentTime > 3) v.currentTime = 0;
    else if (prev && prev.getAttribute('aria-disabled') !== 'true' && getComputedStyle(prev).display !== 'none') prev.click();
    else history.back();
  };

  const refresh = () => {
    if (!ov || !ui) return;
    const v = video();
    const name =
      document.querySelector('ytd-watch-metadata h1')?.textContent.trim() ||
      document.title.replace(/^\(\d+\)\s*/, '').replace(/\s*-\s*YouTube$/, '');
    const channel = document.querySelector('ytd-watch-metadata ytd-channel-name a, #owner ytd-channel-name a')?.textContent.trim();
    const label = name + (channel ? `\u0000${channel}` : '');
    if (ui.label !== label) {
      ui.label = label;
      const b = document.createElement('b');
      b.textContent = name || 'YouTube Lite';
      ui.title.replaceChildren(b);
      if (channel) {
        const s = document.createElement('span');
        s.textContent = ` · ${channel}`;
        ui.title.appendChild(s);
      }
    }
    const ad = !!player()?.classList.contains('ad-showing');
    const live = !!v && v.duration === Infinity;
    ui.tag.textContent = ad ? 'ANÚNCIO' : 'AO VIVO';
    ui.tag.style.display = ad || live ? 'inline-block' : 'none';
    ov.classList.toggle('yl-live', live);
    if (v) {
      ui.fill.style.width = `${isFinite(v.duration) && v.duration > 0 ? (v.currentTime / v.duration) * 100 : 0}%`;
      ui.now.textContent = fmt(v.currentTime);
      ui.end.textContent = fmt(v.duration);
      const playing = !v.paused;
      if (ui.playing !== playing) {
        ui.playing = playing;
        setIcon(ui.play, playing ? 'pause' : 'play');
      }
    }
  };

  // ---------- Entrar e sair ----------

  const nudge = () => {
    window.dispatchEvent(new Event('resize'));
    setTimeout(() => window.dispatchEvent(new Event('resize')), 350);
  };

  const mini = (on) => {
    if (!document.documentElement) return;
    try { sessionStorage.setItem(KEY, on ? '1' : ''); } catch (_) { /* privado */ }
    ensureStyle();
    const html = document.documentElement;
    if (on === html.classList.contains('ytlite-mini')) return;
    html.classList.toggle('ytlite-mini', on);
    clearInterval(timer);
    if (on) {
      if (!ov) buildOverlay();
      ov.style.display = '';
      ov.classList.add('ytlite-peek');
      setTimeout(() => ov && ov.classList.remove('ytlite-peek'), 1800);
      refresh();
      timer = setInterval(refresh, 250);
    } else if (ov) {
      ov.style.display = 'none';
    }
    nudge();
  };

  const toast = (text) => {
    ensureStyle();
    let t = document.getElementById('ytlite-toast');
    if (!t) {
      t = el('div', '', document.documentElement);
      t.id = 'ytlite-toast';
    }
    t.textContent = text;
    t.style.opacity = '1';
    clearTimeout(t.__hide);
    t.__hide = setTimeout(() => { t.style.opacity = '0'; }, 2200);
  };

  const requestMini = () => {
    const v = video();
    if (!v || !(v.currentSrc || v.src)) {
      toast('Abra um vídeo para usar o mini player');
      return;
    }
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    if (fs) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    mini(true);
    invoke('mini_enter');
  };

  const exitMini = () => {
    mini(false);
    invoke('mini_exit');
  };

  // ---------- PiP nativo (⌥⌘P / Ctrl+Alt+P) ----------

  const nativePip = () => {
    const v = video();
    if (!v) return;
    try {
      if (typeof v.webkitSetPresentationMode === 'function') {
        v.webkitSetPresentationMode(v.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
      } else if (document.pictureInPictureElement) {
        document.exitPictureInPicture();
      } else if (v.requestPictureInPicture) {
        v.requestPictureInPicture();
      }
    } catch (err) {
      console.warn('[YouTube Lite] PiP indisponível:', err);
    }
  };

  window.addEventListener('keydown', (e) => {
    const mod = navigator.platform.startsWith('Mac') ? e.metaKey : e.ctrlKey;
    if (mod && e.altKey && e.code === 'KeyP') {
      e.preventDefault();
      e.stopPropagation();
      nativePip();
    }
  }, true);

  // ---------- Botão ao lado do "Salvar" ----------

  const TIP = 'Modo player flutuante (PiP)  ⌘⇧P';

  // A barra de ações embaixo do vídeo: curtir, compartilhar, ..., Salvar, "⋯".
  const actionsMenu = () =>
    document.querySelector('ytd-watch-metadata #actions ytd-menu-renderer') ||
    document.querySelector('#above-the-fold #actions ytd-menu-renderer');

  // Mesmo visual do botão "⋯" vizinho, lido dele a cada vez: acompanha o tema claro ou
  // escuro e as mudanças de visual do YouTube.
  const matchLook = (btn, model) => {
    if (!model) return;
    if (btn.className !== model.className) btn.className = model.className;
    const c = getComputedStyle(model);
    const look = {
      width: c.width, height: c.height, 'border-radius': c.borderRadius,
      'background-color': c.backgroundColor, color: c.color,
    };
    for (const [k, v] of Object.entries(look)) {
      if (btn.style.getPropertyValue(k) !== v) btn.style.setProperty(k, v);
    }
  };

  const placeButton = () => {
    if (!location.pathname.startsWith('/watch') && !location.pathname.startsWith('/live')) return;
    const menu = actionsMenu();
    if (!menu) return;
    ensureStyle();
    let btn = document.getElementById('ytlite-pip-btn');
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'ytlite-pip-btn';
      btn.setAttribute('aria-label', TIP);
      btn.dataset.tip = TIP;
      const holder = document.createElement('div');
      holder.className = 'yt-spec-button-shape-next__icon';
      holder.appendChild(ICONS.pip());
      btn.appendChild(holder);
      btn.addEventListener('click', (e) => { e.stopPropagation(); requestMini(); });
    }
    // Logo antes do "⋯": à direita do último botão da fila, que é o "Salvar". Fica fora
    // das filas que o próprio YouTube monta, para não brigar com elas.
    const more = menu.querySelector(':scope > #button-shape, :scope > yt-button-shape');
    matchLook(btn, more && more.querySelector('button'));
    if (more) {
      if (more.previousElementSibling !== btn) more.before(btn);
    } else if (btn.parentElement !== menu) {
      menu.appendChild(btn);
    }
  };

  // O YouTube redesenha essa barra a cada vídeo: confere sempre que a página muda.
  let pending = 0;
  const schedulePlace = () => {
    if (pending) return;
    pending = requestAnimationFrame(() => { pending = 0; placeButton(); });
  };
  const watchPage = () => {
    if (!document.body) return;
    new MutationObserver(schedulePlace).observe(document.body, { childList: true, subtree: true });
    window.addEventListener('yt-navigate-finish', schedulePlace);
    schedulePlace();
  };
  if (document.body) watchPage();
  else document.addEventListener('DOMContentLoaded', watchPage);

  window.__ytLite = { mini, requestMini, exitMini };

  // Uma página recarregada no meio do mini player volta do mesmo jeito.
  try {
    if (sessionStorage.getItem(KEY) === '1') {
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mini(true));
      else mini(true);
    }
  } catch (_) { /* privado */ }
})();

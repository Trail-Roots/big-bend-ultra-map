/* Big Bend Ultra map embed: <script src="https://trail-roots.github.io/big-bend-ultra-map/embed.js" async></script>
   Inserts an iframe of ?view=embed right where the script tag is and keeps its height matched to the page (postMessage).
   Also: keeps the map's navbar pinned to the top of the HOST window (sends the iframe's position on scroll), and makes the host's
   Print give the real 8 print pages (a cross-origin iframe prints blank, so the built page images are printed instead). */
(function () {
  // schema.org event (Google event markup) for the HOST page: added to its <head> once, however many embeds / re-inits
  (function (ld) { if (!ld || document.querySelector('script[type="application/ld+json"][data-bbu-event]')) return; var j = document.createElement('script'); j.type = 'application/ld+json'; j.setAttribute('data-bbu-event', ''); j.text = ld.replace(/</g, '\\u003c'); (document.head || document.documentElement).appendChild(j); })(/*EVENTLD*/null);
  var s = document.currentScript; if (!s) return;
  var base = new URL('./', s.src), origin = base.origin;
  var f = document.createElement('iframe');
  f.src = base.href + '?view=embed&h=auto&hw=' + innerWidth + '&hh=' + innerHeight; /* host viewport up front: the first layout already uses the host's vw/vh */ f.title = 'Big Bend Ultra course map'; f.loading = 'lazy'; f.className = 'bbu-embed';
  // initial height = the page's measured height at this width (written in at build time), so the host doesn't shift when the iframe reports in
  var HT = /*HEIGHTS*/null;
  // HT = { hh: [host viewport heights], w: [[width, height at each hh], ...] }: linear in host height, linear in width within a layout (no blending across breakpoints)
  function atH(r, hh) { var H = HT.hh, i = 0; hh = Math.max(H[0], Math.min(H[H.length - 1], hh)); while (i < H.length - 2 && hh > H[i + 1]) i++; var a = r[i + 1], b = r[i + 2]; return Math.abs(b - a) < 100 ? a + (b - a) * (hh - H[i]) / (H[i + 1] - H[i]) : (hh - H[i] < H[i + 1] - hh ? a : b); }
  function est0(w, hh) { var T = HT.w; if (w <= T[0][0]) return atH(T[0], hh); for (var i = 0; i < T.length - 1; i++) { var a = atH(T[i], hh), b = atH(T[i + 1], hh); if (w < T[i + 1][0]) return Math.abs(b - a) < 200 ? a + (b - a) * (w - T[i][0]) / (T[i + 1][0] - T[i][0]) : a; } return atH(T[T.length - 1], hh); }
  function est(w, hw, hh) { if (!HT || !HT.w || !HT.w.length) return 900; var T = HT.w, k = 0; while (k < T.length - 1 && w >= T[k + 1][0]) k++; return Math.round(est0(w, hh) + (HT.s ? HT.s[k] * Math.max(0, Math.min(hw - w, 200)) : 0)); }
  f.setAttribute('allow', 'fullscreen'); f.style.cssText = 'display:block;width:100%;border:0;height:' + (s.dataset.height || '900') + 'px';
  s.parentNode.insertBefore(f, s.nextSibling);
  if (!s.dataset.height) f.style.height = est(f.getBoundingClientRect().width || s.parentNode.clientWidth || innerWidth, innerWidth, innerHeight) + 'px';
  // lightbox open inside the iframe: the iframe takes over the WHOLE host window (fixed, top layer) while it is open. A placeholder of the
  // same height keeps the host layout exactly where it was (no shift); host scrolling is locked and the scroll position restored on close.
  var full = null, pendingH = 0, pendingScroll = null, correction = 0;
  function cancelScrollCorrection() { if (correction) { clearTimeout(correction); correction = 0; } }
  ['wheel','touchstart','pointerdown'].forEach(function(type){addEventListener(type,cancelScrollCorrection,{passive:true});});
  addEventListener('keydown',function(ev){if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].indexOf(ev.key)>=0)cancelScrollCorrection();},{passive:true});
  // Visible fixed/sticky host bars at the top (Squarespace header, announcement bar, etc.).
  // Ignore full-screen overlays (mobile menus) and the iframe itself.
  function hostChromeHeight() {
    var h = 0, vw = innerWidth, vh = innerHeight, seen = [];
    function consider(el) {
      if (!el || el === f || el === mirror || (f && f.contains(el)) || seen.indexOf(el) >= 0) return;
      seen.push(el);
      var s = getComputedStyle(el);
      if ((s.position !== 'fixed' && s.position !== 'sticky') || s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0) return;
      var r = el.getBoundingClientRect();
      if (r.top > 12 || r.bottom <= 0) return;
      if (r.height < 16 || r.height > Math.min(220, vh * 0.35)) return;
      if (r.width < vw * 0.45) return;
      if (r.bottom > h) h = r.bottom;
    }
    var nodes = document.querySelectorAll('header, #header, .header, [data-header], .header-announcement-bar-wrapper, .sqs-announcement-bar, .announcement-bar');
    for (var i = 0; i < nodes.length; i++) consider(nodes[i]);
    var pts = [1, 8, 16, 28];
    for (var p = 0; p < pts.length; p++) {
      var stack = document.elementsFromPoint(Math.max(1, vw / 2), pts[p]) || [];
      for (var j = 0; j < stack.length; j++) consider(stack[j]);
    }
    return h;
  }
  function scrollRoot() {
    var se = document.scrollingElement || document.documentElement;
    if (se && se.scrollHeight > se.clientHeight + 5) return se;
    for (var el = f.parentElement; el && el !== document.documentElement; el = el.parentElement) {
      var oy = getComputedStyle(el).overflowY;
      if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && el.scrollHeight > el.clientHeight + 5) return el;
    }
    return se;
  }
  function rootScrollTop(root) { return root === document.documentElement || root === document.body ? (window.scrollY || document.documentElement.scrollTop || 0) : root.scrollTop; }
  function applyHostScroll(top, behavior) {
    var y = function () {
      var root = scrollRoot(), chrome = hostChromeHeight(), fr = f.getBoundingClientRect();
      if (root === document.documentElement || root === document.body) return fr.top + (window.scrollY || document.documentElement.scrollTop || 0) + (+top || 0) - chrome;
      var rr = root.getBoundingClientRect();
      return root.scrollTop + (fr.top + (+top || 0) - (rr.top + chrome));
    };
    var dest = Math.max(0, y()), smooth = behavior !== 'auto' && behavior !== 'instant';
    var root = scrollRoot(), opts = { top: dest, behavior: smooth ? 'smooth' : 'auto' };
    if (root === document.documentElement || root === document.body) window.scrollTo(opts);
    else if (root.scrollTo) root.scrollTo(opts);
    else root.scrollTop = dest;
    // Smooth scroll can be interrupted as the iframe leaves the takeover and reports a new
    // height; re-assert the destination once the layout has settled.
    cancelScrollCorrection();
    correction = setTimeout(function () {
      correction = 0;
      var now = rootScrollTop(scrollRoot()), next = Math.max(0, y());
      if (Math.abs(now - next) > 8) {
        var r = scrollRoot();
        if (r === document.documentElement || r === document.body) window.scrollTo({ top: next, behavior: 'auto' });
        else if (r.scrollTo) r.scrollTo({ top: next, behavior: 'auto' });
        else r.scrollTop = next;
      }
      pos();
    }, smooth ? 480 : 50);
  }
  function openFull() {
    if (full) return; var r = f.getBoundingClientRect(), de = document.documentElement, bd = document.body;
    full = { css: f.style.cssText, x: scrollX, y: scrollY, top: r.top, ph: document.createElement('div'), hO: de.style.overflow, bO: bd.style.overflow, hS: de.style.scrollbarGutter };
    full.ph.style.cssText = 'display:block;width:100%;height:' + r.height + 'px'; full.ph.setAttribute('aria-hidden', 'true'); f.parentNode.insertBefore(full.ph, f);
    var gutter = innerWidth - de.clientWidth; if (gutter > 0) de.style.scrollbarGutter = 'stable';
    de.style.overflow = 'hidden'; bd.style.overflow = 'hidden';
    // escape any trapping stacking context (transform / filter / contain / z-index on an ancestor, e.g. a page builder section):
    // move the iframe to <body> with the state-preserving moveBefore() where the browser has it (no reload); otherwise neutralise the
    // trapping properties on its ancestors for the time it is open. Both are undone exactly on close.
    full.anc = [];
    if (document.body.moveBefore) { full.mark = document.createComment('bbu-embed'); f.parentNode.insertBefore(full.mark, f); try { document.body.moveBefore(f, null); } catch (x) { full.mark.parentNode.removeChild(full.mark); full.mark = null; } }
    if (!full.mark) for (var el = f.parentElement; el && el !== document.documentElement; el = el.parentElement) { var cs = getComputedStyle(el);
      if (cs.transform !== 'none' || cs.filter !== 'none' || cs.perspective !== 'none' || (cs.contain && cs.contain !== 'none') || cs.willChange !== 'auto' || (cs.zIndex !== 'auto' && cs.position !== 'static') || cs.isolation === 'isolate' || (cs.backdropFilter && cs.backdropFilter !== 'none')) {
        full.anc.push([el, el.getAttribute('style')]); el.style.setProperty('transform', 'none', 'important'); el.style.setProperty('filter', 'none', 'important'); el.style.setProperty('perspective', 'none', 'important'); el.style.setProperty('contain', 'none', 'important'); el.style.setProperty('will-change', 'auto', 'important'); el.style.setProperty('z-index', 'auto', 'important'); el.style.setProperty('isolation', 'auto', 'important'); el.style.setProperty('backdrop-filter', 'none', 'important'); } }
    // 1px taller than the viewport on purpose: an iframe that exactly fills the viewport while the host can't scroll is promoted by Android
    // Chrome to the page's (implicit) root scroller, and after the takeover its document keeps the full-window layout size (360 x 696 inside a
    // 317 x 4300 frame): the page then overflows sideways and paints white from the lower aid stations down. The page inside also stops being
    // scrollable while it is full window (html.hostfull overflow:hidden), which rules the promotion out on its own as well.
    if (mirror) { mirrorVisible=false; mirror.style.visibility='hidden'; mirror.style.pointerEvents='none'; mirror.setAttribute('aria-hidden','true'); }
    f.contentWindow.postMessage({type:'bbu-nav-visible',visible:false},origin);
    f.style.cssText = 'display:block;position:fixed;inset:0 auto auto 0;width:100vw;height:calc(100vh + 1px);height:calc(100dvh + 1px);max-width:none;max-height:none;margin:0;padding:0;border:0;z-index:2147483647;background:transparent';
    window.scrollTo(full.x, full.y);
    f.contentWindow.postMessage({ type: 'bbu-full', on: true, top: full.top, w: innerWidth, h: innerHeight }, origin);
  }
  function closeFull() {
    if (!full) return; var F = full;
    // Keep `full` set until the iframe is back in its slot so a 100vh height
    // report cannot be applied mid-restore (that left a blank host page).
    f.style.cssText = F.css;
    var back = false;
    if (F.mark) {
      var p = F.mark.parentNode;
      if (p) {
        try { if (p.moveBefore) p.moveBefore(f, F.mark); else p.insertBefore(f, F.mark); back = true; }
        catch (x) { try { p.insertBefore(f, F.mark); back = true; } catch (y) {} }
      }
      if (F.mark.parentNode) F.mark.parentNode.removeChild(F.mark);
    }
    for (var i = F.anc.length - 1; i >= 0; i--) { var A = F.anc[i]; if (A[1] == null) A[0].removeAttribute('style'); else A[0].setAttribute('style', A[1]); }
    if (back || !F.mark) { F.ph.parentNode && F.ph.parentNode.removeChild(F.ph); } // never moved (no moveBefore): it is still in its slot, and moving it would reload it
    else if (F.ph && F.ph.parentNode) {
      // moveBefore failed: put the iframe back where the placeholder is so the slot does not collapse to a white gap.
      try { F.ph.parentNode.insertBefore(f, F.ph); F.ph.parentNode.removeChild(F.ph); back = true; } catch (z) {}
    }
    var de = document.documentElement; de.style.overflow = F.hO || ''; document.body.style.overflow = F.bO || ''; de.style.scrollbarGutter = F.hS || '';
    try { f.contentWindow && f.contentWindow.scrollTo(0, 0); } catch (e) {}
    var queued = pendingScroll; pendingScroll = null;
    if (queued) applyHostScroll(queued.top, queued.behavior);
    else { window.scrollTo(F.x, F.y); requestAnimationFrame(function () { window.scrollTo(F.x, F.y); pos(); }); }
    if (queued) pos();
    full = null;
    if (pendingH > 0) f.style.height = pendingH + 'px';
    f.contentWindow && f.contentWindow.postMessage({ type: 'bbu-full', on: false }, origin);
  }
  addEventListener('message', function (e) {
    if (e.origin !== origin || e.source !== f.contentWindow || !e.data) return;
    if (e.data.type === 'bbu-scroll-to') {
      var top = +e.data.top; if (!isFinite(top)) return;
      if (full) { pendingScroll = { top: top, behavior: e.data.behavior }; return; }
      applyHostScroll(top, e.data.behavior); pos(); return;
    }
    if (e.data.type === 'bbu-modal') { if (e.data.open) openFull(); else closeFull(); return; }
    if (e.data.type === 'bbu-scroll-by') {
      if (full) return;
      var dy = +e.data.dy;
      if (!isFinite(dy) || !dy) return;
      cancelScrollCorrection();
      window.scrollBy({top:dy,behavior:'instant'});
      pos();
      return;
    }
    if (e.data.type === 'bbu-user-scroll') { cancelScrollCorrection(); return; }
    if (e.data.type !== 'bbu-embed-height') return;
    var h = Math.ceil(+e.data.height);
    if (!full && f.style.height === h + 'px') return; if (h > 0) { pendingH = h; if (full) return; f.style.height = h + 'px'; }
    send(); pos();
  });
  // tell the page the HOST viewport size (its vh/vw limits use it); only on change, and the iframe's own height never alters it, so no feedback loop
  var sent = '';
  function send(force) { if (full && f.contentWindow) { f.contentWindow.postMessage({ type: 'bbu-host-viewport', w: innerWidth, h: innerHeight }, origin); return; } var v = innerWidth + 'x' + innerHeight; if (!f.contentWindow || (v === sent && !force)) return; sent = v; f.contentWindow.postMessage({ type: 'bbu-host-viewport', w: innerWidth, h: innerHeight }, origin); }
  // pinned navbar: the iframe's top edge relative to the host viewport (negative once scrolled past)
  var raf = 0;

  // The pinned navbar is rendered in the host, where the browser keeps it fixed during scrolling.
  // The embedded navbar remains in its natural position and is the single source of actions.
  var mirror = null, mirrorReady = false, mirrorData = null, mirrorVisible = false, mirrorLast = '';
  function mirrorRender() {
    if (!mirror || !mirrorData) return;
    var doc = mirror.contentDocument;
    if (!doc || !doc.body) return;
    var d = mirrorData, old = doc.querySelector('.topnav');
    var focused = old ? Array.prototype.indexOf.call(old.querySelectorAll('a,button'), doc.activeElement) : -1;
    doc.documentElement.className = d.htmlClass;
    doc.documentElement.style.cssText = d.htmlStyle;
    var temp = doc.createElement('template');
    temp.innerHTML = d.html;
    var n = temp.content.firstElementChild;
    if (!n) return;
    n.removeAttribute('style');
    n.classList.remove('navhide', 'navshow');
    n.classList.add('pinned');
    // This copied navbar belongs to the host origin, where browsers ignore download on cross-origin PDF links.
    Array.prototype.forEach.call(n.querySelectorAll('a[href]'), function(a) {
      var href = a.getAttribute('href') || '';
      if (/\.pdf(?:[?#].*)?$/i.test(href)) {
        a.setAttribute('href', new URL(href, base.href).href);
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener');
        a.removeAttribute('download');
      }
    });
    var oldGroup = old && old.querySelector('.navsegments');
    var newGroup = n.querySelector('.navsegments');
    var oldPill = oldGroup && oldGroup.querySelector('.nav-toggle-pill');
    var newPill = newGroup && newGroup.querySelector('.nav-toggle-pill');
    var win = doc.defaultView, previousToggle = null;
    if (oldPill && newPill && win && !win.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      var oldOptions = Array.prototype.slice.call(oldGroup.querySelectorAll(':scope > a'));
      var newOptions = Array.prototype.slice.call(newGroup.querySelectorAll(':scope > a'));
      var oldActive = oldOptions.findIndex(function(a){return a.classList.contains('nav-toggle-on');});
      var newActive = newOptions.findIndex(function(a){return a.classList.contains('nav-toggle-on');});
      var continuing = [oldPill].concat(oldOptions).some(function(e){
        return e.getAnimations && e.getAnimations().some(function(a){return a.playState === 'running' || a.pending;});
      });
      if (oldActive !== newActive || continuing) {
        var remaining = 200;
        if (oldActive === newActive) {
          var running = [oldPill].concat(oldOptions).flatMap(function(e){return e.getAnimations ? e.getAnimations() : [];});
          var rests = running.map(function(a){
            var duration = a.effect && a.effect.getTiming().duration;
            return typeof duration === 'number' && typeof a.currentTime === 'number' ? Math.max(0,duration-a.currentTime) : 0;
          });
          remaining = Math.max.apply(null,[0].concat(rests));
        }
        previousToggle = {
          left: win.getComputedStyle(oldPill).left,
          width: win.getComputedStyle(oldPill).width,
          colors: oldOptions.map(function(a){return win.getComputedStyle(a).color;}),
          duration: remaining
        };
      }
    }
    if (old) old.replaceWith(n); else doc.body.appendChild(n);
    if (newGroup) mirrorToggleSize(newGroup);
    if (previousToggle && previousToggle.duration > 0) {
      var timing = {duration:previousToggle.duration,easing:'ease'};
      var np = win.getComputedStyle(newPill);
      if (np.left !== previousToggle.left || np.width !== previousToggle.width) {
        newPill.animate([
          {left:previousToggle.left,width:previousToggle.width},
          {left:np.left,width:np.width}
        ],timing);
      }
      Array.prototype.forEach.call(newGroup.querySelectorAll(':scope > a'),function(a,i){
        var color=win.getComputedStyle(a).color;
        if(previousToggle.colors[i] && previousToggle.colors[i]!==color) {
          a.animate([{color:previousToggle.colors[i]},{color:color}],timing);
        }
      });
    }
    if (focused >= 0) { var focus = n.querySelectorAll('a,button')[focused]; if (focus) focus.focus({preventScroll:true}); }
    mirrorSize();
  }
  function mirrorToggleSize(group) {
    var pill=group && group.querySelector('.nav-toggle-pill');
    var active=group && group.querySelector(':scope > a.nav-toggle-on');
    if(!pill || !active)return;
    var g=group.getBoundingClientRect(),a=active.getBoundingClientRect();
    if(!g.width || !g.height || !a.width)return;
    var win=group.ownerDocument.defaultView,cs=win.getComputedStyle(active);
    var scale=group.offsetWidth&&Math.abs(g.width-group.offsetWidth)>1?g.width/group.offsetWidth:1;
    var bl=parseFloat(cs.borderLeftWidth)||0,br=parseFloat(cs.borderRightWidth)||0;
    var left=((a.left-g.left)/scale-group.clientLeft+bl+2)+'px';
    var width=(a.width/scale-bl-br-4)+'px';
    if(pill.style.left!==left || pill.style.width!==width){
      var transition=pill.style.transition;
      pill.style.transition='none';
      pill.style.left=left;pill.style.width=width;
      void pill.offsetWidth;
      pill.style.transition=transition;
    }
  }
  function mirrorSize() {
    if (!mirror) return;
    var doc = mirror.contentDocument, n = doc && doc.querySelector('.topnav');
    if (!n) return;
    mirrorToggleSize(n.querySelector('.navsegments'));
    var r = n.getBoundingClientRect(), bottom = r.bottom;
    if (n.classList.contains('menu-open')) {
      var menu = n.querySelector('.sitenav');
      if (menu) bottom = Math.max(bottom, menu.getBoundingClientRect().bottom);
    }
    var h = Math.ceil(bottom + 4) + 'px';
    if (mirror.style.height !== h) mirror.style.height = h;
  }
  function mirrorInit(d) {
    mirror = document.createElement('iframe');
    mirror.className = 'bbu-host-nav';
    mirror.title = 'Big Bend Ultra navigation';
    mirror.setAttribute('aria-hidden','true');
    mirror.tabIndex = -1;
    mirror.style.cssText = 'position:fixed;top:0;left:0;width:0;height:48px;border:0;margin:0;padding:0;z-index:1000;display:block;visibility:hidden;pointer-events:none;background:transparent;overflow:hidden;touch-action:pan-y pinch-zoom';
    var escHtml = function(v){return String(v).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');};
    mirror.onload = function() {
      var doc = mirror.contentDocument;
      if(doc)doc.addEventListener('pointermove',function(e){if(e.pointerType==='mouse'&&f.contentWindow)f.contentWindow.postMessage({type:'bbu-host-pointer-leave'},origin);},{passive:true});
      if (!doc) return;
      doc.addEventListener('click', function(e) {
        var el = e.target.closest && e.target.closest('.topnav a,.topnav button');
        if (!el) return;
        var href = el.getAttribute('href') || '';
        if (el.tagName === 'A' && href.charAt(0) !== '#') return;
        e.preventDefault();
        var n = doc.querySelector('.topnav');
        var index = Array.prototype.indexOf.call(n.querySelectorAll('a,button'), el);
        f.contentWindow.postMessage({type:'bbu-nav-click',index:index}, origin);
      }, true);
      doc.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') f.contentWindow.postMessage({type:'bbu-nav-close'}, origin);
      });
      // Forward wheel movement over the host navbar without letting the small frame capture it.
      doc.addEventListener('wheel', function(e) {
        if (e.ctrlKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
        var unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
        e.preventDefault();
        cancelScrollCorrection();
        window.scrollBy({top:e.deltaY * unit,behavior:'instant'}); /* 'auto' would follow the host's scroll-behavior:smooth (Squarespace) and fast wheel steps would cut each other short */
      }, {passive:false});
      mirrorRender();
      var loaded = function() {
        mirrorSize();
        mirrorReady = true;
        f.contentWindow.postMessage({type:'bbu-nav-ready'},origin);
        pos();
      };
      var link = doc.querySelector('link[rel=stylesheet]');
      if (link && !link.sheet) { link.addEventListener('load',loaded,{once:true}); }
      else loaded();
      new ResizeObserver(mirrorSize).observe(doc.body);
    };
    mirror.srcdoc = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="' + escHtml(base.href) + '"><link rel="stylesheet" href="' + escHtml(d.css) + '"><style>html,body{margin:0!important;padding:0!important;width:100%!important;height:100%!important;min-height:100%!important;background:transparent!important;overflow:hidden!important}html body .topnav{position:relative!important;top:auto!important;transform:none!important;transition:none!important;visibility:visible!important;opacity:1!important;will-change:auto!important}</style></head><body class="' + escHtml(d.bodyClass) + '"></body></html>';
    document.body.appendChild(mirror);
  }
  function mirrorUpdate(top, chrome) {
    if (!mirror || !mirrorReady || !mirrorData) return;
    var r = f.getBoundingClientRect();
    var visible = !full && !mirrorData.hidden && r.top + mirrorData.offset <= chrome && r.bottom > chrome;
    var left = r.left + 'px', width = r.width + 'px', y = chrome + 'px';
    if (mirror.style.left !== left) mirror.style.left = left;
    if (mirror.style.width !== width) mirror.style.width = width;
    if (mirror.style.top !== y) mirror.style.top = y;
    var available = r.bottom - chrome;
    var clip = visible && available < mirror.offsetHeight ? 'inset(0 0 ' + Math.max(0,mirror.offsetHeight-available) + 'px 0)' : '';
    if (mirror.style.clipPath !== clip) mirror.style.clipPath = clip;
    if (visible !== mirrorVisible) {
      mirrorVisible = visible;
      mirror.style.visibility = visible ? 'visible' : 'hidden';
      mirror.style.pointerEvents = visible ? 'auto' : 'none';
      mirror.setAttribute('aria-hidden', visible ? 'false' : 'true');
      mirror.tabIndex = visible ? 0 : -1;
      f.contentWindow.postMessage({type:'bbu-nav-visible',visible:visible},origin);
    }
  }
  addEventListener('message', function(e) {
    if (e.origin !== origin || e.source !== f.contentWindow || !e.data) return;
    if (e.data.type === 'bbu-nav-init') {
      f.contentWindow.postMessage({type:'bbu-nav-host'},origin);
    } else if (e.data.type === 'bbu-nav-content') {
      mirrorData = e.data;
      if (!mirror) mirrorInit(mirrorData);
      else {
        var doc=mirror.contentDocument;
        if(doc && doc.body) mirrorRender();
      }
      pos();
    }
  });
  addEventListener('click', function(e) {
    if(mirrorVisible && e.target !== mirror) f.contentWindow.postMessage({type:'bbu-nav-close'},origin);
  }, {passive:true});
  var mirrorPrint = document.createElement('style');
  mirrorPrint.textContent='@media print{.bbu-host-nav{display:none!important}}';
  document.head.appendChild(mirrorPrint);

  function pos() { if (raf || full) return; raf = requestAnimationFrame(function () { raf = 0; if (f.contentWindow) { var fr = f.getBoundingClientRect(), chrome = hostChromeHeight(); mirrorUpdate(fr.top, chrome); f.contentWindow.postMessage({ type: 'bbu-host-scroll', top: fr.top, chrome: chrome }, origin); } }); }
  addEventListener('scroll', pos, { passive: true });
  // touch: the first move of a host-page swipe tells the page to tuck its pinned navbar away before the scroll starts (passive: never blocks scrolling)
  addEventListener('pointerdown', function(e){ if(e.target !== f) f.contentWindow && f.contentWindow.postMessage({type:'bbu-dismiss-profile-tip'},origin); }, true);
  addEventListener('keydown', function(e){ if(e.key === 'Escape') f.contentWindow && f.contentWindow.postMessage({type:'bbu-dismiss-profile-tip'},origin); }, true);
  // Crossing out of the iframe straight onto the host page does not always fire a leave event inside it.
  addEventListener('pointermove', function(e){ if(e.pointerType === 'mouse' && e.target !== f && f.contentWindow) f.contentWindow.postMessage({type:'bbu-host-pointer-leave'},origin); }, {passive:true});
  var tm = false; addEventListener('touchstart', function () { tm = false; }, { passive: true });
  addEventListener('touchmove', function () { if (tm || full || !f.contentWindow) return; tm = true; f.contentWindow.postMessage({ type: 'bbu-host-touchmove' }, origin); }, { passive: true });
  f.addEventListener('load', function () { send(true); pos(); });
  addEventListener('resize', function () { send(); pos(); }); addEventListener('orientationchange', function () { setTimeout(send, 100); });
  // print: the built print pages as images (preloaded), only they print; landscape / portrait per page
  var box = document.createElement('div'); box.className = 'bbu-print'; box.setAttribute('aria-hidden', 'true');
  var st = document.createElement('style');
  st.textContent = '.bbu-print{display:none}@page bbuL{size:letter landscape;margin:0}@page bbuP{size:letter portrait;margin:0}' +
    '@media print{body>*:not(.bbu-print){display:none!important}html,body{margin:0!important;padding:0!important;background:#fff!important}.bbu-print{display:block!important}' +
    '.bbu-print div{break-after:page;page-break-after:always;overflow:hidden}.bbu-print div:last-child{break-after:auto;page-break-after:auto}' +
    '.bbu-print .L{page:bbuL;width:11in;height:8.5in}.bbu-print .P{page:bbuP;width:8.5in;height:11in}.bbu-print img{display:block;width:100%;height:100%;object-fit:contain}}';
  document.head.appendChild(st);
  fetch(base.href + 'print/pages.json').then(function (r) { return r.json(); }).then(function (P) {
    P.forEach(function (p) { var d = document.createElement('div'), i = new Image(); d.className = p.o; i.alt = ''; i.decoding = 'sync'; i.src = base.href + p.src; d.appendChild(i); box.appendChild(d); });
    document.body.appendChild(box);
  }).catch(function () {});
  addEventListener('beforeprint', function () { if (box.parentNode !== document.body || box.nextSibling) document.body.appendChild(box); });
})();

/*
 * The app's shim, added to each page as it is served. The page on disk is not
 * changed.
 *
 * It does three things:
 *   1. sends model downloads through the app's own store, so every megabyte is
 *      something the models screen can show and delete, and asks first, with the
 *      size next to the phone's free space;
 *   2. feeds the phone's motion sensors into the page, because the WebView's own
 *      devicemotion event is not dependable on Android;
 *   3. marks the pages whose model is already stored, so nothing refetches 63 MB
 *      without saying so.
 *
 * Without the bridge (a plain browser) every part of it steps out of the way and
 * the page behaves exactly as the web version does.
 */
(function () {
  "use strict";

  var B = window.Daya || null;
  var WARN_HEADROOM = 200 * 1024 * 1024; // warn when free space is within 200 MB of the download

  function call(name) {
    if (!B || typeof B[name] !== "function") return null;
    try {
      return B[name].apply(B, Array.prototype.slice.call(arguments, 1));
    } catch (e) {
      return null;
    }
  }

  function parse(text) {
    if (!text) return null;
    try { return JSON.parse(text); } catch (e) { return null; }
  }

  function bytes(n) {
    n = Number(n) || 0;
    // Decimal, like the pages: 63,221,984 B is the 63.2 MB they state.
    if (n >= 1e9) return (n / 1e9).toFixed(1) + " GB";
    if (n >= 1e6) return (n / 1e6).toFixed(1) + " MB";
    if (n >= 1e3) return Math.round(n / 1e3) + " kB";
    return n + " B";
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  // ---------------------------------------------------------------------------
  // 1. the model store

  // The pages keep their own copy of a downloaded file in the browser cache.
  // The store is the copy now, so the cache writes become no-ops: same API, no
  // second copy of 63 MB on the phone.
  try {
    if (window.Cache && Cache.prototype) {
      var noop = function () { return Promise.resolve(); };
      Cache.prototype.put = noop;
      Cache.prototype.add = noop;
      Cache.prototype.addAll = noop;
    }
  } catch (e) { /* no cache API: nothing to neutralise */ }

  var banner = null;
  function ensureBanner() {
    if (banner) return banner;
    banner = document.createElement("div");
    banner.id = "daya-progress";
    banner.style.cssText = [
      "position:fixed", "left:0", "right:0", "bottom:0", "z-index:2147483646",
      "background:#ffffff", "color:#1f2933", "font:13px/1.4 system-ui,sans-serif",
      "padding:10px 14px", "border-top:1px solid #e4e7eb", "display:none"
    ].join(";");
    banner.innerHTML = '<div id="daya-progress-text"></div>' +
      '<div style="height:4px;background:#e4e7eb;margin-top:7px;border-radius:2px;overflow:hidden">' +
      '<div id="daya-progress-bar" style="height:4px;width:0;background:#4f46e5"></div></div>';
    document.body.appendChild(banner);
    return banner;
  }

  function showProgress(text, fraction) {
    var el = ensureBanner();
    el.style.display = "block";
    el.querySelector("#daya-progress-text").textContent = text;
    el.querySelector("#daya-progress-bar").style.width =
      Math.max(0, Math.min(100, Math.round((fraction || 0) * 100))) + "%";
  }

  function hideProgress() {
    if (banner) banner.style.display = "none";
  }

  function ask(detail) {
    return new Promise(function (resolve) {
      var free = Number(detail.free) || 0;
      var size = Number(detail.bytes) || 0;
      var tight = free > 0 && free - size < WARN_HEADROOM;

      var sheet = document.createElement("div");
      sheet.style.cssText = [
        "position:fixed", "inset:0", "z-index:2147483647", "background:rgba(31,41,51,.45)",
        "display:flex", "align-items:flex-end", "justify-content:center"
      ].join(";");

      var card = document.createElement("div");
      card.style.cssText = [
        "background:#ffffff", "color:#1f2933", "font:14px/1.5 system-ui,sans-serif",
        "width:100%", "max-width:560px", "padding:18px 18px 14px",
        "border-top:1px solid #e4e7eb", "border-radius:14px 14px 0 0", "box-sizing:border-box"
      ].join(";");

      var title = document.createElement("div");
      title.textContent = tight ? "Not enough room" : "Download this model?";
      title.style.cssText = "font-weight:600;font-size:16px;margin-bottom:8px";

      var name = document.createElement("div");
      name.textContent = detail.name || detail.id || "Model";
      name.style.cssText = "margin-bottom:6px";

      var numbers = document.createElement("div");
      numbers.textContent = bytes(size) + " to download. This phone has " + bytes(free) + " free.";
      numbers.style.cssText = "color:#52606d;margin-bottom:6px";

      var note = document.createElement("div");
      note.textContent = tight
        ? "That leaves too little room to be safe, so this download has not started. Free space first, or delete a model you no longer need."
        : "It is stored inside the app, not the browser cache. The models screen can delete it again at any time.";
      note.style.cssText = "color:#52606d;font-size:13px;margin-bottom:14px";

      var row = document.createElement("div");
      row.style.cssText = "display:flex;gap:10px;justify-content:flex-end";

      function button(label, primary, onClick) {
        var b = document.createElement("button");
        b.textContent = label;
        b.style.cssText = [
          "font:inherit", "padding:9px 14px", "border-radius:9px", "cursor:pointer",
          primary ? "background:#4f46e5;color:#ffffff;border:1px solid #4f46e5"
                  : "background:#ffffff;color:#4f46e5;border:1px solid #4f46e5"
        ].join(";");
        b.addEventListener("click", onClick);
        return b;
      }

      function close(answer) {
        if (sheet.parentNode) sheet.parentNode.removeChild(sheet);
        resolve(answer);
      }

      if (tight) {
        row.appendChild(button("Free space", true, function () {
          close(false);
          var cb = call("openModels");
          if (cb === null && window.Daya && window.Daya.openModels) window.Daya.openModels();
        }));
        row.appendChild(button("Not now", false, function () { close(false); }));
      } else {
        row.appendChild(button("Not now", false, function () { close(false); }));
        row.appendChild(button("Download", true, function () { close(true); }));
      }

      card.appendChild(title);
      card.appendChild(name);
      card.appendChild(numbers);
      card.appendChild(note);
      card.appendChild(row);
      sheet.appendChild(card);
      document.body.appendChild(sheet);
    });
  }

  async function waitFor(id, label) {
    for (;;) {
      var s = parse(call("status", id));
      if (!s) throw new Error("The app did not answer for " + id);
      if (s.state === "ready") { hideProgress(); return; }
      if (s.state === "failed") { hideProgress(); throw new Error(s.error || "download failed"); }
      var total = Number(s.total) || 0;
      var loaded = Number(s.loaded) || 0;
      showProgress("Downloading " + label + ": " + bytes(loaded) + " of " + bytes(total),
        total > 0 ? loaded / total : 0);
      await sleep(250);
    }
  }

  function localFor(url) {
    var r = parse(call("ensure", url));
    return r && r.state === "ready" ? r.local : null;
  }

  async function resolveModel(url) {
    if (!B) return null;
    var r = parse(call("ensure", url));
    if (!r || r.state === "pass") return null;
    if (r.state === "ready") return r.local;
    if (r.state === "downloading") {
      await waitFor(r.id, r.name || r.id);
      return localFor(url);
    }
    if (r.state === "extra") {
      // A sidecar of a model that is already stored: same folder, no new question.
      call("startExtra", r.id, r.url);
      await waitFor(r.id, r.name || r.id);
      return localFor(url);
    }
    var yes = await ask(r);
    if (!yes) throw new Error("The download was not started.");
    call("startDownload", r.id);
    await waitFor(r.id, r.name || r.id);
    var local = localFor(url);
    if (!local) throw new Error("The download finished but the file is not in the store.");
    return local;
  }

  var originalFetch = window.fetch ? window.fetch.bind(window) : null;
  if (originalFetch) {
    window.fetch = function (input, init) {
      var url = typeof input === "string" ? input
        : (input && input.url) ? input.url : String(input);
      if (!B || !/^https?:\/\//i.test(url)) return originalFetch(input, init);
      return resolveModel(url).then(function (local) {
        if (!local) return originalFetch(input, init);
        var target = typeof input === "string" ? local : new Request(local, input);
        return originalFetch(target, init);
      }, function (err) {
        // A refused download must fail the page's fetch, not silently hit the network.
        throw err;
      });
    };
  }

  // ---------------------------------------------------------------------------
  // 2. the phone's motion sensors

  if (!window.DeviceMotionEvent) {
    window.DeviceMotionEvent = function DeviceMotionEvent() {};
  }

  var motionHandlers = [];
  var motionWanted = false;

  function motionStart() {
    if (motionWanted) return;
    motionWanted = true;
    call("motionStart");
  }

  window.__dayaMotion = function (d) {
    if (!motionWanted) return;
    var ev = {
      accelerationIncludingGravity: d.ag,
      acceleration: d.a,
      rotationRate: d.rr,
      interval: d.interval,
      timeStamp: (window.performance && performance.now) ? performance.now() : Date.now()
    };
    for (var i = 0; i < motionHandlers.length; i++) {
      try { motionHandlers[i](ev); } catch (e) { /* one bad listener is not the page's problem */ }
    }
  };

  var addListener = window.addEventListener.bind(window);
  var removeListener = window.removeEventListener.bind(window);

  window.addEventListener = function (type, fn, opts) {
    if (type === "devicemotion" && typeof fn === "function") {
      if (motionHandlers.indexOf(fn) < 0) motionHandlers.push(fn);
      motionStart();
      return;
    }
    return addListener(type, fn, opts);
  };

  window.removeEventListener = function (type, fn, opts) {
    if (type === "devicemotion") {
      var i = motionHandlers.indexOf(fn);
      if (i >= 0) motionHandlers.splice(i, 1);
      return;
    }
    return removeListener(type, fn, opts);
  };

  try {
    Object.defineProperty(window, "ondevicemotion", {
      configurable: true,
      get: function () { return motionHandlers[0] || null; },
      set: function (fn) {
        motionHandlers.length = 0;
        if (typeof fn === "function") { motionHandlers.push(fn); motionStart(); }
      }
    });
  } catch (e) { /* a page that defines it itself keeps its own */ }

  // ---------------------------------------------------------------------------
  // 3. which pages already have their model

  function markStoredPages() {
    if (!B) return;
    var pages = parse(call("pages"));
    if (!pages) return;
    var links = document.querySelectorAll('a[href$=".html"]');
    for (var i = 0; i < links.length; i++) {
      var href = links[i].getAttribute("href") || "";
      var name = href.split("/").pop();
      var info = pages[name];
      if (!info || !info.stored) continue;
      if (links[i].querySelector(".daya-stored")) continue;
      var chip = document.createElement("span");
      chip.className = "daya-stored";
      chip.textContent = "downloaded · " + bytes(info.bytes);
      chip.style.cssText = [
        "display:inline-block", "margin-left:8px", "padding:1px 7px", "border-radius:9px",
        "font-size:11px", "line-height:1.6", "background:#123524", "color:#7ee0a6",
        "border:1px solid #1d5b3a", "white-space:nowrap", "vertical-align:middle"
      ].join(";");
      links[i].appendChild(chip);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", markStoredPages);
  } else {
    markStoredPages();
  }
})();

// The thin shell: find a hub that answers, then hand the whole window to its /tv/ page,
// which keeps the app's webOS powers (Back key, screensaver block, localStorage).
// webOS 22 runs Chromium 87: no build step, so plain ES2017 at most.
window.startLauncher = function (options) {
  var hubs = options.hubs || [];
  var open = options.open;
  var el = /^el/i.test(navigator.language || "");
  var T = el
    ? {
        connecting: "Σύνδεση με τον κόμβο…",
        offline: "Ο κόμβος δεν είναι διαθέσιμος",
        retryIn: function (s) {
          return "Νέα προσπάθεια σε " + s + " δ";
        },
        hint: "OK: δοκιμή τώρα · Πίσω: έξοδος",
      }
    : {
        connecting: "Connecting to the hub…",
        offline: "Hub offline",
        retryIn: function (s) {
          return "Retrying in " + s + " s";
        },
        hint: "OK: retry now · Back: exit",
      };
  var KEY_OK = 13,
    KEY_BACK = 461,
    KEY_ESC = 27;
  var status = document.getElementById("status");
  var detail = document.getElementById("detail");
  document.getElementById("hint").textContent = T.hint;
  var attempt = 0,
    retryAt = 0,
    tick = null,
    busy = false;

  // The app's origin is file://, so the answer is opaque: any answer means the hub is up.
  function probe(hub) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () {
      ctrl.abort();
    }, 3000);
    return fetch(hub + "/tv/", {
      mode: "no-cors",
      cache: "no-store",
      signal: ctrl.signal,
    })
      .then(function () {
        return hub;
      })
      .finally(function () {
        clearTimeout(timer);
      });
  }

  // The first hub that answers wins (Promise.any is newer than the TV).
  function firstAlive() {
    return new Promise(function (resolve, reject) {
      var left = hubs.length;
      if (!left) reject();
      hubs.forEach(function (hub) {
        probe(hub).then(resolve, function () {
          if (--left === 0) reject();
        });
      });
    });
  }

  function check() {
    if (busy) return;
    busy = true;
    clearInterval(tick);
    attempt++;
    if (attempt === 1) status.textContent = T.connecting;
    detail.textContent = hubs.join("  ·  ");
    firstAlive().then(
      function (hub) {
        open(hub + "/tv/");
      },
      function () {
        busy = false;
        document.body.className = "offline";
        status.textContent = T.offline;
        retryAt = Date.now() + Math.min(2000 * attempt, 15000);
        countdown();
        tick = setInterval(countdown, 500);
      },
    );
  }

  function countdown() {
    var s = Math.ceil((retryAt - Date.now()) / 1000);
    if (s <= 0) {
      check();
      return;
    }
    detail.textContent = T.retryIn(s);
  }

  document.addEventListener("keydown", function (e) {
    if (e.keyCode === KEY_OK) {
      e.preventDefault();
      check();
    } else if (e.keyCode === KEY_BACK || e.keyCode === KEY_ESC) {
      e.preventDefault();
      window.close();
    }
  });
  // The TV may keep the app in the background while it is off: try at once when shown.
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) check();
  });
  check();
};

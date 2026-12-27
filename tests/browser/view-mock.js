// Test-only double of the controller contract: snapshot/subscribe/addTitle/
// toggleDone. Starts "loading" and flips to "ready" after one tick so the
// loading path is exercised too.
(function () {
  var items = [
    { id: "item-a", title: "finish report", note: "two pages", due: "2026-11-20", done: false },
    { id: "item-b", title: "already done chore", note: null, due: null, done: true },
    { id: "item-c", title: "sneaky <img src=x onerror=alert(1)>", note: null, due: null, done: false }
  ];
  var status = "loading";
  var error = null;
  var listeners = [];
  function emit() { listeners.slice().forEach(function (fn) { fn(); }); }
  window.ItdController = {
    snapshot: function () {
      return { status: status, error: error, items: items.slice() };
    },
    subscribe: function (fn) {
      listeners.push(fn);
      return function () {
        listeners = listeners.filter(function (l) { return l !== fn; });
      };
    },
    addTitle: function (t) {
      items.push({ id: "item-new-" + items.length, title: t, note: null, due: null, done: false });
      emit();
    },
    toggleDone: function (id) {
      items = items.map(function (it) {
        return it.id === id ? { id: it.id, title: it.title, note: it.note, due: it.due, done: !it.done } : it;
      });
      emit();
    }
  };
  setTimeout(function () { status = "ready"; emit(); }, 0);
  // The states the page can be handed besides "ready": the controller failing,
  // and a list where nothing is unfinished. The driver switches to each one so
  // the branches that show them are driven rather than counted as dead.
  window.__viewMock = {
    setStatus: function (next, reason) {
      status = next;
      error = reason || null;
      emit();
    },
    setItems: function (next) {
      items = next.slice();
      emit();
    }
  };
})();

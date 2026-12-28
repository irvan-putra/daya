// Installs a browser-AI API whose availability check fails. The page asks once,
// at load, and has a message for exactly this: the API is there and the check
// did not answer. Served as a script before the page's own, because the page
// reads window.LanguageModel the moment its script runs.
window.LanguageModel = {
  availability: function () {
    return Promise.reject(new Error("the availability check did not answer"));
  },
};

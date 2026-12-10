// In-app navigation for the band's home-screen results app.
// Pages opened from the app show a "Back to results" pill (iPhone home-screen apps have no back button),
// and the Android back button returns to the previous screen instead of closing the app.
(function () {
  const onResults = /results\.html$/.test(location.pathname);
  let fromApp = false;
  try {
    if (onResults) sessionStorage.setItem("r4c-from-app", "1");
    fromApp = sessionStorage.getItem("r4c-from-app") === "1";
  } catch (e) {}
  window.R4CNav = { fromApp };
  if (onResults || !fromApp) return;
  function addPill() {
    const b = document.createElement("button");
    b.type = "button"; b.className = "app-back"; b.innerHTML = "&larr; Results";
    b.onclick = () => {
      // go back if the previous page in this window is the results app, otherwise open it fresh
      if (history.length > 1 && document.referrer && /results\.html/.test(document.referrer)) history.back();
      else location.href = "results.html";
    };
    document.body.appendChild(b);
  }
  if (document.body) addPill(); else document.addEventListener("DOMContentLoaded", addPill);
})();

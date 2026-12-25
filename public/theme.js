// Runs before the first paint so the page never flashes the wrong theme.
(() => {
  let theme;
  try {
    const cookie = document.cookie.split("; ").find((c) => c.startsWith("prefs="));
    theme = cookie && JSON.parse(decodeURIComponent(cookie.slice(6))).theme;
  } catch {
    // An unreadable cookie means default preferences.
  }
  const dark = theme ? theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.classList.toggle("dark", dark);
})();

/* Hosted mock only. Runs before DWC modules; does not contact a controller. */
(() => {
  let blocked = 0;
  const isController = value => {
    const url = new URL(typeof value === "string" ? value : value.url ?? String(value), location.href);
    return /(?:^|\/)rr_[^/]*|(?:^|\/)machine(?:\/|$)/.test(url.pathname);
  };
  const report = () => {
    const badge = document.getElementById("mock-network-audit");
    if (badge) badge.textContent = `MOCK NETWORK · controller attempts blocked: ${blocked}`;
  };
  const deny = () => { blocked++; report(); return new Error("Controller requests are disabled in Hosted Mock Lab"); };
  const originalFetch = window.fetch.bind(window);
  window.fetch = (input, options) => isController(input) ? Promise.reject(deny()) : originalFetch(input, options);
  const originalOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url, ...args) {
    if (isController(String(url))) throw deny();
    return originalOpen.call(this, method, url, ...args);
  };
  for (const name of ["WebSocket", "EventSource"]) {
    const Original = window[name];
    if (!Original) continue;
    window[name] = class extends Original {
      constructor(url, ...args) {
        if (isController(String(url))) throw deny();
        super(url, ...args);
      }
    };
  }
  document.addEventListener("DOMContentLoaded", () => {
    const badge = document.createElement("output");
    badge.id = "mock-network-audit";
    badge.setAttribute("aria-label", "Hosted mock network audit");
    badge.style.cssText = "position:fixed;bottom:0;right:0;z-index:9999;background:#17191b;color:#ffbf57;padding:3px 7px;font:11px monospace";
    document.body.append(badge); report();
  });
})();

const install = document.getElementById("install")!;

if (import.meta.env.PROD) {
  window.addEventListener("beforeinstallprompt", (event) => {
    if (!("prompt" in event) || typeof event.prompt !== "function") return;
    event.preventDefault();
    const prompt = event.prompt.bind(event);
    install.hidden = false;
    install.onclick = async () => {
      install.hidden = true;
      install.onclick = null;
      await prompt();
    };
  });
  window.addEventListener("appinstalled", () => {
    install.hidden = true;
    install.onclick = null;
  });
}

// Let the first scene finish loading before fetching the other presets.
export async function prepareOffline() {
  if (!("serviceWorker" in navigator)) return;
  const status = document.getElementById("offline")!;
  const refresh = document.querySelector<HTMLButtonElement>("#update")!;
  try {
    const registration = await navigator.serviceWorker.register("/sw.js", {
      type: "module",
      updateViaCache: "none",
    });
    let original = navigator.serviceWorker.controller;
    let refreshing = false;
    function update() {
      if (refreshing) return;
      const alreadyUpdated =
        original && original !== navigator.serviceWorker.controller;
      refresh.hidden =
        !alreadyUpdated && !(registration.waiting && registration.active);
      if (!refresh.hidden) status.textContent = "";
      else if (registration.active) status.textContent = "Ready offline";
      else if (registration.installing || registration.waiting)
        status.textContent = "Preparing offline play…";
      else status.textContent = "Offline play unavailable";
    }
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      // Only reload the tab that requested the update. A first install
      // also takes control, but doesn't change the running game.
      if (refreshing) return location.reload();
      original ??= navigator.serviceWorker.controller;
      update();
    });
    refresh.onclick = () => {
      const waiting = registration.waiting;
      if (!waiting) return location.reload();
      refreshing = true;
      refresh.hidden = true;
      status.textContent = "Updating…";
      waiting.postMessage("SKIP_WAITING");
    };
    function watch() {
      registration.installing?.addEventListener("statechange", update);
      update();
    }
    registration.addEventListener("updatefound", watch);
    watch();
  } catch {
    status.textContent = "Offline play unavailable";
  }
}

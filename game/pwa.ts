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
  try {
    const registration = await navigator.serviceWorker.register("/sw.js", {
      type: "module",
      updateViaCache: "none",
    });
    function update() {
      if (registration.waiting && registration.active)
        status.textContent = "Update ready · Reopen Wildlands";
      else if (registration.active) status.textContent = "Ready offline";
      else if (registration.installing || registration.waiting)
        status.textContent = "Preparing offline play…";
      else status.textContent = "Offline play unavailable";
    }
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

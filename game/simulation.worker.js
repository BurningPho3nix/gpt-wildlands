import { simulation } from "./simulation.js";

let tick;
self.onmessage = async ({ data }) => {
  try {
    if (!tick) {
      tick = await simulation(data);
      self.postMessage(null);
    } else self.postMessage(tick(data));
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};

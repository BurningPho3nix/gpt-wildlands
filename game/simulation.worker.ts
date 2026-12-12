import {
  simulation,
  type Tick,
  type SimulationRequest,
  type SimulationReply,
} from "./simulation.ts";

const reply = (data: SimulationReply) => self.postMessage(data);

let tick: Tick | undefined;
self.onmessage = async ({ data }: MessageEvent<SimulationRequest>) => {
  try {
    if ("shapes" in data) {
      tick = await simulation(data);
      reply(null);
    } else if (tick) reply(tick(data));
    else throw Error("Simulation not initialized");
  } catch (error) {
    reply({ error: error instanceof Error ? error.message : String(error) });
  }
};

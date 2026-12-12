// Inject only for a profiling run. Wrapping draw calls and querying timers
// can change the throughput measured by the ordinary fence benchmark.
export function instrumentGpu() {
  const proto = WebGL2RenderingContext.prototype;
  let sample, timer, query;
  const pending = [];
  for (const name of [
    "drawElements",
    "drawArrays",
    "drawElementsInstanced",
    "drawArraysInstanced",
  ]) {
    const draw = proto[name];
    const countOffset = name.includes("Elements") ? 1 : 2;
    const instanced = name.endsWith("Instanced");
    proto[name] = function (...args) {
      if (sample) {
        sample.calls++;
        if (args[0] === this.TRIANGLES)
          sample.triangles +=
            (args[countOffset] / 3) * (instanced ? args.at(-1) : 1);
      }
      return draw.apply(this, args);
    };
  }
  window.gpuStats = {
    start() {
      sample = { calls: 0, triangles: 0, frames: 0, ms: 0, timed: 0 };
    },
    begin(gl) {
      if (!sample || !gl) return;
      sample.frames++;
      if (timer === undefined)
        timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
      if (!timer) return;
      if (gl.getParameter(timer.GPU_DISJOINT_EXT)) {
        for (const q of pending) gl.deleteQuery(q);
        pending.length = 0;
      }
      while (
        pending.length &&
        gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)
      ) {
        const q = pending.shift();
        sample.ms += gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
        sample.timed++;
        gl.deleteQuery(q);
      }
      if (pending.length >= 12) return;
      query = gl.createQuery();
      gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
    },
    end(gl) {
      if (!query) return;
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      pending.push(query);
      query = null;
    },
    stop() {
      const gl = document.querySelector("#view").getContext("webgl2");
      for (const q of pending) gl.deleteQuery(q);
      pending.length = 0;
      const { frames, calls, triangles, ms, timed } = sample;
      sample = null;
      return {
        frames,
        drawCalls: +(calls / frames).toFixed(1),
        triangles: Math.round(triangles / frames),
        gpuMs: timed ? +(ms / timed).toFixed(2) : null,
        timed,
      };
    },
  };
}

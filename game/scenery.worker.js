import { generate } from "./jobs.js";

function buffers(data, out) {
  if (ArrayBuffer.isView(data)) out.add(data.buffer);
  else if (data && typeof data === "object")
    for (const value of Object.values(data)) buffers(value, out);
}
self.onmessage = ({ data }) => {
  const result = generate(data);
  const transfer = new Set();
  buffers(result, transfer);
  self.postMessage(result, [...transfer]);
};

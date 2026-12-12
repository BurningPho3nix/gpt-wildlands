import { generate, type Task } from "./jobs.ts";

function buffers(data: unknown, out: Set<ArrayBuffer>) {
  if (ArrayBuffer.isView(data) && data.buffer instanceof ArrayBuffer)
    out.add(data.buffer);
  else if (data && typeof data === "object")
    for (const value of Object.values(data)) buffers(value, out);
}
self.onmessage = ({ data }: MessageEvent<Task>) => {
  const result = generate(data);
  const transfer = new Set<ArrayBuffer>();
  buffers(result, transfer);
  self.postMessage(result, { transfer: [...transfer] });
};

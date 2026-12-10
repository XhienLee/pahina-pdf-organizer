// Background worker: runs a job from tasks.js and sends back the result.
import * as tasks from "./tasks.js";

self.onmessage = async (e) => {
  const { id, name, arg } = e.data;
  try {
    const result = await tasks[name](arg);
    const transfer = [];
    if (result && result.bytes && result.bytes.buffer)
      transfer.push(result.bytes.buffer);
    if (result && result.buffer instanceof ArrayBuffer)
      transfer.push(result.buffer);
    self.postMessage({ id, result }, transfer);
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};

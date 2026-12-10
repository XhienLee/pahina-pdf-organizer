// Sends heavy jobs to the background worker. If the browser can't run it,
// the same job runs on the page instead, so results are always the same.
import * as tasks from "../workers/tasks.js";

let worker = null,
  seq = 0;
const waiting = new Map();

try {
  worker = new Worker(new URL("../workers/heavy-worker.js", import.meta.url), {
    type: "module",
  });
  worker.onmessage = (e) => {
    const job = waiting.get(e.data.id);
    if (!job) return;
    waiting.delete(e.data.id);
    if (e.data.error) job.fail(e.data);
    else job.resolve(e.data.result);
  };
  worker.onerror = () => {
    // The worker couldn't start (for example, an old browser).
    worker = null;
    for (const job of waiting.values()) job.fail({});
    waiting.clear();
  };
} catch (_) {
  worker = null;
}

// run("skewAngle", { data, w, h }) -> Promise of the result.
// transfer: buffers to hand over instead of copying (faster). Don't use
// them afterwards.
export function run(name, arg, transfer = []) {
  if (!worker) return Promise.resolve().then(() => tasks[name](arg));
  const copy = transfer.length ? null : arg;
  return new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, {
      resolve,
      // If the worker fails, try once more on the page (when the input
      // wasn't handed over to the worker).
      fail: (msg) =>
        copy
          ? Promise.resolve()
              .then(() => tasks[name](copy))
              .then(resolve, reject)
          : reject(new Error(msg.error || "worker failed")),
    });
    worker.postMessage({ id, name, arg }, transfer);
  });
}

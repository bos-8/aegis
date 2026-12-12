/** Serialize development reloads; active work drains before the replacement starts. */
export function createWorkerReloader({start, stop, onError, onReload = () => {}, delayMs = 500}) {
  let child = start();
  let timer;
  let operation;
  let dirty = false;
  let closing = false;
  let closeTask;
  const changedFiles = new Set();
  async function reload() {
    if (closing || operation) return;
    operation = (async () => {
      while (dirty && !closing) {
        dirty = false;
        await stop(child);
        if (!closing) {
          dirty = false;
          const files = [...changedFiles].sort();
          changedFiles.clear();
          onReload(files);
          child = start();
        }
      }
    })();
    try { await operation; }
    catch (error) { onError(error); }
    finally { operation = undefined; }
  }
  return {
    requestReload(files = []) {
      if (closing) return;
      for (const file of files) changedFiles.add(file);
      dirty = true;
      clearTimeout(timer);
      timer = setTimeout(() => void reload(), delayMs);
    },
    close() {
      if (closeTask) return closeTask;
      closing = true;
      clearTimeout(timer);
      closeTask = (async () => { try { await operation; } finally { await stop(child); } })();
      return closeTask;
    },
  };
}

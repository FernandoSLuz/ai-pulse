// One IndexedDB record per resource. A failed refresh never erases a prior snapshot.
const storage = new Promise((resolve, reject) => {
  const opening = indexedDB.open("ai-pulse", 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore("snapshots");
  opening.onsuccess = () => resolve(opening.result);
  opening.onerror = () => reject(opening.error);
});

export async function readCache() {
  const db = await storage;
  return new Promise((resolve, reject) => {
    const tx = db.transaction("snapshots");
    const data = Object.create(null);
    const cursor = tx.objectStore("snapshots").openCursor();
    cursor.onsuccess = () => {
      const row = cursor.result;
      if (row) { data[row.key] = row.value; row.continue(); }
    };
    tx.oncomplete = () => resolve(data);
    tx.onabort = () => reject(tx.error);
  });
}

export async function saveCache(record) {
  const db = await storage;
  return new Promise((resolve, reject) => {
    const tx = db.transaction("snapshots", "readwrite");
    for (const [key,value] of Object.entries(record)) tx.objectStore("snapshots").put(value,key);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(new Error("Could not save on this device. Check free space."));
  });
}

export async function device(operation, input = "") {
  const result = await fetch("/device/" + operation, {
    cache:"no-store", credentials:"omit", redirect:"error",
    headers:{"X-Pulse":"v1", "X-Pulse-Input":encodeURIComponent(input)},
  });
  const text = await result.text();
  if (!result.ok) throw new Error(text.slice(0,160) || "Device offline");
  return operation === "read" ? text : JSON.parse(text);
}

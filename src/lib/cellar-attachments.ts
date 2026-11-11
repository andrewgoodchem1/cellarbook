const databaseName = "cellarbook-document-photos-v1";
const storeName = "photos";

function openPhotoDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open photo storage."));
    request.onblocked = () => reject(new Error("Photo storage is busy in another tab."));
  });
}

export async function storeDocumentPhoto(id: string, photo: Blob): Promise<void> {
  const database = await openPhotoDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(storeName, "readwrite");
      transaction.objectStore(storeName).put(photo, id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not save the document photo."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Could not save the document photo."));
    });
  } finally {
    database.close();
  }
}

export async function getDocumentPhoto(id: string): Promise<Blob | null> {
  if (/^https:\/\//i.test(id)) {
    try {
      const response = await fetch(id);
      return response.ok ? await response.blob() : null;
    } catch {
      return null;
    }
  }
  const database = await openPhotoDatabase();
  try {
    return await new Promise<Blob | null>((resolve, reject) => {
      const transaction = database.transaction(storeName, "readonly");
      const request = transaction.objectStore(storeName).get(id);
      request.onsuccess = () => resolve(request.result instanceof Blob ? request.result : null);
      request.onerror = () => reject(request.error ?? new Error("Could not read the document photo."));
    });
  } finally {
    database.close();
  }
}

export async function deleteDocumentPhoto(id: string): Promise<void> {
  const database = await openPhotoDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(storeName, "readwrite");
      transaction.objectStore(storeName).delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not delete the document photo."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Could not delete the document photo."));
    });
  } finally {
    database.close();
  }
}

export async function clearDocumentPhotos(): Promise<void> {
  const database = await openPhotoDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(storeName, "readwrite");
      transaction.objectStore(storeName).clear();
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not clear saved photos."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Could not clear saved photos."));
    });
  } finally {
    database.close();
  }
}

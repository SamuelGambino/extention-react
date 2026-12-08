type StorageChange = {
  oldValue?: unknown;
  newValue?: unknown;
};

type StorageListener = (changes: Record<string, StorageChange>, areaName: string) => void;
type MessageListener = (message: unknown, sender?: unknown, sendResponse?: (response?: unknown) => void) => unknown;

const STORAGE_PREFIX = "pp_ext_storage:";
const memoryFallback = new Map<string, string>();
const storageListeners = new Set<StorageListener>();
const messageListeners = new Set<MessageListener>();

const readRaw = (key: string): string | null => {
  try {
    return window.localStorage.getItem(STORAGE_PREFIX + key);
  } catch {
    return memoryFallback.get(key) ?? null;
  }
};

const writeRaw = (key: string, value: string): void => {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + key, value);
  } catch {
    memoryFallback.set(key, value);
  }
};

const removeRaw = (key: string): void => {
  try {
    window.localStorage.removeItem(STORAGE_PREFIX + key);
  } catch {
    memoryFallback.delete(key);
  }
};

const getAllKeys = (): string[] => {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) {
        keys.push(k.slice(STORAGE_PREFIX.length));
      }
    }
    return keys;
  } catch {
    return Array.from(memoryFallback.keys());
  }
};

const parseStored = (raw: string | null): unknown => {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
};

const g = globalThis as unknown as {
  chrome?: { runtime?: { id?: string } };
  browser?: Record<string, unknown>;
};

const hasExtensionRuntime =
  Boolean(g.chrome?.runtime?.id) || Boolean((g.browser as { runtime?: { id?: string } } | undefined)?.runtime?.id);

if (!hasExtensionRuntime) {
  const shimBrowser = {
    runtime: {
      id: "product-parser-web-preview",
      getManifest: () => ({
        manifest_version: 3,
        name: "Product Parser",
        version: "2.6.0",
      }),
      sendMessage: async (message: unknown) => {
        for (const listener of messageListeners) {
          const result = await listener(message);
          if (result !== undefined) return result;
        }
        return { ok: true };
      },
      onMessage: {
        addListener: (cb: MessageListener) => {
          messageListeners.add(cb);
        },
        removeListener: (cb: MessageListener) => {
          messageListeners.delete(cb);
        },
        hasListener: (cb: MessageListener) => messageListeners.has(cb),
      },
    },
    storage: {
      local: {
        get: async (keys?: string | string[] | Record<string, unknown> | null) => {
          const result: Record<string, unknown> = {};
          if (keys === undefined || keys === null) {
            for (const key of getAllKeys()) {
              const val = parseStored(readRaw(key));
              if (val !== undefined) result[key] = val;
            }
            return result;
          }
          if (typeof keys === "string") {
            const val = parseStored(readRaw(keys));
            if (val !== undefined) result[keys] = val;
            return result;
          }
          if (Array.isArray(keys)) {
            for (const key of keys) {
              const val = parseStored(readRaw(key));
              if (val !== undefined) result[key] = val;
            }
            return result;
          }
          for (const [key, fallback] of Object.entries(keys)) {
            const val = parseStored(readRaw(key));
            result[key] = val !== undefined ? val : fallback;
          }
          return result;
        },
        set: async (items: Record<string, unknown>) => {
          const changes: Record<string, StorageChange> = {};
          for (const [key, newValue] of Object.entries(items)) {
            const oldValue = parseStored(readRaw(key));
            writeRaw(key, JSON.stringify(newValue));
            changes[key] = { oldValue, newValue };
          }
          for (const listener of storageListeners) {
            listener(changes, "local");
          }
        },
        remove: async (keys: string | string[]) => {
          const list = Array.isArray(keys) ? keys : [keys];
          const changes: Record<string, StorageChange> = {};
          for (const key of list) {
            const oldValue = parseStored(readRaw(key));
            removeRaw(key);
            if (oldValue !== undefined) {
              changes[key] = { oldValue };
            }
          }
          if (Object.keys(changes).length > 0) {
            for (const listener of storageListeners) {
              listener(changes, "local");
            }
          }
        },
        clear: async () => {
          for (const key of getAllKeys()) {
            removeRaw(key);
          }
        },
      },
      onChanged: {
        addListener: (cb: StorageListener) => {
          storageListeners.add(cb);
        },
        removeListener: (cb: StorageListener) => {
          storageListeners.delete(cb);
        },
        hasListener: (cb: StorageListener) => storageListeners.has(cb),
      },
    },
    tabs: {
      query: async () => [
        {
          id: 1,
          url: window.location.href,
          title: document.title,
          active: true,
        },
      ],
      get: async () => ({ id: 1, status: "complete", url: window.location.href }),
      update: async (tabId: number, updateProperties: { url?: string }) => ({
        id: tabId,
        url: updateProperties?.url ?? window.location.href,
        status: "complete",
      }),
      create: async (opts: { url?: string }) => ({ id: 2, url: opts?.url ?? "" }),
      remove: async () => undefined,
      sendMessage: async () => ({ status: "success" }),
      onUpdated: {
        addListener: () => undefined,
        removeListener: () => undefined,
      },
    },
    downloads: {
      download: async () => 1,
    },
    declarativeNetRequest: {
      updateDynamicRules: async () => undefined,
    },
  };

  g.chrome = { runtime: { id: "product-parser-web-preview" } };
  g.browser = shimBrowser;
}

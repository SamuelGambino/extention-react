import type { BackgroundToContentPayload, ContentResponse, ElementContext } from '../../globalTypes/messages';
import browser from "webextension-polyfill";

export class StepExecutor {
  static async execute<T = unknown>(tabId: number, payload: BackgroundToContentPayload): Promise<T> {
    await this.waitUntilContentReady(tabId);

    const response = await browser.tabs.sendMessage(tabId, payload) as ContentResponse<T>;
    if (response?.status === "error") throw new Error(response.message);

    return response?.data as T;
  }

  static async releaseContext(tabId: number, context: ElementContext): Promise<void> {
    try {
      await browser.tabs.sendMessage(tabId, { type: "release-context", context });
    } catch {
      // Контекст уже не нужен, поэтому ошибка очистки не должна прерывать парсинг.
    }
  }

  static async waitForTabComplete(tabId: number, timeoutMs: number = 10000): Promise<void> {
    return new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        cleanup();
        reject(new Error(`[Timeout] Вкладка ${tabId} не загрузилась за ${timeoutMs}мс`));
      }, timeoutMs);

      const cleanup = () => {
        clearTimeout(timeoutId);
        browser.tabs.onUpdated.removeListener(listener);
      };

      const listener = (updatedTabId: number, changeInfo: browser.Tabs.OnUpdatedChangeInfoType) => {
        if (updatedTabId !== tabId) return;
        if (changeInfo.status === 'complete') {
          cleanup();
          resolve();
        }
      };

      browser.tabs.onUpdated.addListener(listener);
      browser.tabs.get(tabId)
        .then((tab) => {
          if (tab.status === 'complete') {
            cleanup();
            resolve();
          }
        })
        .catch((error) => {
          cleanup();
          reject(error);
        });
    });
  }

  static async navigateTab(tabId: number, rawUrl: string, timeoutMs: number = 10000): Promise<void> {
    const trimmedUrl = rawUrl?.trim();
    if (!trimmedUrl) {
      throw new Error("Не указан URL для перехода.");
    }

    const currentTab = await browser.tabs.get(tabId);
    let parsedUrl: URL;
    try {
      parsedUrl = currentTab.url ? new URL(trimmedUrl, currentTab.url) : new URL(trimmedUrl);
    } catch {
      throw new Error(`Некорректный URL для перехода: ${trimmedUrl}`);
    }

    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      throw new Error(`Неподдерживаемый протокол URL для перехода: ${parsedUrl.protocol}`);
    }

    const targetUrl = parsedUrl.toString();

    if (currentTab.url) {
      try {
        const currentParsed = new URL(currentTab.url);
        const sameDocumentHashOnly =
          currentParsed.origin === parsedUrl.origin
          && currentParsed.pathname === parsedUrl.pathname
          && currentParsed.search === parsedUrl.search
          && currentParsed.hash !== parsedUrl.hash;

        if (sameDocumentHashOnly) {
          await browser.tabs.update(tabId, { url: targetUrl });
          return;
        }
      } catch {
        // Ignore invalid current tab URL.
      }
    }

    return new Promise((resolve, reject) => {
      let settled = false;

      const cleanup = () => {
        clearTimeout(timeoutId);
        browser.tabs.onUpdated.removeListener(listener);
      };

      const finish = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };

      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error instanceof Error ? error : new Error(String(error)));
      };

      const timeoutId = setTimeout(() => {
        fail(new Error(`[Timeout] Вкладка ${tabId} не загрузилась за ${timeoutMs}мс`));
      }, timeoutMs);

      const listener = (updatedTabId: number, changeInfo: browser.Tabs.OnUpdatedChangeInfoType) => {
        if (updatedTabId !== tabId) return;
        if (changeInfo.status === "complete") {
          finish();
        }
      };

      browser.tabs.onUpdated.addListener(listener);

      browser.tabs.update(tabId, { url: targetUrl })
        .then((updatedTab) => {
          const pendingUrl = (updatedTab as { pendingUrl?: string } | undefined)?.pendingUrl;
          if (updatedTab?.status === "complete" && updatedTab.url === targetUrl && !pendingUrl) {
            finish();
          }
        })
        .catch(fail);
    });
  }

  static waitUntilContentReady = async (tabId: number) => {
    const sleep = async (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

    for (let i = 0; i < 10; i++) {
      try {
        const result = await browser.tabs.sendMessage(tabId, { action: "PING" }) as { status: "READY" };
        if (result.status === "READY") return;
      } catch {
        // Content script may not be injected yet.
      }

      await sleep(50);
    }

    throw new Error("Контент-скрипт не ответил вовремя");
  }
}
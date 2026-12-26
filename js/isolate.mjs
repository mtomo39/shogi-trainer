// エンジンに必要な設定（crossOriginIsolated）が付くまで待つ。
// coi-serviceworker.js は初回に読み直すが、Service Worker の準備より早いと設定が付かずに止まる。
// 準備ができたのに付いていなければ、自分で読み直す（続けて3回まで）。
const COUNT = "coi-retry";
const RETRY_MAX = 3;

export function ensureIsolated(onGiveUp) {
  if (crossOriginIsolated) {
    sessionStorage.removeItem(COUNT);
    return true;
  }
  const retry = () => {
    const n = Number(sessionStorage.getItem(COUNT) ?? 0);
    if (n >= RETRY_MAX) return;
    sessionStorage.setItem(COUNT, n + 1);
    location.reload();
  };
  const sw = navigator.serviceWorker;
  if (sw?.controller) retry();
  else sw?.addEventListener("controllerchange", retry, { once: true });
  // 更新すると、設定の付いていないこのページをブラウザが控えから復元することがある
  addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    sessionStorage.removeItem(COUNT);
    setTimeout(retry, 300); // 復元の直後に読み直しても無視される
  });
  setTimeout(onGiveUp, 5000);
  return false;
}

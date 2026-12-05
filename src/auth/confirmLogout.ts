export function confirmLogoutClearStorage(): boolean {
  return window.confirm(
    '登出將會清空瀏覽器儲存區（例如待結清單等暫存資料），確定要登出嗎？'
  );
}

export function clearBrowserStorage(): void {
  try {
    window.localStorage.clear();
    window.sessionStorage.clear();
  } catch {
    // 忽略受限環境下的 storage 存取錯誤
  }
}

// A guest has no account. Their display name lives only in this browser.
const storageKey = 'zapshare.guest-name';

// Browsers do not reveal a device's real name, so describe the system and browser.
function describeBrowser() {
  const agent = navigator.userAgent;
  const system = /android/i.test(agent) ? 'Android'
    : /iphone|ipad/i.test(agent) ? 'iOS'
      : /windows/i.test(agent) ? 'Windows'
        : /mac os/i.test(agent) ? 'Mac'
          : /linux/i.test(agent) ? 'Linux' : 'Device';
  const browser = /edg/i.test(agent) ? 'Edge'
    : /firefox|fxios/i.test(agent) ? 'Firefox'
      : /chrome|crios/i.test(agent) ? 'Chrome'
        : /safari/i.test(agent) ? 'Safari' : 'Browser';
  return `${system} · ${browser}`;
}

export function loadGuestName() {
  try {
    return window.localStorage.getItem(storageKey)?.trim().slice(0, 80) || describeBrowser();
  } catch {
    return describeBrowser();
  }
}

export function saveGuestName(name: string) {
  try {
    window.localStorage.setItem(storageKey, name);
  } catch {
    // The name still applies until the page is closed.
  }
}

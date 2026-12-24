// The chosen camera view. Session 2.4 moves this into the save of the game.

const KEY = 'undertow.view';

/** Name of the view chosen last time. Null when there is none, or when the browser keeps nothing. */
export function loadView(): string | null {
  try {
    // Only asking for `localStorage` already throws where a browser blocks it.
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function saveView(name: string): void {
  try {
    window.localStorage.setItem(KEY, name);
  } catch {
    // Blocked or full. The view still changes, it is only not remembered.
  }
}

import { checkSave, readMark, readOldGame, readSave, type Read, type Save, type SaveContext } from './format';
import { loadView } from './view';

export const KEY = 'undertow.save';
export const BACKUP = 'undertow.save.backup';
/** A save that could not be read, when the backup could not either. Kept in case it can be mended. */
export const DAMAGED = 'undertow.save.damaged';

export type Slots = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The browser's storage, or null where it has none or blocks it. */
export function browserStorage(): Slots | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export interface Loaded {
  /** Null for a new game. */
  readonly save: Save | null;
  /** `old` is the game from before there were saves. */
  readonly from: 'save' | 'backup' | 'old' | 'new';
}

/** A save and the backup of the one before it. Nothing here ever throws. */
export class SaveStore {
  /**
   * A newer game has saved here, or what is here could not be looked at. Nothing is written then, or
   * it could be lost.
   */
  locked: 'newer' | 'unread' | null = null;
  private readonly storage: Slots | null;
  private readonly context: SaveContext;
  /**
   * What this visit last saved or loaded from the main slot, so that it need not be checked again.
   * There is nothing new in saving it once more.
   */
  private last: string | null = null;
  /** Whether `last` has a coast that can be read. */
  private lastWhole = false;

  constructor(storage: Slots | null, context: SaveContext) {
    this.storage = storage;
    this.context = context;
  }

  load(): Loaded {
    const main = this.get(KEY);
    const backup = this.get(BACKUP);
    const first = main === null ? null : readSave(main, this.context);
    const second = backup === null ? null : readSave(backup, this.context);
    if (first?.kind === 'newer' || second?.kind === 'newer') this.locked = 'newer';
    if (first?.kind === 'ok') {
      this.last = main;
      this.lastWhole = first.save.coast !== null;
      return { save: first.save, from: 'save' };
    }
    if (second?.kind === 'ok') return { save: second.save, from: 'backup' };
    this.keepDamaged(main ?? backup, first ?? second);
    const view = loadView();
    const old = view === null ? null : readOldGame(view, this.context);
    return old?.kind === 'ok' ? { save: old.save, from: 'old' } : { save: null, from: 'new' };
  }

  /**
   * Makes `text` the save, and the save before it the backup. A save whose progress could not be read
   * again is not written at all. A save that is not whole never becomes the backup. Each slot is
   * written at once or not at all, so a stop halfway leaves one of them good. Returns whether `text`
   * is now saved.
   */
  write(text: string): boolean {
    if (!this.storage || this.locked) return false;
    const made = checkSave(text, this.context);
    if (made === null) return false;
    const current = this.get(KEY);
    if (this.locked) return false;
    // Nothing has happened since. Another tab may have played on, and must not be overwritten.
    if (current === text || (current !== null && text === this.last)) return true;
    let keep = current !== null && current === this.last && this.lastWhole;
    if (current !== null && current !== this.last) {
      const read = readSave(current, this.context);
      // Another tab may run a newer game.
      if (read.kind === 'newer') {
        this.locked = 'newer';
        return false;
      }
      keep = read.kind === 'ok' && read.save.coast !== null;
    }
    // Without room for both, the old backup stays and the new save is still tried.
    if (keep) this.set(BACKUP, current!);
    let saved = this.set(KEY, text);
    if (!saved) {
      this.remove(DAMAGED);
      saved = this.set(KEY, text);
    }
    if (saved) {
      this.last = text;
      this.lastWhole = made === 'whole';
    }
    return saved;
  }

  /** When the game in the main slot was last running, which another tab may have written. */
  mark(): number | null {
    const text = this.get(KEY);
    return text === null ? null : readMark(text);
  }

  private keepDamaged(text: string | null, read: Read | null): void {
    if (text !== null && read?.kind === 'damaged') this.set(DAMAGED, text);
  }

  private get(key: string): string | null {
    try {
      return this.storage?.getItem(key) ?? null;
    } catch {
      this.locked = 'unread';
      return null;
    }
  }

  private set(key: string, text: string): boolean {
    try {
      this.storage?.setItem(key, text);
      return this.storage !== null;
    } catch {
      return false;
    }
  }

  private remove(key: string): void {
    try {
      this.storage?.removeItem(key);
    } catch {
      // Blocked. There is nothing to do.
    }
  }
}

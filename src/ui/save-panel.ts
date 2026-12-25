import type { CodeRead } from '../save/code';
import type { Progress } from '../save/progress';
import type { ScreenContent } from './content';

export interface SaveActions {
  /** Saves now, and says how that went. */
  status(): string;
  /** The game as a code to copy, or null when no code would work. */
  code(): string | null;
  /** Reads and checks a pasted code. It changes nothing. */
  read(text: string): CodeRead;
  /** Plays on from what was read. */
  use(progress: Progress): void;
  /** The panel is about to open. */
  opening(): void;
}

const element = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  id: string,
  text = '',
): HTMLElementTagNameMap[K] => {
  const made = document.createElement(tag);
  made.id = id;
  made.textContent = text;
  return made;
};

const button = (id: string, text: string): HTMLButtonElement => {
  const made = element('button', id, text);
  made.type = 'button';
  return made;
};

/** A button at the bottom, and a small panel to copy a save code and paste one. The sea goes on. */
export class SavePanel {
  private readonly text: ScreenContent['text']['save'];
  private readonly actions: SaveActions;
  private readonly open: HTMLButtonElement;
  private readonly panel = element('section', 'save-panel');
  private readonly status = element('p', 'save-status');
  private readonly code = element('textarea', 'save-code');
  private readonly paste = element('textarea', 'save-paste');
  private readonly message = element('output', 'save-message');
  /** The code that was pasted and pressed once. A second press uses it. */
  private asked: string | null = null;

  constructor(parent: HTMLElement, text: ScreenContent['text']['save'], actions: SaveActions) {
    this.text = text;
    this.actions = actions;
    this.open = button('save', text.button);
    this.open.setAttribute('aria-expanded', 'false');
    this.open.setAttribute('aria-controls', 'save-panel');
    this.open.addEventListener('click', () => this.show(Boolean(this.panel.hidden)));

    const { panel, code, paste, message } = this;
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', text.button);
    code.readOnly = true;
    code.hidden = true;
    code.rows = 2;
    code.setAttribute('aria-label', text.code);
    paste.rows = 2;
    paste.placeholder = text.paste;
    paste.setAttribute('aria-label', text.paste);
    for (const box of [code, paste]) {
      box.spellcheck = false;
      box.autocomplete = 'off';
      box.setAttribute('autocapitalize', 'off');
      box.setAttribute('autocorrect', 'off');
    }
    paste.addEventListener('input', () => {
      this.asked = null;
      message.textContent = '';
    });

    const copy = button('save-copy', text.copy);
    copy.addEventListener('click', () => this.copy());
    const use = button('save-use', text.use);
    use.addEventListener('click', () => this.use());
    const close = button('save-close', text.close);
    close.addEventListener('click', () => this.show(false));
    const row = document.createElement('div');
    row.append(use, close);
    panel.append(this.status, copy, code, paste, row, message);
    // Keys typed here are not for the game, such as Q and E.
    panel.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') this.show(false);
    });
    parent.append(this.open, panel);
  }

  /** Puts the panel away for something else, which takes the keyboard. */
  hide(): void {
    if (!this.panel.hidden) this.show(false, false);
  }

  private show(shown: boolean, focus = true): void {
    if (shown) this.actions.opening();
    this.panel.hidden = !shown;
    this.open.setAttribute('aria-expanded', String(shown));
    this.asked = null;
    this.code.hidden = true;
    this.code.value = '';
    this.paste.value = '';
    this.message.textContent = '';
    if (shown) {
      this.status.textContent = this.actions.status();
      this.panel.querySelector('button')!.focus();
    } else if (focus) {
      this.open.focus();
    }
  }

  /** Shows the code, and copies it where the browser lets it. */
  private copy(): void {
    const { code, message, text } = this;
    const made = this.actions.code();
    code.hidden = made === null;
    code.value = made ?? '';
    if (made === null) {
      message.textContent = text.noCode;
      return;
    }
    code.select();
    const byHand = (): void => {
      message.textContent = text.copyByHand;
    };
    if (!navigator.clipboard) return byHand();
    navigator.clipboard.writeText(code.value).then(() => {
      message.textContent = text.copied;
    }, byHand);
  }

  private use(): void {
    const { paste, message, text } = this;
    const pasted = paste.value.trim();
    if (pasted === '') return;
    const read = this.actions.read(pasted);
    if (read.kind !== 'ok') {
      message.textContent = read.kind === 'newer' ? text.wrongNewer : text.wrong;
    } else if (this.asked !== pasted) {
      this.asked = pasted;
      message.textContent = text.again;
    } else {
      this.asked = null;
      paste.value = '';
      this.actions.use(read.progress);
      this.status.textContent = this.actions.status();
      message.textContent = text.used;
    }
  }
}

import type { Rate } from '../sim/idle';
import type { ScreenContent } from './content';

/** What the sea brought in while the player was away, with one button. The sea goes on behind it. */
export class AwayScreen {
  private readonly text: ScreenContent['text']['away'];
  private readonly panel = document.createElement('section');
  private readonly gains = document.createElement('p');
  private readonly button = document.createElement('button');
  private readonly closed: () => void;
  private sand = 0;
  private gold = 0;

  /** `closed` is called when the player has put it away, to give the keyboard back to the bay. */
  constructor(parent: HTMLElement, text: ScreenContent['text']['away'], closed: () => void) {
    this.text = text;
    this.closed = closed;
    const { panel, gains, button } = this;
    const title = document.createElement('p');
    title.id = 'away-title';
    title.textContent = text.title;
    gains.id = 'away-gains';
    button.type = 'button';
    button.textContent = text.button;
    button.addEventListener('click', () => this.close());
    panel.id = 'away';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-labelledby', title.id);
    panel.setAttribute('aria-describedby', gains.id);
    panel.append(title, gains, button);
    panel.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.close();
    });
    parent.append(panel);
  }

  get isOpen(): boolean {
    return !this.panel.hidden;
  }

  /**
   * Shows what came in, on top of what is still showing. Less than a whole grain is not shown.
   * `focus` asks for the keyboard.
   */
  show({ sand, gold }: Rate, focus: boolean): void {
    this.sand += sand;
    this.gold += gold;
    const lines = [
      [this.sand, this.text.sand] as const,
      [this.gold, this.text.gold] as const,
    ].flatMap(([amount, name]) => {
      const whole = Math.floor(amount);
      return whole > 0 ? [`${whole.toLocaleString()} ${name}`] : [];
    });
    if (lines.length === 0) return;
    this.gains.replaceChildren(
      ...lines.map((line) => {
        const row = document.createElement('b');
        row.textContent = line;
        return row;
      }),
    );
    this.panel.hidden = false;
    if (focus) this.button.focus();
  }

  /** Puts it away without a word, as for another game in the same page. */
  clear(): void {
    this.sand = 0;
    this.gold = 0;
    this.panel.hidden = true;
  }

  private close(): void {
    this.clear();
    this.closed();
  }
}

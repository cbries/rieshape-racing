import { byId, element } from './hud.ts';

const key = 'apex-server-addresses';
function address(value: string) {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  return url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : undefined;
}

export class ServerAddresses {
  private readonly favorites = new Set<string>();
  private readonly recent = new Set<string>();
  private readonly notify: (message: string) => void;

  constructor(notify: (message: string) => void) {
    this.notify = notify;
    try {
      for (const [label, target] of [['favorites', this.favorites], ['recent', this.recent]] as const) {
        for (const entry of (localStorage.getItem(`${key}-${label}`)?.split('\n') ?? []).slice(0, 8)) {
          const url = address(entry);
          if (url) target.add(url.origin);
        }
      }
    } catch (error) { console.warn('Serveradressen konnten nicht geladen werden:', error); }
    const field = element('serverUrl', HTMLInputElement), form = element('directServer', HTMLFormElement);
    const target = () => {
      const url = address(field.value.trim() || location.origin);
      if (!url) notify('Nur HTTP(S)-Serveradressen ohne Zugangsdaten sind zulässig.');
      return url;
    };
    form.onsubmit = event => {
      event.preventDefault();
      const url = target();
      if (!url) return;
      this.visit(url.origin);
      location.assign(url.href);
    };
    byId('saveServer').onclick = () => {
      const url = target();
      if (!url) return;
      if (this.favorites.has(url.origin)) { this.notify('Dieser Server ist schon in den Favoriten.'); return; }
      if (this.favorites.size >= 8) { this.notify('Entferne zuerst einen Server aus den Favoriten.'); return; }
      this.favorites.add(url.origin); this.save(); this.render();
    };
    this.render();
  }

  visit(origin: string) {
    if (this.recent.has(origin)) this.recent.delete(origin);
    this.recent.add(origin);
    if (this.recent.size > 8) {
      const oldest = this.recent.values().next().value;
      if (oldest) this.recent.delete(oldest);
    }
    this.save(); this.render();
  }

  private save() {
    try {
      localStorage.setItem(`${key}-favorites`, [...this.favorites].join('\n'));
      localStorage.setItem(`${key}-recent`, [...this.recent].join('\n'));
    } catch (error) {
      console.warn('Serveradress-Speicher:', error);
      this.notify('Serveradressen konnten nicht dauerhaft gespeichert werden.');
    }
  }

  private render() {
    const recent = [...this.recent].reverse(), origins = new Set([...this.favorites, ...recent]);
    byId('savedServers').replaceChildren(...Array.from(origins, origin => {
      const item = document.createElement('li'), link = document.createElement('a');
      link.href = origin; link.textContent = origin;
      link.onclick = () => this.visit(origin);
      item.append(link);
      if (this.favorites.has(origin)) {
        const remove = document.createElement('button');
        remove.className = 'quiet'; remove.type = 'button'; remove.textContent = 'FAVORIT ENTFERNEN';
        remove.onclick = () => { this.favorites.delete(origin); this.save(); this.render(); };
        item.append(remove);
      } else item.append('Zuletzt geöffnet');
      return item;
    }));
  }
}

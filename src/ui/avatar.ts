import { validAvatar } from '../game/identity.ts';

export function updateAvatar(icon: HTMLElement, name: string, url?: string, setError?: (failed: boolean) => void) {
  const initials = Array.from(name).slice(0, 2).join('').toLocaleUpperCase();
  const source = url && validAvatar(url) ? url : '';
  if (icon.dataset.source === source && icon.dataset.initials === initials) return;
  icon.classList.add('driver-avatar');
  icon.setAttribute('aria-hidden', 'true');
  icon.dataset.source = source; icon.dataset.initials = initials;
  icon.textContent = initials;
  setError?.(false);
  if (!source) return;
  const image = document.createElement('img');
  image.alt = '';
  image.referrerPolicy = 'no-referrer';
  image.addEventListener('error', () => {
    if (!icon.contains(image)) return;
    image.remove();
    setError?.(true);
  }, { once: true });
  image.addEventListener('load', () => { if (icon.contains(image)) image.hidden = false; }, { once: true });
  image.hidden = true;
  image.src = source;
  icon.append(image);
}

import type { Track } from '../track/track.ts';

export function route(track: Track, width: number, height: number, margin: number) {
  const xs = track.nodes.map(p => p.x), zs = track.nodes.map(p => p.z);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const scale = Math.min((width - 2 * margin) / (maxX - minX), (height - 2 * margin) / (maxZ - minZ));
  const x = (east: number) => width / 2 + (east - (maxX + minX) / 2) * scale;
  const y = (south: number) => height / 2 + (south - (maxZ + minZ) / 2) * scale;
  const outline = new Path2D();
  for (const p of track.nodes) outline.lineTo(x(p.x), y(p.z));
  outline.closePath();
  return { outline, x, y };
}

function context(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D für die Streckenvorschau nicht verfügbar.');
  return ctx;
}

export function previewMap(track: Track, canvas: HTMLCanvasElement) {
  const ctx = context(canvas), { width, height } = canvas;
  const { x, y, outline } = route(track, width, height, 29);
  const sky = ctx.createLinearGradient(0, 0, width, height);
  sky.addColorStop(0, '#143e3e'); sky.addColorStop(1, '#101c27');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, width, height);
  ctx.lineWidth = 1.5; ctx.strokeStyle = '#8cdfcd25';
  for (let row = -5; row < 32; row++) {
    ctx.beginPath();
    for (let i = 0; i <= width; i += 4) {
      ctx.lineTo(i, 14 * row + 26 * Math.sin(i / 78 + row / 10) + 15 * Math.cos(i / 39 + row / 6));
    }
    ctx.stroke();
  }
  ctx.fillStyle = '#112931b0'; ctx.fill(outline);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#07181a'; ctx.lineWidth = 12; ctx.stroke(outline);
  ctx.strokeStyle = '#d1fe75'; ctx.lineWidth = 5; ctx.stroke(outline);
  ctx.font = 'bold 20px system-ui'; ctx.fillStyle = '#c5dcdd';
  ctx.fillText('↑ N', 22, 36);
  if (track.id === 'nordschleife') {
    for (const s of [2970, 9660, 15320, 18550]) {
      const p = track.at(s);
      ctx.save(); ctx.translate(x(p.x), y(p.z)); ctx.rotate(Math.PI / 2 - p.h);
      ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-7, 8); ctx.lineTo(-7, -8); ctx.closePath();
      ctx.lineWidth = 3; ctx.strokeStyle = '#07181a'; ctx.stroke();
      ctx.fillStyle = '#ff9465'; ctx.fill(); ctx.restore();
    }
    for (const [name, dx, dy] of [['T13', 12, 22], ['Bergwerk', 15, 3], ['Karussell', -94, 32],
      ['Fuchsröhre', -143, -12], ['Pflanzgarten', 16, 15], ['Döttinger Höhe', 18, 23]] as const) {
      const section = track.sections.find(s => s.name.endsWith(name));
      if (!section) continue;
      const p = track.at(section.s);
      ctx.fillStyle = name === 'T13' ? '#ff825e' : '#e3fbf4';
      ctx.beginPath(); ctx.arc(x(p.x), y(p.z), name === 'T13' ? 8 : 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillText(name, x(p.x) + dx, y(p.z) + dy);
    }
  } else if (track.id === 'monaco') {
    const featureNames = new Set(['Sainte-Dévote', 'Casino Square', 'Fairmont Hairpin', 'Tunnel', 'Piscine', 'La Rascasse']);
    for (const section of track.sections) {
      if (!featureNames.has(section.name)) continue;
      const p = track.at(section.s);
      ctx.fillStyle = section.name === 'Fairmont Hairpin' ? '#ff825e' : '#e3fbf4';
      ctx.beginPath(); ctx.arc(x(p.x), y(p.z), section.name === 'Fairmont Hairpin' ? 7 : 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillText(section.name, x(p.x) + 7, y(p.z) - 7);
    }
  }
}

export function profile(track: Track, canvas: HTMLCanvasElement, station?: number) {
  const ctx = context(canvas), { width, height } = canvas;
  let min = Infinity, max = -Infinity;
  for (const p of track.nodes) { min = Math.min(min, p.y); max = Math.max(max, p.y); }
  const x = (s: number) => 82 + s / track.length * (width - 96);
  const y = (h: number) => height - 13 - (h - min) / (max - min) * (height - 26);
  ctx.clearRect(0, 0, width, height);
  ctx.font = 'bold 18px system-ui'; ctx.fillStyle = '#c2dddd';
  ctx.fillText(`${Math.round(max)} m`, 10, 24);
  ctx.fillText(`${Math.round(min)} m`, 10, height - 11);
  ctx.beginPath();
  for (let i = 0; i <= width; i++) {
    const s = i * track.length / width;
    ctx.lineTo(x(s), y(track.at(s).y));
  }
  ctx.lineWidth = 3; ctx.strokeStyle = '#a9ede1'; ctx.stroke();
  ctx.lineTo(x(track.length), height); ctx.lineTo(x(0), height);
  ctx.fillStyle = '#72ceaa48'; ctx.fill();
  if (station !== undefined) {
    ctx.fillStyle = '#ff8156'; ctx.fillRect(x(station) - 2, 0, 4, height);
  }
}

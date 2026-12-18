import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { roomCode } from '../src/net/protocol.ts';
import type { Ban } from './results.ts';

type Room = { id: string; title: string; members: { key: string; name: string; connected: boolean }[]; phase: string };
type Status = { rooms: Room[]; metrics: Record<string, number | boolean>; maintenance: boolean; bans: Ban[] };
type Action = { type: 'maintenance'; value: boolean } | { type: 'close'; room: string } |
  { type: 'kick' | 'ban'; room: string; member: string } | { type: 'unban'; member: string } |
  { type: 'notice'; text: string } | { type: 'clearChat' };
const escape = (text: string) => text.replace(/[<>&"']/g, char =>
  ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
const digest = (text: string) => createHash('sha256').update(text).digest();

export async function makeAdmin(host: string, origin: string | undefined, status: () => Status,
  apply: (action: Action) => boolean | 'unavailable' | Promise<boolean | 'unavailable'>) {
  const file = process.env.ADMIN_SECRET_FILE;
  const password = file ? (await readFile(file, 'utf8')).trim() : undefined;
  if (file && (!password || !/^[A-Za-z0-9_-]{32,128}$/.test(password)))
    throw new Error('Das Admin-Passwort muss aus 32–128 Zeichen (A–Z, a–z, 0–9, _, -) bestehen.');
  if (password && !origin?.startsWith('https://') && host !== '127.0.0.1')
    throw new Error('Administration auf einer externen Adresse benötigt eine öffentliche HTTPS-Origin.');
  const expected = password ? digest(`race-admin:${password}`) : undefined;
  const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escape(value)}">`;
  const button = (label: string, fields: string) =>
    `<form method="post" action="/admin">${fields}<button>${label}</button></form>`;
  return async function admin(req: IncomingMessage, res: ServerResponse) {
    if (!expected) { res.writeHead(404).end(); return; }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    const auth = req.headers.authorization;
    if (!auth?.startsWith('Basic ') || !timingSafeEqual(expected, digest(Buffer.from(auth.slice(6), 'base64').toString('utf8')))) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Rieshape Racing", charset="UTF-8"' }).end('Anmeldung erforderlich.');
      return;
    }
    if (req.method === 'POST') {
      if (req.headers.origin !== (origin ?? `http://${req.headers.host}`)) { res.writeHead(403).end(); return; }
      const size = Number(req.headers['content-length']);
      if (!Number.isInteger(size) || size < 1 || size > 2048 ||
          req.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded') {
        res.writeHead(400).end(); return;
      }
      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of req) {
        if (!Buffer.isBuffer(chunk) || (total += chunk.length) > 2048) { res.writeHead(413).end(); return; }
        chunks.push(chunk);
      }
      const body = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
      const type = body.get('action'), room = body.get('room') ?? '', member = body.get('member') ?? '';
      const notice = body.get('text')?.trim() ?? '';
      let action: Action;
      if (type === 'maintenance' && (body.get('value') === '0' || body.get('value') === '1'))
        action = { type, value: body.get('value') === '1' };
      else if (type === 'close' && roomCode.test(room)) action = { type, room };
      else if ((type === 'kick' || type === 'ban') && roomCode.test(room) && /^[a-f0-9]{64}$/.test(member)) action = { type, room, member };
      else if (type === 'unban' && /^[a-f0-9]{64}$/.test(member)) action = { type, member };
      else if (type === 'notice' && notice.length && notice.length <= 160 && !/[\u0000-\u001f\u007f]/u.test(notice))
        action = { type, text: notice };
      else if (type === 'clearChat') action = { type };
      else { res.writeHead(400).end(); return; }
      const applied = await apply(action);
      if (applied === 'unavailable') { res.writeHead(503).end('Aktion derzeit nicht verfügbar.'); return; }
      if (!applied) { res.writeHead(404).end('Raum oder Fahrer nicht gefunden.'); return; }
      console.info(`[admin] ${new Date().toISOString()} ${action.type}${'room' in action ? ` room=${action.room}` : ''}`);
      res.writeHead(303, { Location: '/admin' }).end();
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD, POST' }).end(); return; }
    const { metrics, rooms, maintenance, bans } = status();
    const roomRows = rooms.map(room => {
      const target = hidden('room', room.id);
      return `<li><h3>${escape(room.title)} — ${escape(room.phase)}</h3>
        ${button('Raum schließen', hidden('action', 'close') + target)}
        <ul>${room.members.map(member => `<li>${escape(member.name)}${member.connected ? '' : ' (getrennt)'}
          ${button('Entfernen', hidden('action', 'kick') + target + hidden('member', member.key))}
          ${button('Gast sperren', hidden('action', 'ban') + target + hidden('member', member.key))}</li>`).join('')}</ul></li>`;
    }).join('');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(req.method === 'HEAD' ? undefined : `<!doctype html>
      <html lang="de"><meta charset="utf-8"><title>Rieshape Racing · Administration</title><h1>Rieshape Racing · Administration</h1>
      <p>Wartung ${maintenance ? 'aktiv — keine neuen Rennen oder Räume' : 'inaktiv'}.</p>
      ${button(maintenance ? 'Wartung beenden' : 'Wartung beginnen', hidden('action', 'maintenance') + hidden('value', maintenance ? '0' : '1'))}
      <form method="post" action="/admin">${hidden('action', 'notice')}
        <label>Servernachricht <input name="text" required maxlength="160"></label><button>Senden</button></form>
      ${button('Alle Chatverläufe leeren', hidden('action', 'clearChat'))}
      <dl>${Object.entries(metrics).map(([key, value]) => `<dt>${escape(key)}</dt><dd>${value}</dd>`).join('')}</dl>
      <h2>Räume und Fahrer</h2><ul>${roomRows}</ul>
      <h2>Gesperrte Gäste</h2><ul>${bans.map(ban => `<li>${escape(ban.name)}
        ${button('Sperre aufheben', hidden('action', 'unban') + hidden('member', ban.player))}</li>`).join('')}</ul></html>`);
  };
}

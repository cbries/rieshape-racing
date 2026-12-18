import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { controls } from '../src/vehicles/car.ts';
import { server, TestPeer } from './server-harness.ts';
import { protocolVersion, simulationVersion } from '../src/net/protocol.ts';

const parent = process.env.APEX_PARENT_NET;
if (!parent || await readlink('/proc/self/ns/net') === parent)
  throw new Error('Netem muss im isolierten Netzwerk-Namespace laufen.');
execFileSync('ip', ['link', 'set', 'lo', 'up']);
const data = await mkdtemp(join(tmpdir(), 'apex-netem-'));
const running = await server(data);
const clients: TestPeer[] = [];
try {
  const host = new TestPeer(running.base);
  clients.push(host);
  const identity = await host.hello();
  host.send({ type: 'create', laps: 1, name: 'Netem', title: 'Netem', bots: 1, private: true, difficulty: 'Rookie', ranked: false });
  await host.wait('room', msg => !!msg.room);
  host.send({ type: 'ready', value: true });
  host.send({ type: 'start' });
  const grid = await host.wait('grid');
  await host.wait('state', msg => msg.clock > 0);
  let seq = 0;
  for (const [rtt, jitter, loss] of [[10, 0, 0], [30, 2, 0], [60, 4, 1], [100, 8, 1], [200, 15, 3], [400, 30, 5]]) {
    execFileSync('tc', ['qdisc', 'replace', 'dev', 'lo', 'root', 'netem',
      'delay', `${rtt / 2}ms`, `${jitter}ms`, 'loss', `${loss}%`, 'seed', '79']);
    const latencies: number[] = [];
    for (let i = 0; i < 5; i++) {
      const time = performance.now();
      host.send({ type: 'ping', time });
      host.send({ type: 'input', id: grid.id, seq: ++seq, controls: { ...controls(), throttle: 0.6 } });
      await host.wait('pong', msg => msg.time === time, 7000);
      latencies.push(performance.now() - time);
      await host.wait('state', msg => msg.ack === seq, 7000);
    }
    latencies.sort((a, b) => a - b);
    console.log(JSON.stringify({ rtt, jitterPerDirection: jitter, loss, medianMs: +latencies[2].toFixed(1), maxMs: +latencies[4].toFixed(1) }));
  }
  execFileSync('tc', ['qdisc', 'replace', 'dev', 'lo', 'root', 'netem', 'loss', '100%']);
  await sleep(1400);
  execFileSync('tc', ['qdisc', 'del', 'dev', 'lo', 'root']);
  host.close();
  let resumed: TestPeer | undefined;
  for (let attempt = 0; attempt < 8; attempt++) {
    const client = new TestPeer(running.base);
    clients.push(client);
    await once(client.ws, 'open', { signal: AbortSignal.timeout(7000) });
    client.send({ type: 'hello', protocol: protocolVersion, simulation: simulationVersion, token: identity.token });
    const reply = await Promise.race([client.wait('welcome'), client.wait('error')]);
    if (reply.type === 'welcome') { assert.equal(reply.token, identity.token); resumed = client; break; }
    assert.match(reply.message, /Sitzung noch verbunden/);
    client.close();
    await sleep(500 * (attempt + 1));
  }
  assert.ok(resumed, 'Keine erfolgreiche Wiederverbindung nach Leitungsunterbrechung.');
  const resume = resumed;
  assert.deepEqual(await resume.wait('grid'), grid);
  assert.ok((await resume.wait('state')).clock > 1);
  console.log('Nach vollständiger Datenunterbrechung und Neuverbindung: derselbe Rennplatz.');

  resume.send({ type: 'leave' });
  await resume.wait('room', msg => msg.room === null);
  resume.send({ type: 'create', laps: 1, name: 'Netem', title: 'Bandbreitentest', bots: 15,
    private: true, difficulty: 'Professional', ranked: false });
  await resume.wait('room', msg => !!msg.room && msg.room.bots === 15);
  execFileSync('tc', ['qdisc', 'replace', 'dev', 'lo', 'root', 'netem', 'delay', '30ms', 'rate', '1mbit']);
  resume.send({ type: 'ready', value: true });
  resume.send({ type: 'start' });
  const field = await resume.wait('grid', msg => msg.id !== grid.id);
  assert.equal(field.count, 16);
  await resume.wait('state', msg => msg.id === field.id && msg.clock > 0.5);
  const started = performance.now(), bytes = resume.bytes;
  for (let i = 0; i < 12; i++) {
    resume.send({ type: 'input', id: field.id, seq: ++seq, controls: { ...controls(), throttle: 1 } });
    await resume.wait('state', msg => msg.id === field.id && msg.ack === seq && msg.cars[15].speed > 0, 2500);
    await sleep(350);
  }
  const kib = (resume.bytes - bytes) / 1024 / ((performance.now() - started) / 1000);
  assert.ok(kib > 20 && kib < 115, `Unerwarteter Netto-Durchsatz: ${kib.toFixed(1)} KiB/s`);
  console.log(`16 Fahrzeuge bei 1 Mbit/s und 60 ms Soll-RTT: 12/12 Input-Acks, ${kib.toFixed(1)} KiB/s Netto-Downstream.`);
} finally {
  for (const client of clients) client.close();
  await running.stop();
  await rm(data, { force: true, recursive: true });
}

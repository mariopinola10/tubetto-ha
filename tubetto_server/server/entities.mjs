/**
 * Entità di Home Assistant (via MQTT discovery), sotto un unico dispositivo "Tubetto":
 * Stanza, Riprendi o pausa, Successivo, Ferma, Preferiti, Il mio mix, In riproduzione.
 * Stessi nomi dell'app; un tocco = un'azione.
 */
import { Mqtt } from './mqtt.mjs';

const BASE = 'tubetto';
const AVAIL = BASE + '/stato';
const BUTTONS = [
  ['riprendi', 'Riprendi o pausa', 'mdi:play-pause'],
  ['successivo', 'Successivo', 'mdi:skip-next'],
  ['ferma', 'Ferma', 'mdi:stop'],
  ['preferiti', 'Preferiti', 'mdi:heart'],
  ['mix', 'Il mio mix', 'mdi:playlist-music'],
];

const shuffled = (l) => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const songsOf = (l) => (l || []).filter((v) => v && /^[A-Za-z0-9_-]{11}$/.test(v.id) && (!v.kind || v.kind === 'VIDEO'));
const slim = (v) => ({ id: v.id, title: v.title || '', author: v.author || '', duration: v.duration || '' });

/**
 * o: mqtt {host, port, username, password, ssl}, version, log,
 *    players() → [{id, name, video}], state(id) → {state, title, artist}, play(player, items), command(id, cmd),
 *    library() → {favorites, history}, similar(ids) → brani simili, dedupe(list), store {get(), set(oggetto)}
 */
export function startEntities(o) {
  let rooms = [], optionsKey = '', lastShown = '', busy = false;
  const room = () => rooms.find((r) => r.id === o.store.get().room) || rooms[0] || null;

  const device = { identifiers: ['tubetto'], name: 'Tubetto', manufacturer: 'Tubetto', sw_version: o.version };
  const base = (id, name, icon, type) => ({ name, icon, unique_id: 'tubetto_' + id, default_entity_id: `${type}.tubetto_${id}`, availability_topic: AVAIL, device });

  const client = new Mqtt({
    ...o.mqtt, clientId: 'tubetto-' + Math.random().toString(16).slice(2, 10), will: { topic: AVAIL, payload: 'offline' },
    onConnect() {
      o.log('[entità] collegato a MQTT: in Home Assistant trovi il dispositivo "Tubetto"');
      client.subscribe(BASE + '/+/set', 'homeassistant/status');
      announce();
    },
    onClose: (why) => o.log('[entità] MQTT non collegato:', why),
    onMessage(topic, text, retained) {
      if (topic === 'homeassistant/status') { if (text === 'online') setTimeout(announce, 2000); return; }
      // un comando rimasto memorizzato nel broker non deve far partire la musica al riavvio
      if (!retained) run(topic.split('/')[1], text).catch((e) => { o.log('[entità]', topic, e.message); show('Errore: ' + e.message, {}); });
    },
  });

  function announce() {
    for (const [id, name, icon] of BUTTONS) client.publish(`homeassistant/button/tubetto/${id}/config`, { ...base(id, name, icon, 'button'), command_topic: `${BASE}/${id}/set` }, true);
    client.publish('homeassistant/sensor/tubetto/in_riproduzione/config', { ...base('in_riproduzione', 'In riproduzione', 'mdi:music', 'sensor'), state_topic: BASE + '/ora', json_attributes_topic: BASE + '/ora/dettagli' }, true);
    client.publish(AVAIL, 'online', true);
    optionsKey = ''; lastShown = '';
    refreshRooms().then(refreshState).catch((e) => o.log('[entità]', e.message));
  }

  /** L'elenco delle stanze si ripubblica solo se cambia. Due stanze con lo stesso nome: si distinguono col numero. */
  async function refreshRooms() {
    const seen = new Map();
    rooms = (await o.players()).map((p) => {
      const n = (seen.get(p.name) || 0) + 1;
      seen.set(p.name, n);
      return { id: p.id, name: n > 1 ? `${p.name} ${n}` : p.name, video: p.video };
    });
    const names = rooms.map((r) => r.name);
    const key = JSON.stringify(names);
    if (names.length && key !== optionsKey) {
      optionsKey = key;
      client.publish('homeassistant/select/tubetto/stanza/config', { ...base('stanza', 'Stanza', 'mdi:sofa', 'select'), command_topic: BASE + '/stanza/set', state_topic: BASE + '/stanza', options: names }, true);
    }
    if (room()) client.publish(BASE + '/stanza', room().name, true);
  }

  function show(text, details) {
    const key = text + JSON.stringify(details);
    if (key === lastShown) return;
    lastShown = key;
    client.publish(BASE + '/ora', text.slice(0, 250), true);
    client.publish(BASE + '/ora/dettagli', details, true);
  }

  async function refreshState() {
    const r = room();
    if (!r || !client.up) return;
    const s = await o.state(r.id).catch(() => null);
    const on = s && (s.state === 'playing' || s.state === 'paused' || s.state === 'buffering');
    const what = on ? [s.title, s.artist].filter(Boolean).join(' • ') || 'In riproduzione' : 'Niente';
    show(on && s.state === 'paused' ? 'In pausa: ' + what : what, { stanza: r.name, stato: s ? s.state : 'non raggiungibile', titolo: on ? s.title || '' : '', artista: on ? s.artist || '' : '' });
  }

  async function start(items, label) {
    const r = room();
    if (!r) throw new Error('nessuna stanza trovata');
    const list = songsOf(items).slice(0, 60).map(slim);
    if (!list.length) throw new Error(label + ': nessun brano (controlla il token GitHub nella configurazione)');
    show('Avvio ' + label + '…', { stanza: r.name });
    await o.play(r, list);
  }

  async function mix() {
    const lib = await o.library();
    const fav = shuffled(songsOf(lib.favorites)).slice(0, 30);
    const top = songsOf((lib.history || []).filter((h) => h.music).sort((a, b) => (b.count || 0) - (a.count || 0))).slice(0, 20);
    const seeds = [...new Set([...fav.slice(0, 3), ...top.slice(0, 2)].map((v) => v.id))];
    const sim = seeds.length ? await o.similar(seeds).catch(() => []) : [];
    const out = [];
    for (let i = 0; i < 30; i++) for (const l of [fav, sim, top]) if (l[i]) out.push(l[i]);
    return o.dedupe(out);
  }

  async function run(id, text) {
    if (id === 'stanza') {
      const r = rooms.find((x) => x.name === text);
      if (r) { o.store.set({ room: r.id }); client.publish(BASE + '/stanza', r.name, true); await refreshState(); }
      return;
    }
    if (busy) return; // doppio tocco
    busy = true;
    try {
      const r = room();
      if (id === 'preferiti') await start(shuffled(songsOf((await o.library()).favorites)), 'Preferiti');
      else if (id === 'mix') await start(await mix(), 'Il mio mix');
      else if (r && id === 'successivo') await o.command(r.id, 'next');
      else if (r && id === 'ferma') await o.command(r.id, 'stop');
      else if (r && id === 'riprendi') {
        const s = await o.state(r.id).catch(() => null);
        if (s && s.state === 'playing') await o.command(r.id, 'pause');
        else if (s && s.state === 'paused') await o.command(r.id, 'play');
        else {
          const last = o.store.get().last || [];
          await start(last.length ? last : shuffled(songsOf((await o.library()).favorites)), last.length ? "l'ultima coda" : 'Preferiti');
        }
      }
    } finally { busy = false; }
    setTimeout(() => refreshState().catch(() => null), 1500);
  }

  const timers = [
    setInterval(() => refreshState().catch(() => null), 10000),
    setInterval(() => client.up && refreshRooms().catch(() => null), 5 * 60000),
  ];
  return {
    stop() { timers.forEach(clearInterval); client.publish(AVAIL, 'offline', true); client.close(); },
  };
}

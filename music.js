// The player's own songs: picked or dropped as files, kept in this browser only, played while driving.
const $ = id => document.getElementById(id), audio = new Audio(), songs = [];
let now = null, url = '', wanted = false, failed = 0, db = null, note = '';
audio.volume = .7; try { const v = parseFloat(localStorage.getItem('tidewater-volume')); if (v >= 0 && v <= 1) audio.volume = v; } catch {}
$('vol').value = audio.volume;

const open = new Promise(done => { try { const r = indexedDB.open('tidewater-music', 1); r.onupgradeneeded = () => r.result.createObjectStore('songs', {keyPath: 'id', autoIncrement: true}); r.onsuccess = () => done(r.result); r.onerror = r.onblocked = () => done(null); } catch { done(null); } });
const ask = (mode, run) => new Promise((ok, no) => { const t = db.transaction('songs', mode), r = run(t.objectStore('songs')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); });
export const ready = open.then(async d => { db = d; if (db) try { songs.push(...await ask('readonly', s => s.getAll())); } catch {} show(); });

export const playing = () => wanted && !audio.paused;
function show() {
  $('music').textContent = now && wanted ? now.name : 'Sound'; $('song').textContent = now ? now.name : songs.length ? 'Ready to play' : 'No songs yet';
  $('play').textContent = wanted ? 'Pause' : 'Play'; $('play').disabled = $('skip').disabled = !songs.length;
  $('mnote').textContent = note || (songs.length ? 'Kept only in this browser.' : 'Choose song files from your device. They stay on it.');
  $('songs').replaceChildren(...songs.map(s => { const li = document.createElement('li'), a = document.createElement('button'), x = document.createElement('button');
    a.textContent = s.name; a.setAttribute('aria-pressed', s === now); a.onclick = () => { failed = 0; play(s); }; x.textContent = '×'; x.ariaLabel = `Remove ${s.name}`; x.onclick = () => remove(s); li.append(a, x); return li; }));
}
function load(s) { now = s; if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(s.blob); audio.src = url; }
export function play(s) {
  s ||= now || songs[0]; if (!s) return; if (s !== now) load(s); wanted = true; note = '';
  audio.play().catch(e => { if (e.name === 'NotAllowedError') { wanted = false; show(); } }); show(); // a file that cannot be decoded is handled by onerror
}
export function pauseMusic() { wanted = false; audio.pause(); show(); }
export function next() { if (songs.length) play(songs[(songs.indexOf(now) + 1) % songs.length]); if (songs.length === 1) audio.currentTime = 0; }
audio.onended = () => { failed = 0; next(); };
audio.onplaying = () => { failed = 0; };
audio.onerror = () => { if (!now) return; const bad = now.name; if (++failed < songs.length) next(); else { wanted = false; } note = `This browser cannot play ${bad}. Try an MP3.`; show(); };
async function remove(s) {
  const i = songs.indexOf(s), was = wanted; if (i < 0) return; songs.splice(i, 1);
  if (s === now) { audio.pause(); audio.removeAttribute('src'); now = null; wanted = false; if (was && songs.length) play(songs[i % songs.length]); }
  if (db && s.id) try { await ask('readwrite', o => o.delete(s.id)); } catch {} show();
}
export async function add(files) {
  await ready; const list = [...files].filter(f => f.type.startsWith('audio/') || /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|webm)$/i.test(f.name)); let first = null, lost = false; note = '';
  if (files.length && !list.length) note = 'Those are not song files. Try MP3s.';
  for (const f of list) { if (songs.some(s => s.blob.size === f.size && s.file === f.name)) continue;
    const s = {name: f.name.replace(/\.[^.]+$/, '').replace(/_/g, ' '), file: f.name, blob: f}; songs.push(s); first ||= s;
    if (db) try { s.id = await ask('readwrite', o => o.add({name: s.name, file: s.file, blob: f})); } catch { lost = true; } else lost = true; }
  if (first && !wanted) play(first); if (lost) note = 'No room to remember every song, so some will be gone when you close this page.'; show();
}
$('pick').onclick = () => $('files').click();
$('files').onchange = e => { add(e.target.files).then(() => { e.target.value = ''; }); };
$('play').onclick = () => { failed = 0; wanted ? pauseMusic() : play(); }; $('skip').onclick = () => { failed = 0; next(); };
$('vol').oninput = e => { audio.volume = +e.target.value; try { localStorage.setItem('tidewater-volume', e.target.value); } catch {} };
addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
addEventListener('drop', e => { if (e.dataTransfer.files.length) { e.preventDefault(); add(e.dataTransfer.files); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) audio.pause(); else if (wanted) audio.play().catch(() => {}); });
show();

// Everything that talks to Firebase: Google sign-in, the shared list, photos and people.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import { getAuth, connectAuthEmulator, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import { initializeFirestore, connectFirestoreEmulator, persistentLocalCache, persistentMultipleTabManager, collection, doc, getDoc, getDocFromCache, onSnapshot, setDoc, updateDoc, deleteDoc, writeBatch, waitForPendingWrites, terminate, clearIndexedDbPersistence, Bytes } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

const testing = location.hostname === 'localhost' && new URLSearchParams(location.search).has('emulator');
export const configured = testing || !!(firebaseConfig.apiKey && firebaseConfig.projectId);
let auth, db;
if (configured) {
  const app = initializeApp(testing ? { apiKey: 'demo', projectId: 'demo-home', authDomain: 'localhost' } : firebaseConfig);
  auth = getAuth(app);
  // the list is kept on the phone too, so it opens fast and entries made without signal are sent later
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  if (testing) { connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); connectFirestoreEmulator(db, '127.0.0.1', 8080); }
}

const WAIT = 7000, wait = ms => new Promise(r => setTimeout(r, ms));
let onLate = () => {};
// Firestore only confirms a write once the server has it. Without signal the write is
// safely queued on the phone, so stop waiting and report 'queued'.
async function send(write) {
  let settled = false, late = false;
  const p = write.then(() => { settled = true; return 'saved'; }, e => { settled = true; if (late) { onLate(e); return 'failed'; } throw e; });
  const r = await Promise.race([p, wait(navigator.onLine ? WAIT : 300).then(() => 'queued')]);
  if (!settled) late = true;
  return r;
}

const me = () => auth.currentUser.email.toLowerCase();
const rows = s => s.docs.map(d => ({ ...d.data(), id: d.id }));
const photoUrls = new Map();

export const cloud = {
  onLateError(f) { onLate = f; },
  watchUser(f) { onAuthStateChanged(auth, f); },
  signIn() { const g = new GoogleAuthProvider(); g.setCustomParameters({ prompt: 'select_account' }); return signInWithPopup(auth, g); },
  async signOut() {
    if (await Promise.race([waitForPendingWrites(db).then(() => true), wait(4000).then(() => false)]) === false) throw { say: 'Some entries have not been sent yet. Get a signal first, then sign out.' };
    await signOut(auth); await terminate(db); await clearIndexedDbPersistence(db).catch(() => {});
  },
  // null means this Google account has not been invited
  async role() { const s = await getDoc(doc(db, 'members', me())); return s.exists() ? s.data().role : null; },
  open(onIssues, onRooms, onError) {
    // metadata changes are needed to hear "the server agrees" when nothing changed, such as an empty list
    onSnapshot(collection(db, 'issues'), { includeMetadataChanges: true }, s => onIssues(rows(s), s.metadata.fromCache), onError);
    onSnapshot(collection(db, 'rooms'), s => onRooms(rows(s)), onError);
  },
  // the issue and its new photos are saved together or not at all
  async save(id, data, newPhotos) {
    const b = writeBatch(db);
    for (const p of newPhotos) b.set(doc(db, 'photos', p.id), { by: me(), data: Bytes.fromUint8Array(new Uint8Array(await p.blob.arrayBuffer())) });
    b.set(doc(db, 'issues', id), { by: me(), byName: auth.currentUser.displayName || me(), ...data });
    return send(b.commit());
  },
  patch(id, data) { return send(updateDoc(doc(db, 'issues', id), data)); },
  // issues and their photos go together; a batch holds at most 500 deletes
  async remove(list) {
    let how = 'saved';
    for (let k = 0; k < list.length; k += 150) {
      const b = writeBatch(db);
      for (const i of list.slice(k, k + 150)) { b.delete(doc(db, 'issues', i.id)); for (const p of i.photos || []) b.delete(doc(db, 'photos', p.id)); }
      if (await send(b.commit()) === 'queued') how = 'queued';
    }
    return how;
  },
  addRoom(id, name, out) { return send(setDoc(doc(db, 'rooms', id), { name, out })); },
  removeRoom(id) { return send(deleteDoc(doc(db, 'rooms', id))); },
  dropPhoto(id) { return send(deleteDoc(doc(db, 'photos', id))).catch(() => {}); },
  async photo(id) {
    const ref = doc(db, 'photos', id);
    let s = await getDocFromCache(ref).catch(() => null);
    if (!s?.exists()) s = await getDoc(ref);
    if (!s.exists()) throw new Error('photo missing');
    return new Blob([s.data().data.toUint8Array()], { type: 'image/jpeg' });
  },
  async photoUrl(id) {
    if (!photoUrls.has(id)) photoUrls.set(id, this.photo(id).then(b => URL.createObjectURL(b)).catch(e => { photoUrls.delete(id); throw e; }));
    return photoUrls.get(id);
  },
  watchPeople(f, onError) { return onSnapshot(collection(db, 'members'), s => f(rows(s)), onError); },
  invite(email) { return send(setDoc(doc(db, 'members', email.toLowerCase()), { role: 'member' })); },
  uninvite(email) { return send(deleteDoc(doc(db, 'members', email))); },
};

// Voice notes use Chrome's own speech recognition. Android ends a session at each pause, so keep restarting until stopped.
export function speech() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return null;
  let on = false, rec = null, fin = () => {}, part = () => {}, st = () => {}, done = null, bad = 0;
  const run = () => {
    rec = new SR(); rec.lang = navigator.language || 'en-US'; rec.interimResults = true; rec.continuous = false;
    let heard = '', failed = '';
    rec.onresult = e => { heard = [...e.results].map(r => r[0].transcript).join(''); part({ text: heard }); };
    rec.onerror = e => { failed = e.error; };
    rec.onend = () => {
      part({ text: '' }); if (heard.trim()) { fin({ text: heard.trim() }); bad = 0; } else bad++;
      const fatal = failed && !['no-speech', 'aborted'].includes(failed);
      if (on && !fatal && bad < 4) return setTimeout(() => { on ? run() : finish(); }, 150);
      on = false; finish(fatal ? failed : '');
    };
    rec.start();
  };
  const finish = error => { st({ state: 'idle', error }); done?.(); done = null; };
  return {
    onFinal(f) { fin = f; }, onPartial(f) { part = f; }, onState(f) { st = f; },
    async start() { if (on) return; on = true; bad = 0; try { run(); st({ state: 'listening' }); } catch (e) { on = false; st({ state: 'idle' }); throw e; } },
    stop() { if (!on) return Promise.resolve(); on = false; st({ state: 'finishing' }); return new Promise(r => { done = r; rec.stop(); setTimeout(() => { if (done) finish(); }, 2500); }); },
  };
}

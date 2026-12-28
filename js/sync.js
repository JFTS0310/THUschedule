// 和 NAS 同步。放在 GitHub Pages 這種沒有 PHP 的地方時，改讀公布的 schedule_data.json
import { EDIT_PASSWORD } from './constants.js';
import { store } from './store.js';

const POLL = 5000;
const SAVE_DELAY = 1000;

export const sync = {
    mode: 'offline', // nas、static、offline
    key: '',
    onStatus: () => {},
    /** 兩邊都改過時呼叫，要回傳 'remote' 或 'mine' */
    onConflict: async () => 'remote',
    onRemoteUpdate: () => {},
};

let saveTimer;
let pollTimer;
let asking = false;

async function request(path, options = {}) {
    const response = await fetch(path, { cache: 'no-store', ...options, signal: AbortSignal.timeout(6000) });
    const data = await response.json();
    return { status: response.status, data };
}

export async function connect() {
    clearInterval(pollTimer);
    sync.mode = 'offline';
    sync.onStatus('連線中');
    let remote = null;
    if (store.settings.enableNas !== false) {
        remote = await request('api.php').then(({ status, data }) => (status === 200 ? data : null)).catch(() => null);
        if (remote) sync.mode = 'nas';
    }
    if (!remote) {
        remote = await request('schedule_data.json').then(({ status, data }) => (status === 200 ? data : null)).catch(() => null);
        if (remote) sync.mode = 'static';
    }
    if (remote?.timestamp) await receive(remote);
    if (sync.mode === 'nas') pollTimer = setInterval(poll, POLL);
    report();
}

/** 收到雲端資料：本機沒改過就直接換，兩邊都改過才問 */
async function receive(remote) {
    const { base, dirty } = store.meta;
    if (remote.timestamp === base) return;
    const load = () => store.load(remote, { base: remote.timestamp });
    // 舊版沒有記錄有沒有改過，內容不同又是編輯者的裝置才問
    const changed = base ? dirty : store.hasData && localStorage.getItem('savedAppMode') === 'edit' && !store.sameAs(remote);
    if (!changed || store.sameAs(remote)) {
        load();
        return;
    }
    if (asking) return;
    asking = true;
    const choice = await sync.onConflict(remote);
    asking = false;
    if (choice === 'remote') {
        load();
    } else {
        store.meta = { base: remote.timestamp, dirty: true };
        store.persist();
        queueSave();
    }
}

async function poll() {
    if (document.hidden || asking) return;
    try {
        const { data } = await request('api.php?check=1');
        if (!data.timestamp || data.timestamp === store.meta.base) return;
        const { data: remote } = await request('api.php');
        if (!remote.timestamp || remote.timestamp === store.meta.base) return;
        const quiet = !store.meta.dirty;
        await receive(remote);
        if (quiet) sync.onRemoteUpdate();
        report();
    } catch {
        sync.onStatus('NAS 沒有回應', 'bad');
    }
}

export function report() {
    if (sync.mode === 'nas') sync.onStatus(store.meta.dirty ? '有修改還沒存到 NAS' : '已和 NAS 同步', store.meta.dirty ? 'warn' : '');
    else if (sync.mode === 'static') sync.onStatus(store.meta.dirty ? '這台有自己的修改' : '公布的課表', store.meta.dirty ? 'warn' : '');
    else sync.onStatus('只存在這台裝置', 'warn');
}

export function queueSave() {
    clearTimeout(saveTimer);
    if (sync.mode !== 'nas' || !sync.key || !store.meta.dirty) {
        report();
        return;
    }
    sync.onStatus('儲存中');
    saveTimer = setTimeout(save, SAVE_DELAY);
}

async function save() {
    const body = JSON.stringify(store.serialize());
    try {
        const { status, data } = await request('api.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Edit-Key': encodeURIComponent(sync.key), 'X-Base-Timestamp': String(store.meta.base) },
            body,
        });
        if (status === 409) {
            await receive(data);
            return;
        }
        if (data.status !== 'success') throw new Error(data.message || `HTTP ${status}`);
        const untouched = body === JSON.stringify(store.serialize());
        store.meta = { base: data.timestamp, dirty: !untouched };
        store.persist();
        if (untouched) report();
        else queueSave();
    } catch (error) {
        sync.onStatus(`存到 NAS 失敗：${error.message}`, 'bad');
        saveTimer = setTimeout(save, 10000);
    }
}

/** 有 NAS 時由 NAS 檢查密碼；沒有的話和網站裡的密碼比，反正只會改到自己的瀏覽器 */
export async function unlock(password) {
    if (sync.mode === 'nas') {
        const { status, data } = await request('api.php?login=1', { method: 'POST', headers: { 'X-Edit-Key': encodeURIComponent(password) } });
        if (status === 403) return false;
        if (data.login !== true) throw new Error(status === 500 ? data.message : 'NAS 上的 api.php 是舊版，請一起更新');
    } else if (password !== EDIT_PASSWORD) {
        return false;
    }
    sync.key = password;
    return true;
}

/** 放棄本機的修改，改回雲端或公布的版本 */
export async function discardLocal() {
    clearTimeout(saveTimer);
    const { data } = await request(sync.mode === 'nas' ? 'api.php' : 'schedule_data.json');
    if (!data.timestamp) throw new Error('那邊還沒有資料');
    store.load(data, { base: data.timestamp });
    report();
}

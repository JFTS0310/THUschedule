// 畫面小工具：建元素、提示、確認視窗

/** el('button.primary', { onclick }, '文字')；文字一律當純文字，不會被當成 HTML */
export function el(selector, props = {}, ...children) {
    const [tag, ...classes] = selector.split('.');
    const node = document.createElement(tag || 'div');
    if (classes.length) node.className = classes.join(' ');
    for (const [key, value] of Object.entries(props)) {
        if (value === undefined || value === null || value === false) continue;
        if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
        else if (key === 'style') Object.entries(value).forEach(([name, item]) => node.style.setProperty(name, item));
        else if (key in node && !['list', 'form'].includes(key)) node[key] = value;
        else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...visible(children));
    return node;
}

/** 換掉整個內容；null、false 會略過，方便寫「條件 && 元素」 */
export const fill = (node, ...children) => node.replaceChildren(...visible(children));

const visible = children => children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false && child !== '');

export const $ = (selector, root = document) => root.querySelector(selector);

const ICONS = {
    plus: 'M12 5v14M5 12h14',
    close: 'M6 6l12 12M18 6L6 18',
    check: 'M5 12.5l4.5 4.5L19 7.5',
    search: 'M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13zM15.5 15.5L20 20',
    download: 'M12 4v11M7 10.500l5 5 5-5M5 20h14',
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    undo: 'M9 7L4 12l5 5M4 12h10a5 5 0 0 1 0 10h-2',
    redo: 'M15 7l5 5-5 5M20 12H10a5 5 0 0 0 0 10h2',
};

export function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
}

let toastTimer;

export function toast(message, { action, onAction, error = false } = {}) {
    let box = $('#toast');
    if (!box) {
        box = el('div', { id: 'toast', role: 'status', popover: 'manual' });
        document.body.append(box);
    }
    clearTimeout(toastTimer);
    const hide = () => box.hidePopover();
    box.className = error ? 'is-error' : '';
    box.replaceChildren(el('span', {}, message));
    if (action) box.append(el('button', { type: 'button', onclick: () => { hide(); onAction(); } }, action));
    // 重新開一次才會疊在對話框上面
    if (box.matches(':popover-open')) hide();
    box.showPopover();
    toastTimer = setTimeout(hide, action ? 7000 : 3500);
}

/**
 * 開一個對話框，回傳按下的按鈕值；按 Esc 或點外面回傳 null。
 * 按鈕的 value 可以是函式，回傳 undefined 就留在對話框裡。sticky 是有填寫欄位的，點外面不會關。
 */
export function openDialog({ title, body, buttons = [], className = '', sticky = false }) {
    return new Promise(resolve => {
        let result = null;
        const dialog = el('dialog', { className });
        const finish = value => { result = value; dialog.close(); };
        dialog.append(
            el('header', {}, el('h2', {}, title),
                el('button.ghost.square', { type: 'button', 'aria-label': '關閉', onclick: () => finish(null) }, icon('close'))),
            el('div.dialog-body', {}, body),
        );
        if (buttons.length) {
            dialog.append(el('footer', {}, buttons.map(({ label, value, kind = '' }) => el('button', {
                type: 'button',
                className: kind,
                onclick: async () => {
                    const answer = typeof value === 'function' ? await value() : value;
                    if (answer !== undefined) finish(answer);
                },
            }, label))));
        }
        dialog.addEventListener('click', event => { if (event.target === dialog && !sticky) finish(null); });
        dialog.addEventListener('close', () => { dialog.remove(); resolve(result); });
        document.body.append(dialog);
        dialog.showModal();
    });
}

export const confirmDialog = (title, message, label, kind = 'primary') => openDialog({
    title,
    body: el('p', {}, message),
    className: 'small',
    buttons: [{ label: '取消', value: false }, { label, value: true, kind }],
});

export function saveFile(name, blob) {
    const url = URL.createObjectURL(blob);
    el('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}

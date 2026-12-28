// Excel 函式庫有 880 KB，用到才載入
const URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
const HASH = 'sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw';

let loading;

export function loadXlsx() {
    loading ||= new Promise((resolve, reject) => {
        const script = document.createElement('script');
        Object.assign(script, { src: URL, integrity: HASH, crossOrigin: 'anonymous' });
        script.onload = () => resolve(window.XLSX);
        script.onerror = () => {
            loading = null;
            reject(new Error('Excel 元件下載失敗，請檢查網路'));
        };
        document.head.append(script);
    });
    return loading;
}

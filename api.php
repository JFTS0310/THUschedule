<?php
/**
 * 排課資料的讀寫，給 NAS 用。
 *
 *   GET  api.php           讀整包資料（不用密碼）
 *   GET  api.php?check=1   只問版本
 *   POST api.php?login=1   檢查編輯密碼
 *   POST api.php           存檔，要帶 X-Edit-Key 和 X-Base-Timestamp
 *
 * 編輯密碼寫在 config.php（照 config.sample.php 複製一份），沒有設定就不能存檔。
 */

error_reporting(0);
ini_set('display_errors', '0');
date_default_timezone_set('Asia/Taipei');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, X-Edit-Key, X-Base-Timestamp');

const DATA_FILE = __DIR__ . '/schedule_data.json';
const BACKUP_DIR = __DIR__ . '/backup';
const BACKUP_KEEP = 60;

function reply($code, $body)
{
    http_response_code($code);
    echo is_string($body) ? $body : json_encode($body, JSON_UNESCAPED_UNICODE);
    exit;
}

function password_ok($key)
{
    $config = is_file(__DIR__ . '/config.php') ? include __DIR__ . '/config.php' : [];
    if (empty($config['password'])) {
        reply(500, ['status' => 'error', 'message' => 'NAS 上的 config.php 還沒設定密碼，不能存檔']);
    }
    return hash_equals((string) $config['password'], $key);
}

function require_password()
{
    if (!password_ok(rawurldecode($_SERVER['HTTP_X_EDIT_KEY'] ?? ''))) {
        sleep(1); // 拖慢猜密碼的速度
        reply(403, ['status' => 'error', 'message' => '編輯密碼不對']);
    }
}

function timestamp_of($content)
{
    $data = json_decode($content);
    return is_object($data) && isset($data->timestamp) ? (int) $data->timestamp : 0;
}

/** 每小時最多備份一次，只留最近幾份 */
function backup($content)
{
    if ($content === '' || (!is_dir(BACKUP_DIR) && !mkdir(BACKUP_DIR, 0775))) {
        return;
    }
    $file = BACKUP_DIR . '/schedule_' . date('Ymd_H') . '.json';
    if (!is_file($file)) {
        file_put_contents($file, $content);
    }
    $files = glob(BACKUP_DIR . '/schedule_*.json');
    sort($files);
    foreach (array_slice($files, 0, -BACKUP_KEEP) as $old) {
        unlink($old);
    }
}

$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'OPTIONS') {
    reply(204, '');
}

if ($method === 'GET') {
    $content = is_file(DATA_FILE) ? (string) file_get_contents(DATA_FILE) : '';
    $timestamp = timestamp_of($content);
    if (isset($_GET['check'])) {
        reply(200, ['timestamp' => $timestamp]);
    }
    if ($content !== '' && json_decode($content) === null) {
        reply(500, ['status' => 'error', 'message' => 'schedule_data.json 壞了，請從 backup 資料夾還原']);
    }
    reply(200, $content === '' ? ['status' => 'empty', 'message' => '尚無資料', 'timestamp' => 0] : $content);
}

if ($method !== 'POST') {
    reply(405, ['status' => 'error', 'message' => '不支援的操作']);
}

require_password();
if (isset($_GET['login'])) {
    reply(200, ['status' => 'success', 'login' => true]);
}

$data = json_decode((string) file_get_contents('php://input'));
if (!is_object($data) || !array_filter(array_keys(get_object_vars($data)), function ($key) { return strpos($key, 'courses_') === 0; })) {
    reply(400, ['status' => 'error', 'message' => '收到的不是排課資料']);
}

$file = fopen(DATA_FILE, 'c+');
if ($file === false || !flock($file, LOCK_EX)) {
    reply(500, ['status' => 'error', 'message' => '無法寫入，請檢查 NAS 資料夾的 http／www 群組寫入權限']);
}
$current = (string) stream_get_contents($file);
$timestamp = timestamp_of($current);

// 別人已經存了新的，把新的內容還給前端，由使用者決定要用哪一份
if ($timestamp !== 0 && $timestamp !== (int) ($_SERVER['HTTP_X_BASE_TIMESTAMP'] ?? 0)) {
    reply(409, $current);
}

backup($current);
$data->timestamp = max(time(), $timestamp + 1);
$data->last_updated_datetime = date('Y-m-d H:i:s');
$json = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);

rewind($file);
$written = fwrite($file, $json);
if ($written !== strlen($json)) {
    ftruncate($file, 0);
    rewind($file);
    fwrite($file, $current);
    reply(500, ['status' => 'error', 'message' => '寫入失敗，請檢查 NAS 磁碟空間']);
}
ftruncate($file, $written);
fflush($file);
flock($file, LOCK_UN);
fclose($file);

reply(200, ['status' => 'success', 'timestamp' => $data->timestamp, 'message' => '已儲存']);

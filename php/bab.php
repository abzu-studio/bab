<?php
// Bâb in production: the same rules as src/core/rules.ts, on MySQL. This file is never served
// (.htaccess blocks it); api.php, install.php and backup.php use it.
//
// Every write is a transaction that starts by locking the `rev` row of `meta`: writes go one at a
// time, like the local server's queue, and each one bumps `rev`, which the screens poll (every 3 s)
// to know whether something changed.

declare(strict_types=1);

const BAB_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I/L
// the backgrounds for everyone, then the exclusive ones (a client's own identity): those only reach a workspace that
// Abzu Studio gives them to, never through «all» (NULL)
/** Bâb's own page backgrounds besides the default «Tablero» (src/core/types.ts PAGE_BGS). */
const BAB_PAGE_BGS = ['papel', 'umbral'];
const BAB_BG_PUBLIC = ['agua', 'marquesina', 'lamina', 'ondas', 'boricua', 'guilloche', 'topo', 'estrellas', 'truchet', 'anillos'];
const BAB_ROLES = ['admin', 'editor', 'puerta'];
const BAB_MAX_FAILS = 5;
const BAB_LOCK_MIN = 15;
const BAB_MAX_ISSUE = 50;
const BAB_SESSION_DAYS = 30;
const BAB_PAIR_HOURS = 16; // «Preparar puerta»: the door's session lasts one night
const BAB_LOG_KEEP = 2000;
const BAB_SCHEMA = 6;
/** A client's own identities (src/core/identities.ts): identities.json, written by the build next to this file. */
function bab_identities(): array {
  static $list = null;
  if ($list === null) {
    $j = is_file(__DIR__ . '/identities.json') ? json_decode((string)file_get_contents(__DIR__ . '/identities.json'), true) : [];
    $list = array_values(array_filter(is_array($j) ? $j : [], fn($i) => is_array($i) && preg_match('/^[a-z][a-z0-9-]{1,23}$/', (string)($i['id'] ?? '')) && is_string($i['name'] ?? null)));
  }
  return $list;
}
/** Every background: Bâb's own, then the identities. */
function bab_bg_all(): array { return [...BAB_BG_PUBLIC, ...array_column(bab_identities(), 'id')]; }
/** The page background: Bâb's own besides the default «Tablero» (NULL), or a client's own identity; only Abzu Studio sets it. */
function bab_themes(): array { return [...BAB_PAGE_BGS, ...array_column(array_filter(bab_identities(), fn($i) => !empty($i['theme'])), 'id')]; }
const BAB_WS_MAIN = 'abzu'; // everything from before workspaces belongs to Abzu Studio
const BAB_TPL_KINDS = ['link', 'pin', 'share', 'pass'];

final class BabError extends Exception {
  /** $extra: more for the screen than the message says (for a wrong PIN, how many tries are left). */
  public function __construct(public int $status, public string $codeName, string $message, public array $extra = []) { parent::__construct($message); }
}

/** /home/<user>/bab-data: outside the web root. Holds mysql.php and, until it is used, setup.code. */
function bab_data_dir(): string {
  if ($d = getenv('BAB_DATA')) return $d;
  return preg_match('#^(/home/[^/]+)/#', __DIR__, $m) ? $m[1] . '/bab-data' : dirname(__DIR__) . '/bab-data';
}

function bab_pdo(?array $c = null): PDO {
  if ($c === null) {
    $f = bab_data_dir() . '/mysql.php';
    if (!is_file($f)) throw new BabError(503, 'server', 'Bâb aún no está instalado.');
    $c = require $f;
  }
  $pdo = new PDO($c['dsn'], $c['user'], $c['password'], [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES => false,
    PDO::ATTR_STRINGIFY_FETCHES => false,
  ]);
  $pdo->exec("SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci, time_zone = '+00:00'");
  return $pdo;
}

/** The schema. Idempotent: install.php runs it, and running it again changes nothing. */
function bab_schema(PDO $pdo): void {
  $t = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
  $pdo->exec("CREATE TABLE IF NOT EXISTS meta (k VARCHAR(16) PRIMARY KEY, v BIGINT NOT NULL) $t");
  $pdo->exec("INSERT IGNORE INTO meta (k, v) VALUES ('rev', 0)");
  $pdo->exec("CREATE TABLE IF NOT EXISTS events (
    id VARCHAR(16) PRIMARY KEY, name VARCHAR(120) NOT NULL, date CHAR(10) NOT NULL, time CHAR(5) NOT NULL,
    created_at DATETIME(3) NOT NULL, KEY by_when (date, time)) $t");
  $pdo->exec("CREATE TABLE IF NOT EXISTS people (
    id VARCHAR(16) PRIMARY KEY, name VARCHAR(80) NOT NULL, token VARCHAR(40) NOT NULL UNIQUE, pin_hash VARCHAR(255) NOT NULL,
    fails TINYINT UNSIGNED NOT NULL DEFAULT 0, locked_until DATETIME(3) NULL, created_at DATETIME(3) NOT NULL) $t");
  $pdo->exec("CREATE TABLE IF NOT EXISTS tickets (
    code CHAR(12) PRIMARY KEY, serial INT UNSIGNED NOT NULL UNIQUE, person_id VARCHAR(16) NOT NULL, event_id VARCHAR(16) NOT NULL,
    receipt VARCHAR(40) NOT NULL, bg VARCHAR(16) NOT NULL, issued_at DATETIME(3) NOT NULL,
    redeemed_at DATETIME(3) NULL, redeemed_by VARCHAR(80) NULL,
    KEY by_person (person_id), KEY by_event (event_id)) $t");
  $pdo->exec("CREATE TABLE IF NOT EXISTS accounts (
    id VARCHAR(16) PRIMARY KEY, user VARCHAR(32) NOT NULL UNIQUE, name VARCHAR(80) NOT NULL, role VARCHAR(8) NOT NULL,
    pass_hash VARCHAR(255) NOT NULL, fails TINYINT UNSIGNED NOT NULL DEFAULT 0, locked_until DATETIME(3) NULL,
    stamp VARCHAR(16) NOT NULL, created_at DATETIME(3) NOT NULL) $t");
  $pdo->exec("CREATE TABLE IF NOT EXISTS sessions (
    id CHAR(64) PRIMARY KEY, kind VARCHAR(8) NOT NULL, ref_id VARCHAR(16) NOT NULL, check_value VARCHAR(40) NOT NULL,
    expires_at DATETIME NOT NULL, KEY by_expiry (expires_at)) $t");
  // failed PINs, sign-ins and setup codes per address, so nobody can guess from many links at once
  $pdo->exec("CREATE TABLE IF NOT EXISTS attempts (ip CHAR(64) NOT NULL, at DATETIME NOT NULL, KEY by_ip (ip, at)) $t");
  bab_upgrade($pdo);
}

/** Brings an older base up to date (the columns and tables after the first version). api.php calls it on
 *  every request: once done, it costs one small read. Safe to run twice at once: a column that is already
 *  there is skipped. */
function bab_upgrade(PDO $pdo): void {
  if ((int)($pdo->query("SELECT v FROM meta WHERE k = 'schema'")->fetchColumn() ?: 1) >= BAB_SCHEMA) return;
  $t = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
  $add = function (string $table, string $col, string $def) use ($pdo) {
    if (one($pdo, 'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [$table, $col])) return;
    try { $pdo->exec("ALTER TABLE `$table` ADD `$col` $def"); } catch (PDOException $e) { if (($e->errorInfo[1] ?? 0) !== 1060) throw $e; }
  };
  $add('events', 'place', "VARCHAR(160) NOT NULL DEFAULT ''");
  $add('events', 'capacity', 'INT UNSIGNED NULL');
  $add('events', 'allow_other', 'TINYINT(1) NOT NULL DEFAULT 0');
  $add('tickets', 'voided_at', 'DATETIME(3) NULL');
  $add('sessions', 'label', 'VARCHAR(40) NULL');
  // who did what (admin only); redemptions are already on each ticket
  $pdo->exec("CREATE TABLE IF NOT EXISTS log (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, at DATETIME(3) NOT NULL,
    who VARCHAR(80) NOT NULL, action VARCHAR(16) NOT NULL, detail VARCHAR(200) NOT NULL) $t");
  // «Preparar puerta»: one-time codes (only their hash) that sign a phone in as a door
  $pdo->exec("CREATE TABLE IF NOT EXISTS pairs (hash CHAR(64) PRIMARY KEY, account_id VARCHAR(16) NOT NULL, label VARCHAR(40) NOT NULL,
    expires_at DATETIME NOT NULL) $t");
  // schema 3: one workspace per client of Abzu Studio; share and pass links; message templates
  $pdo->exec("CREATE TABLE IF NOT EXISTS workspaces (id VARCHAR(16) PRIMARY KEY, name VARCHAR(80) NOT NULL, until_day CHAR(10) NULL,
    max_events INT UNSIGNED NULL, max_tickets INT UNSIGNED NULL, paused TINYINT(1) NOT NULL DEFAULT 0, serial INT UNSIGNED NOT NULL DEFAULT 0,
    created_at DATETIME(3) NOT NULL) $t");
  q($pdo, "INSERT IGNORE INTO workspaces (id, name, serial, created_at) VALUES (?, 'Abzu Studio', COALESCE((SELECT v FROM meta WHERE k = 'serial'), 0), '1970-01-01 00:00:00.000')", [BAB_WS_MAIN]);
  $fresh = !one($pdo, "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'accounts' AND COLUMN_NAME = 'ws'");
  foreach (['events', 'people', 'tickets', 'log'] as $tb) $add($tb, 'ws', "VARCHAR(16) NOT NULL DEFAULT '" . BAB_WS_MAIN . "'");
  // accounts: NULL = Abzu Studio's, sees every workspace. Before workspaces, the admins were Abzu Studio's and the rest worked in its workspace.
  $add('accounts', 'ws', 'VARCHAR(16) NULL');
  if ($fresh) q($pdo, "UPDATE accounts SET ws = ? WHERE ws IS NULL AND role <> 'admin'", [BAB_WS_MAIN]);
  $add('tickets', 'share_token', 'VARCHAR(40) NULL UNIQUE');
  $add('tickets', 'pass_token', 'VARCHAR(40) NULL UNIQUE');
  $idx = fn(string $table, string $name) => one($pdo, 'SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?', [$table, $name]);
  // each workspace counts its own Nº
  if (!$idx('tickets', 'by_ws_serial')) $pdo->exec('ALTER TABLE tickets ADD UNIQUE KEY by_ws_serial (ws, serial)');
  if ($idx('tickets', 'serial')) $pdo->exec('ALTER TABLE tickets DROP INDEX serial');
  foreach (['events', 'people', 'log'] as $tb) if (!$idx($tb, 'by_ws')) $pdo->exec("ALTER TABLE `$tb` ADD KEY by_ws (ws)");
  $pdo->exec("CREATE TABLE IF NOT EXISTS templates (id VARCHAR(16) PRIMARY KEY, ws VARCHAR(16) NOT NULL, kind VARCHAR(8) NOT NULL, name VARCHAR(60) NOT NULL,
    body TEXT NOT NULL, is_default TINYINT(1) NOT NULL DEFAULT 0, created_at DATETIME(3) NOT NULL, KEY by_ws (ws, kind)) $t");
  // schema 4: the backgrounds each workspace may use (NULL = all) and the one new tickets start with.
  // The single Nº counter from before workspaces now lives in the «Abzu Studio» workspace.
  $add('workspaces', 'bgs', 'VARCHAR(200) NULL');
  $add('workspaces', 'bg', 'VARCHAR(16) NULL');
  $pdo->exec("DELETE FROM meta WHERE k = 'serial'");
  // schema 5: «Escena viva» per ticket (the art moves; on for the tickets from before) and each workspace's default (NULL = on)
  $add('tickets', 'live', 'TINYINT(1) NOT NULL DEFAULT 1');
  $add('workspaces', 'live', 'TINYINT(1) NULL');
  // schema 6: the workspace's page background (NULL = Bâb's «Tablero»)
  $add('workspaces', 'theme', 'VARCHAR(16) NULL');
  q($pdo, "INSERT INTO meta (k, v) VALUES ('schema', ?) ON DUPLICATE KEY UPDATE v = GREATEST(v, VALUES(v))", [BAB_SCHEMA]);
}

// ── workspaces: one per client of Abzu Studio ──
/** The workspace this request works in (api.php sets it once it knows the account). */
function bab_ws(): string { return $GLOBALS['bab_ws'] ?? BAB_WS_MAIN; }
function bab_is_super(array $a): bool { return $a['ws'] === null; }
function bab_ws_row(array $w): array {
  return ['id' => $w['id'], 'name' => $w['name'], 'until' => $w['until_day'], 'maxEvents' => $w['max_events'] === null ? null : (int)$w['max_events'],
    'maxTickets' => $w['max_tickets'] === null ? null : (int)$w['max_tickets'], 'paused' => (bool)$w['paused'], 'serial' => (int)$w['serial'], 'createdAt' => bab_iso($w['created_at']),
    'bgs' => ($w['bgs'] ?? null) ? explode(',', $w['bgs']) : null, 'bg' => $w['bg'] ?? null, 'live' => bab_live_of($w), 'theme' => $w['theme'] ?? null];
}
/** «Escena viva»: new tickets start with the art moving unless the workspace says no. */
function bab_live_of(?array $w): bool { return ($w['live'] ?? null) === null || (int)$w['live'] === 1; }
function bab_theme_in(mixed $v): ?string {
  if ($v === null || $v === '') return null;
  if (!in_array($v, bab_themes(), true)) throw new BabError(400, 'ws_theme', 'Ese fondo de página no existe.');
  return $v;
}
/** The page background of a workspace (NULL: Bâb's own). */
function bab_theme_of(PDO $pdo, ?string $ws): ?string {
  $v = one($pdo, 'SELECT theme FROM workspaces WHERE id = ?', [$ws ?? BAB_WS_MAIN]);
  return $v['theme'] ?? null;
}
function bab_live_in(mixed $v): int {
  if (!is_bool($v)) throw new BabError(400, 'live', 'Escena viva: sí o no.');
  return $v ? 1 : 0;
}
/** The backgrounds a workspace may use (all, unless Abzu Studio chose some), and the one new tickets start with. */
function bab_bgs_of(?array $w): array { return ($w['bgs'] ?? null) ? explode(',', $w['bgs']) : BAB_BG_PUBLIC; }
function bab_bg_of(?array $w): string { $all = bab_bgs_of($w); return in_array($w['bg'] ?? null, $all, true) ? $w['bg'] : $all[0]; }
function bab_bg_in(?array $w, mixed $v): string {
  if (!in_array($v, bab_bg_all(), true)) throw new BabError(400, 'bg', 'Ese fondo no existe.');
  if (!in_array($v, bab_bgs_of($w), true)) throw new BabError(400, 'bg_off', 'Ese fondo no está disponible en este espacio.');
  return $v;
}
/** Abzu Studio's choice: some backgrounds (never none), stored as a list, or NULL for all. */
function bab_ws_bgs(mixed $v): ?string {
  if ($v === null) return null;
  if (!is_array($v) || !$v || array_diff($v, bab_bg_all()) || array_filter($v, fn($x) => !is_string($x))) throw new BabError(400, 'ws_bgs', 'Elige al menos un fondo.');
  $set = array_values(array_filter(bab_bg_all(), fn($b) => in_array($b, $v, true)));
  // exactly the ones for everyone = NULL, so a background added later for everyone reaches it too
  return $set === BAB_BG_PUBLIC ? null : implode(',', $set);
}
function bab_ws_bg(mixed $v, ?string $bgs): ?string {
  if ($v === null || $v === '') return null;
  if (!in_array($v, $bgs === null ? BAB_BG_PUBLIC : explode(',', $bgs), true)) throw new BabError(400, 'ws_bg', 'El fondo por defecto tiene que estar entre los elegidos.');
  return $v;
}
function bab_find_ws(PDO $pdo, mixed $id): array {
  $w = is_string($id) ? one($pdo, 'SELECT * FROM workspaces WHERE id = ?', [$id]) : null;
  if (!$w) throw new BabError(404, 'ws_missing', 'Ese espacio ya no existe.');
  return $w;
}
/** Open: full access. Closed (paused, or past its last day): its admins and editors only look. */
function bab_ws_open(array $w): bool { return !$w['paused'] && ($w['until_day'] === null || gmdate('Y-m-d') <= $w['until_day']); }
function bab_ws_closed_error(array $w): BabError {
  return new BabError(403, 'ws_closed', $w['paused']
    ? 'Este espacio está en pausa: puedes ver todo, pero no cambiar nada. Escribe a Abzu Studio para reactivarlo.'
    : 'El acceso de este espacio terminó el ' . $w['until_day'] . ': puedes ver todo, pero no cambiar nada. Escribe a Abzu Studio para renovarlo.');
}
function bab_ws_limit(mixed $v, string $code, string $what): ?int {
  if ($v === null || $v === '') return null;
  if (!(is_int($v) || (is_string($v) && ctype_digit($v))) || (int)$v < 1 || (int)$v > 1000000) throw new BabError(400, $code, "$what: un número de 1 en adelante, o vacío.");
  return (int)$v;
}
function bab_ws_until(mixed $v): ?string {
  if ($v === null || $v === '') return null;
  $d = bab_clean($v, 10);
  if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $d, $m) || !checkdate((int)$m[2], (int)$m[3], (int)$m[1])) throw new BabError(400, 'ws_until', 'La fecha de fin no es válida.');
  return $d;
}
function bab_create_ws(PDO $pdo, array $in): array {
  $name = bab_clean($in['name'] ?? null, 80);
  if ($name === '') throw new BabError(400, 'ws_name', 'El espacio necesita un nombre.');
  if (one($pdo, 'SELECT 1 FROM workspaces WHERE LOWER(name) = LOWER(?)', [$name])) throw new BabError(409, 'ws_exists', 'Ya hay un espacio con ese nombre.');
  $w = ['id' => bab_id(), 'name' => $name, 'until_day' => bab_ws_until($in['until'] ?? null), 'max_events' => bab_ws_limit($in['maxEvents'] ?? null, 'ws_events_max', 'Eventos'),
    'max_tickets' => bab_ws_limit($in['maxTickets'] ?? null, 'ws_tickets_max', 'Tickets'), 'paused' => ($in['paused'] ?? false) === true ? 1 : 0, 'serial' => 0, 'created_at' => bab_now()];
  $w['bgs'] = bab_ws_bgs($in['bgs'] ?? null); $w['bg'] = bab_ws_bg($in['bg'] ?? null, $w['bgs']);
  $w['live'] = ($in['live'] ?? null) === null ? null : bab_live_in($in['live']);
  $w['theme'] = bab_theme_in($in['theme'] ?? null);
  q($pdo, 'INSERT INTO workspaces (id, name, until_day, max_events, max_tickets, paused, serial, created_at, bgs, bg, live, theme) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', array_values($w));
  return bab_ws_row($w);
}
function bab_update_ws(PDO $pdo, string $id, array $in): array {
  $w = bab_find_ws($pdo, $id);
  if (array_key_exists('name', $in)) { $n = bab_clean($in['name'], 80); if ($n === '') throw new BabError(400, 'ws_name', 'El espacio necesita un nombre.'); $w['name'] = $n; }
  if (array_key_exists('until', $in)) $w['until_day'] = bab_ws_until($in['until']);
  if (array_key_exists('maxEvents', $in)) $w['max_events'] = bab_ws_limit($in['maxEvents'], 'ws_events_max', 'Eventos');
  if (array_key_exists('maxTickets', $in)) $w['max_tickets'] = bab_ws_limit($in['maxTickets'], 'ws_tickets_max', 'Tickets');
  if (array_key_exists('paused', $in)) $w['paused'] = $in['paused'] === true ? 1 : 0;
  if (array_key_exists('bgs', $in)) { $w['bgs'] = bab_ws_bgs($in['bgs']); if ($w['bg'] !== null && !in_array($w['bg'], bab_bgs_of($w), true)) $w['bg'] = null; }
  if (array_key_exists('bg', $in)) $w['bg'] = bab_ws_bg($in['bg'], $w['bgs']);
  if (array_key_exists('live', $in)) $w['live'] = $in['live'] === null ? null : bab_live_in($in['live']);
  if (array_key_exists('theme', $in)) $w['theme'] = bab_theme_in($in['theme']);
  q($pdo, 'UPDATE workspaces SET name = ?, until_day = ?, max_events = ?, max_tickets = ?, paused = ?, bgs = ?, bg = ?, live = ?, theme = ? WHERE id = ?', [$w['name'], $w['until_day'], $w['max_events'], $w['max_tickets'], (int)$w['paused'], $w['bgs'], $w['bg'], $w['live'], $w['theme'] ?? null, $id]);
  return bab_ws_row($w);
}
function bab_delete_ws(PDO $pdo, string $id): ?array {
  if ($id === BAB_WS_MAIN) throw new BabError(400, 'ws_main', 'El espacio de Abzu Studio no se borra.');
  bab_find_ws($pdo, $id);
  foreach (['events', 'people', 'tickets'] as $tb) if (one($pdo, "SELECT 1 FROM `$tb` WHERE ws = ? LIMIT 1", [$id])) throw new BabError(409, 'ws_has_data', 'Ese espacio tiene eventos, personas o tickets.');
  q($pdo, "DELETE FROM sessions WHERE kind = 'admin' AND ref_id IN (SELECT id FROM accounts WHERE ws = ?)", [$id]);
  q($pdo, 'DELETE FROM accounts WHERE ws = ?', [$id]);
  q($pdo, 'DELETE FROM templates WHERE ws = ?', [$id]);
  q($pdo, 'DELETE FROM log WHERE ws = ?', [$id]);
  q($pdo, 'DELETE FROM workspaces WHERE id = ?', [$id]);
  return null;
}
/** What every workspace holds, for Abzu Studio's list of clients. */
function bab_ws_list(PDO $pdo): array {
  $n = fn(string $sql) => array_column($pdo->query($sql)->fetchAll(), 'n', 'ws');
  $ev = $n('SELECT ws, COUNT(*) AS n FROM events GROUP BY ws'); $tk = $n('SELECT ws, COUNT(*) AS n FROM tickets GROUP BY ws');
  $ac = $n('SELECT ws, COUNT(*) AS n FROM accounts WHERE ws IS NOT NULL GROUP BY ws');
  return array_map(fn($w) => bab_ws_row($w) + ['open' => bab_ws_open($w), 'events' => (int)($ev[$w['id']] ?? 0), 'tickets' => (int)($tk[$w['id']] ?? 0), 'accounts' => (int)($ac[$w['id']] ?? 0)],
    $pdo->query('SELECT * FROM workspaces ORDER BY created_at, id')->fetchAll());
}
/** The contract's caps, checked before creating events or issuing tickets. */
function bab_ws_caps(PDO $pdo, array $w, int $events, int $tickets): void {
  if ($events && $w['max_events'] !== null && (int)q($pdo, 'SELECT COUNT(*) FROM events WHERE ws = ?', [$w['id']])->fetchColumn() + $events > (int)$w['max_events'])
    throw new BabError(403, 'ws_events', 'Este espacio permite ' . $w['max_events'] . ' eventos. Escribe a Abzu Studio para ampliarlo.');
  if ($tickets && $w['max_tickets'] !== null) {
    $have = (int)q($pdo, 'SELECT COUNT(*) FROM tickets WHERE ws = ?', [$w['id']])->fetchColumn();
    if ($have + $tickets > (int)$w['max_tickets']) throw new BabError(403, 'ws_tickets', 'Este espacio permite ' . $w['max_tickets'] . ' tickets; quedan ' . max(0, (int)$w['max_tickets'] - $have) . '. Escribe a Abzu Studio para ampliarlo.');
  }
}

// ── messages: saved templates per workspace ──
const BAB_BASE_TEMPLATES = [
  'link' => "Hola, {nombre}. Tus tickets: {enlace}\nÁbrelo antes de llegar: así tu ticket abre aunque en la puerta no haya señal.",
  'pin' => 'Tu PIN: {pin}',
  'share' => "{de} te comparte su ticket para {evento} · {fecha} {hora}: {enlace}\nEnséñalo en la puerta.",
  'pass' => "{de} te pasa un ticket para {evento} · {fecha} {hora}. Recógelo aquí: {enlace}\nPon tu nombre y un PIN, y el ticket queda a tu nombre.",
];
function bab_tpl_row(array $t): array { return ['id' => $t['id'], 'kind' => $t['kind'], 'name' => $t['name'], 'body' => $t['body'], 'isDefault' => (bool)$t['is_default'], 'createdAt' => bab_iso($t['created_at'])]; }
function bab_tpl_base(string $kind): array { return ['id' => "base-$kind", 'kind' => $kind, 'name' => 'Bâb', 'body' => BAB_BASE_TEMPLATES[$kind], 'isDefault' => true, 'createdAt' => '1970-01-01T00:00:00.000Z']; }
function bab_default_tpl(PDO $pdo, string $ws, string $kind): array {
  $t = one($pdo, 'SELECT * FROM templates WHERE ws = ? AND kind = ? ORDER BY is_default DESC, created_at, id LIMIT 1', [$ws, $kind]);
  return $t ? bab_tpl_row($t) : bab_tpl_base($kind);
}
/** The workspace's own templates, and Bâb's for each kind it has none of. */
function bab_templates(PDO $pdo): array {
  $own = array_map('bab_tpl_row', q($pdo, 'SELECT * FROM templates WHERE ws = ? ORDER BY created_at, id', [bab_ws()])->fetchAll());
  $kinds = array_column($own, 'kind');
  foreach (BAB_TPL_KINDS as $k) if (!in_array($k, $kinds, true)) $own[] = bab_tpl_base($k);
  return $own;
}
function bab_tpl_fields(array $in, ?array $was): array {
  $kind = $in['kind'] ?? $was['kind'] ?? null;
  if (!in_array($kind, BAB_TPL_KINDS, true)) throw new BabError(400, 'tpl_kind', 'Ese tipo de mensaje no existe.');
  $name = array_key_exists('name', $in) ? bab_clean($in['name'], 60) : $was['name'];
  if ($name === '') throw new BabError(400, 'tpl_name', 'Ponle un nombre a la plantilla.');
  $body = array_key_exists('body', $in) ? (is_string($in['body']) ? mb_substr(trim(str_replace("\r\n", "\n", $in['body'])), 0, 1000) : '') : $was['body'];
  if ($body === '') throw new BabError(400, 'tpl_body', 'El mensaje está vacío.');
  if (!preg_match($kind === 'pin' ? '/\{pin\}/' : '/\{(enlace|link)\}/', $body)) throw new BabError(400, 'tpl_slot', $kind === 'pin' ? 'El mensaje necesita el hueco {pin}.' : 'El mensaje necesita el hueco {enlace}.');
  return [$kind, $name, $body];
}
function bab_tpl_one_default(PDO $pdo, string $id, string $kind): void {
  q($pdo, 'UPDATE templates SET is_default = (id = ?) WHERE ws = ? AND kind = ?', [$id, bab_ws(), $kind]);
}
function bab_create_tpl(PDO $pdo, array $in): array {
  [$kind, $name, $body] = bab_tpl_fields($in, null);
  $alone = !one($pdo, 'SELECT 1 FROM templates WHERE ws = ? AND kind = ?', [bab_ws(), $kind]);
  $t = ['id' => bab_id(), 'ws' => bab_ws(), 'kind' => $kind, 'name' => $name, 'body' => $body, 'is_default' => 0, 'created_at' => bab_now()];
  q($pdo, 'INSERT INTO templates (id, ws, kind, name, body, is_default, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', array_values($t));
  if (($in['isDefault'] ?? false) === true || $alone) { bab_tpl_one_default($pdo, $t['id'], $kind); $t['is_default'] = 1; }
  return bab_tpl_row($t);
}
function bab_find_tpl(PDO $pdo, string $id): array {
  $t = one($pdo, 'SELECT * FROM templates WHERE id = ? AND ws = ?', [$id, bab_ws()]);
  if (!$t) throw new BabError(404, 'tpl_missing', 'Esa plantilla ya no existe.');
  return $t;
}
function bab_update_tpl(PDO $pdo, string $id, array $in): array {
  $t = bab_find_tpl($pdo, $id);
  [, $t['name'], $t['body']] = bab_tpl_fields(['kind' => $t['kind']] + $in, $t);
  q($pdo, 'UPDATE templates SET name = ?, body = ? WHERE id = ?', [$t['name'], $t['body'], $id]);
  if (($in['isDefault'] ?? false) === true) { bab_tpl_one_default($pdo, $id, $t['kind']); $t['is_default'] = 1; }
  return bab_tpl_row($t);
}
function bab_delete_tpl(PDO $pdo, string $id): ?array {
  $t = bab_find_tpl($pdo, $id);
  q($pdo, 'DELETE FROM templates WHERE id = ?', [$id]);
  if ($t['is_default'] && ($next = one($pdo, 'SELECT id FROM templates WHERE ws = ? AND kind = ? ORDER BY created_at, id LIMIT 1', [bab_ws(), $t['kind']]))) bab_tpl_one_default($pdo, $next['id'], $t['kind']);
  return null;
}

// ── the change log ──
function bab_log(PDO $pdo, string $who, string $action, string $detail): void {
  q($pdo, 'INSERT INTO log (at, who, action, detail, ws) VALUES (?, ?, ?, ?, ?)', [bab_now(), mb_substr($who, 0, 80), $action, mb_substr($detail, 0, 200), bab_ws()]);
  if (random_int(1, 50) === 1 && ($old = one($pdo, 'SELECT id FROM log WHERE ws = ? ORDER BY id DESC LIMIT 1 OFFSET ' . BAB_LOG_KEEP, [bab_ws()]))) q($pdo, 'DELETE FROM log WHERE ws = ? AND id <= ?', [bab_ws(), $old['id']]);
}
function bab_log_view(PDO $pdo): array {
  return array_map(fn($r) => ['at' => bab_iso($r['at']), 'who' => $r['who'], 'action' => $r['action'], 'detail' => $r['detail']],
    q($pdo, 'SELECT at, who, action, detail FROM log WHERE ws = ? ORDER BY id DESC LIMIT 300', [bab_ws()])->fetchAll());
}
function bab_n4(int $n): string { return 'Nº ' . str_pad((string)$n, 4, '0', STR_PAD_LEFT); }
/** «Nº 0008 · Lucía Mora» for a ticket code, for the log. */
function bab_ticket_line(PDO $pdo, string $code): string {
  $t = one($pdo, 'SELECT t.serial, p.name FROM tickets t LEFT JOIN people p ON p.id = t.person_id WHERE t.code = ? AND t.ws = ?', [strtoupper($code), bab_ws()]);
  return $t ? bab_n4((int)$t['serial']) . ' · ' . ($t['name'] ?? '') : $code;
}

// ── small helpers ──
function bab_now(): string { $t = microtime(true); return gmdate('Y-m-d H:i:s', (int)$t) . sprintf('.%03d', (int)(($t - floor($t)) * 1000)); }
/** MySQL DATETIME(3) → the ISO string the browser expects (same as JS toISOString). */
function bab_iso(?string $dt): ?string { return $dt === null ? null : str_replace(' ', 'T', strlen($dt) === 19 ? "$dt.000" : $dt) . 'Z'; }
function b64url(string $bytes): string { return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '='); }
function bab_id(): string { return b64url(random_bytes(9)); }
function bab_token(): string { return b64url(random_bytes(24)); } // 192 bits
function bab_pick(int $n): string { $s = ''; for ($i = 0; $i < $n; $i++) $s .= BAB_ALPHABET[random_int(0, 30)]; return $s; }
function bab_code(): string { return 'BB-' . bab_pick(4) . '-' . bab_pick(4); }
function bab_pin(): string {
  do { $p = str_pad((string)random_int(0, 9999), 4, '0', STR_PAD_LEFT); }
  while (preg_match('/^(\d)\1{3}$/', $p) || in_array($p, ['1234', '4321', '0123', '9876'], true));
  return $p;
}
/** Temporary passwords: 18 characters from the unambiguous alphabet, in groups of 6. */
function bab_temp_password(): string { $p = bab_pick(18); return substr($p, 0, 6) . '-' . substr($p, 6, 6) . '-' . substr($p, 12); }
function bab_hash(string $secret): string { return password_hash($secret, defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_DEFAULT); }
function bab_clean(mixed $s, int $max = 120): string { return is_string($s) ? mb_substr(trim(preg_replace('/\s+/u', ' ', $s) ?? ''), 0, $max) : ''; }
function bab_locked(?string $until): bool { return $until !== null && $until > bab_now(); }
function bab_lock_until(): string { return gmdate('Y-m-d H:i:s', time() + BAB_LOCK_MIN * 60) . '.000'; }

function bab_rev(PDO $pdo): int { return (int)$pdo->query("SELECT v FROM meta WHERE k = 'rev'")->fetchColumn(); }

/** Runs one change: writers go one at a time, and every change bumps rev. */
function bab_write(PDO $pdo, callable $fn): mixed {
  $pdo->beginTransaction();
  try {
    $pdo->query("SELECT v FROM meta WHERE k = 'rev' FOR UPDATE");
    $out = $fn($pdo);
    $pdo->exec("UPDATE meta SET v = v + 1 WHERE k = 'rev'");
    $pdo->commit();
    return $out;
  } catch (Throwable $e) {
    $pdo->rollBack();
    throw $e;
  }
}

function q(PDO $pdo, string $sql, array $args = []): PDOStatement { $st = $pdo->prepare($sql); $st->execute($args); return $st; }
function one(PDO $pdo, string $sql, array $args = []): ?array { $r = q($pdo, $sql, $args)->fetch(); return $r === false ? null : $r; }

// ── abuse: failed guesses per address ──
function bab_ip_key(): string { return hash('sha256', (string)($_SERVER['HTTP_CF_CONNECTING_IP'] ?? $_SERVER['REMOTE_ADDR'] ?? '')); }
/** More than 30 failed guesses from one address in 15 minutes and it has to wait. */
function bab_guard(PDO $pdo): void {
  $n = (int)q($pdo, 'SELECT COUNT(*) FROM attempts WHERE ip = ? AND at > UTC_TIMESTAMP() - INTERVAL 15 MINUTE', [bab_ip_key()])->fetchColumn();
  if ($n >= 30) throw new BabError(429, 'locked', 'Demasiados intentos. Espera unos minutos y vuelve a probar.');
}
function bab_missed(PDO $pdo): void {
  q($pdo, 'INSERT INTO attempts (ip, at) VALUES (?, UTC_TIMESTAMP())', [bab_ip_key()]);
  if (random_int(1, 50) === 1) $pdo->exec('DELETE FROM attempts WHERE at < UTC_TIMESTAMP() - INTERVAL 1 DAY');
}

// ── events ──
function bab_capacity(mixed $v): ?int {
  if ($v === null || $v === '') return null;
  if (!(is_int($v) || (is_string($v) && ctype_digit($v))) || (int)$v < 1 || (int)$v > 100000) throw new BabError(400, 'capacity', 'El aforo es un número de 1 a 100 000, o vacío.');
  return (int)$v;
}
function bab_event_fields(array $in): array {
  $name = bab_clean($in['name'] ?? null);
  $date = bab_clean($in['date'] ?? null, 10);
  $time = bab_clean($in['time'] ?? null, 5);
  if ($name === '') throw new BabError(400, 'event_name', 'El evento necesita un nombre.');
  if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $date, $m) || !checkdate((int)$m[2], (int)$m[3], (int)$m[1])) throw new BabError(400, 'event_date', 'La fecha no es válida.');
  if (!preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $time)) throw new BabError(400, 'event_time', 'La hora no es válida.');
  return [$name, $date, $time, bab_clean($in['place'] ?? '', 160), bab_capacity($in['capacity'] ?? null), ($in['allowOther'] ?? false) === true];
}
function bab_event_row(array $e): array {
  return ['id' => $e['id'], 'name' => $e['name'], 'date' => $e['date'], 'time' => $e['time'], 'place' => (string)($e['place'] ?? ''),
    'capacity' => isset($e['capacity']) ? (int)$e['capacity'] : null, 'allowOther' => !empty($e['allow_other']), 'createdAt' => bab_iso($e['created_at'])];
}

function bab_create_event(PDO $pdo, array $in): array {
  [$name, $date, $time, $place, $cap, $other] = bab_event_fields($in);
  $id = bab_id(); $now = bab_now();
  q($pdo, 'INSERT INTO events (id, name, date, time, place, capacity, allow_other, created_at, ws) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [$id, $name, $date, $time, $place, $cap, (int)$other, $now, bab_ws()]);
  return bab_event_row(['id' => $id, 'name' => $name, 'date' => $date, 'time' => $time, 'place' => $place, 'capacity' => $cap, 'allow_other' => $other, 'created_at' => $now]);
}
function bab_update_event(PDO $pdo, string $id, array $in): array {
  $e = one($pdo, 'SELECT * FROM events WHERE id = ? AND ws = ?', [$id, bab_ws()]);
  if (!$e) throw new BabError(404, 'event_missing', 'Ese evento ya no existe.');
  [$name, $date, $time, $place, $cap, $other] = bab_event_fields([
    'name' => $in['name'] ?? $e['name'], 'date' => $in['date'] ?? $e['date'], 'time' => $in['time'] ?? $e['time'], 'place' => $in['place'] ?? $e['place'],
    'capacity' => array_key_exists('capacity', $in) ? $in['capacity'] : $e['capacity'], 'allowOther' => array_key_exists('allowOther', $in) ? $in['allowOther'] : (bool)$e['allow_other'],
  ]);
  q($pdo, 'UPDATE events SET name = ?, date = ?, time = ?, place = ?, capacity = ?, allow_other = ? WHERE id = ?', [$name, $date, $time, $place, $cap, (int)$other, $id]);
  return bab_event_row(['name' => $name, 'date' => $date, 'time' => $time, 'place' => $place, 'capacity' => $cap, 'allow_other' => $other] + $e);
}
function bab_delete_event(PDO $pdo, string $id): ?array {
  if (one($pdo, 'SELECT 1 FROM tickets WHERE event_id = ? LIMIT 1', [$id])) throw new BabError(409, 'event_has_tickets', 'Ese evento tiene tickets. Muévelos o bórralos primero.');
  if (!q($pdo, 'DELETE FROM events WHERE id = ? AND ws = ?', [$id, bab_ws()])->rowCount()) throw new BabError(404, 'event_missing', 'Ese evento ya no existe.');
  return null;
}

// ── people ──
function bab_create_person(PDO $pdo, array $in): array {
  $name = bab_clean($in['name'] ?? null, 80);
  if ($name === '') throw new BabError(400, 'person_name', 'La persona necesita un nombre.');
  if (one($pdo, 'SELECT 1 FROM people WHERE ws = ? AND LOWER(name) = LOWER(?)', [bab_ws(), $name])) throw new BabError(409, 'person_exists', 'Ya hay una persona con ese nombre.');
  $pin = bab_pin(); $id = bab_id(); $token = bab_token();
  q($pdo, 'INSERT INTO people (id, name, token, pin_hash, created_at, ws) VALUES (?, ?, ?, ?, ?, ?)', [$id, $name, $token, bab_hash($pin), bab_now(), bab_ws()]);
  return ['id' => $id, 'token' => $token, 'pin' => $pin];
}
/** New PIN; with `link`, also a new link (the old one stops working). */
function bab_reset_access(PDO $pdo, string $id, bool $link): array {
  $p = one($pdo, 'SELECT id, token FROM people WHERE id = ? AND ws = ?', [$id, bab_ws()]);
  if (!$p) throw new BabError(404, 'person_missing', 'Esa persona ya no existe.');
  $pin = bab_pin(); $token = $link ? bab_token() : $p['token'];
  q($pdo, 'UPDATE people SET pin_hash = ?, token = ?, fails = 0, locked_until = NULL WHERE id = ?', [bab_hash($pin), $token, $id]);
  if ($link) q($pdo, "DELETE FROM sessions WHERE kind = 'person' AND ref_id = ?", [$id]);
  return ['id' => $id, 'token' => $token, 'pin' => $pin];
}
function bab_delete_person(PDO $pdo, string $id): ?array {
  if (one($pdo, 'SELECT 1 FROM tickets WHERE person_id = ? LIMIT 1', [$id])) throw new BabError(409, 'person_has_tickets', 'Esa persona tiene tickets. Muévelos o bórralos primero.');
  if (!q($pdo, 'DELETE FROM people WHERE id = ? AND ws = ?', [$id, bab_ws()])->rowCount()) throw new BabError(404, 'person_missing', 'Esa persona ya no existe.');
  q($pdo, "DELETE FROM sessions WHERE kind = 'person' AND ref_id = ?", [$id]);
  return null;
}
/** Checks a PIN against a link. Five misses lock the link for 15 minutes. A miss is saved, then thrown. */
function bab_check_pin(PDO $pdo, string $token, mixed $pin): array {
  $p = one($pdo, 'SELECT * FROM people WHERE token = ? FOR UPDATE', [$token]);
  if (!$p) throw new BabError(404, 'link_unknown', 'Este enlace no existe o ya no es válido.');
  if (bab_locked($p['locked_until'])) throw new BabError(429, 'locked', 'Demasiados intentos. Espera unos minutos y vuelve a probar.');
  if (!is_string($pin) || !preg_match('/^\d{4}$/', $pin) || !password_verify($pin, $p['pin_hash'])) {
    $fails = (int)$p['fails'] + 1;
    bab_missed($pdo);
    if ($fails >= BAB_MAX_FAILS) {
      q($pdo, 'UPDATE people SET fails = 0, locked_until = ? WHERE id = ?', [bab_lock_until(), $p['id']]);
      return ['error' => new BabError(429, 'locked', 'Demasiados intentos. Espera unos minutos y vuelve a probar.')];
    }
    q($pdo, 'UPDATE people SET fails = ? WHERE id = ?', [$fails, $p['id']]);
    return ['error' => new BabError(401, 'pin_wrong', 'PIN incorrecto.', ['left' => BAB_MAX_FAILS - $fails])];
  }
  q($pdo, 'UPDATE people SET fails = 0, locked_until = NULL WHERE id = ?', [$p['id']]);
  return $p;
}

// ── tickets ──
function bab_ticket_row(array $t): array {
  $r = ['code' => $t['code'], 'serial' => (int)$t['serial'], 'personId' => $t['person_id'], 'eventId' => $t['event_id'], 'receipt' => $t['receipt'],
    'bg' => $t['bg'], 'live' => (int)($t['live'] ?? 1) === 1, 'issuedAt' => bab_iso($t['issued_at']), 'redeemedAt' => bab_iso($t['redeemed_at']), 'voidedAt' => bab_iso($t['voided_at'] ?? null)];
  if ($t['redeemed_by'] !== null) $r['redeemedBy'] = $t['redeemed_by'];
  return $r;
}
/** What the door may see of a ticket. */
function bab_door_ticket(array $t): array {
  $r = ['code' => $t['code'], 'serial' => (int)$t['serial'], 'personId' => $t['person_id'], 'eventId' => $t['event_id'], 'redeemedAt' => bab_iso($t['redeemed_at']), 'voidedAt' => bab_iso($t['voided_at'] ?? null)];
  if ($t['redeemed_by'] !== null) $r['redeemedBy'] = $t['redeemed_by'];
  return $r;
}
function bab_find_ticket(PDO $pdo, string $code): array {
  $t = one($pdo, 'SELECT * FROM tickets WHERE code = ? AND ws = ? FOR UPDATE', [strtoupper(trim($code)), bab_ws()]);
  if (!$t) throw new BabError(404, 'ticket_missing', 'No hay ningún ticket con ese código.');
  return $t;
}

function bab_issue(PDO $pdo, array $in): array {
  $person = one($pdo, 'SELECT id FROM people WHERE id = ? AND ws = ?', [(string)($in['personId'] ?? ''), bab_ws()]);
  if (!$person) throw new BabError(400, 'person_missing', 'Elige a quién se le asignan los tickets.');
  $ev = one($pdo, 'SELECT id FROM events WHERE id = ? AND ws = ?', [(string)($in['eventId'] ?? ''), bab_ws()]);
  if (!$ev) throw new BabError(400, 'event_missing', 'Elige el evento.');
  $receipt = bab_clean($in['receipt'] ?? null, 40);
  if ($receipt === '') throw new BabError(400, 'receipt', 'Indica el recibo de compra.');
  $count = $in['count'] ?? null;
  if (!is_int($count) && !(is_string($count) && ctype_digit($count))) $count = -1;
  $count = (int)$count;
  if ($count < 1 || $count > BAB_MAX_ISSUE) throw new BabError(400, 'count', 'La cantidad va de 1 a ' . BAB_MAX_ISSUE . '.');
  // each workspace counts its own Nº and has its own backgrounds: none (or one that does not exist) = its default
  $w = one($pdo, 'SELECT serial, bgs, bg, live FROM workspaces WHERE id = ? FOR UPDATE', [bab_ws()]);
  $serial = (int)$w['serial'];
  $bg = in_array($in['bg'] ?? null, bab_bg_all(), true) ? bab_bg_in($w, $in['bg']) : bab_bg_of($w);
  $live = ($in['live'] ?? null) === null ? (bab_live_of($w) ? 1 : 0) : bab_live_in($in['live']);
  $now = bab_now(); $out = [];
  $ins = $pdo->prepare('INSERT INTO tickets (code, serial, person_id, event_id, receipt, bg, live, issued_at, ws) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for ($i = 0; $i < $count; $i++) {
    $serial++;
    for (;;) { // a code is unique forever; a clash just draws another
      $code = bab_code();
      try { $ins->execute([$code, $serial, $person['id'], $ev['id'], $receipt, $bg, $live, $now, bab_ws()]); break; }
      catch (PDOException $e) { if (($e->errorInfo[1] ?? 0) !== 1062) throw $e; }
    }
    $out[] = bab_ticket_row(['code' => $code, 'serial' => $serial, 'person_id' => $person['id'], 'event_id' => $ev['id'], 'receipt' => $receipt, 'bg' => $bg, 'live' => $live, 'issued_at' => $now, 'redeemed_at' => null, 'redeemed_by' => null]);
  }
  q($pdo, 'UPDATE workspaces SET serial = ? WHERE id = ?', [$serial, bab_ws()]);
  return $out;
}

/** A ticket goes in once; a second time is 409. `by` is the account (door) that let it in. */
function bab_redeem(PDO $pdo, string $code, string $by): array {
  $t = bab_find_ticket($pdo, $code);
  if ($t['voided_at'] !== null) throw new BabError(409, 'voided', 'Este ticket está anulado.');
  if ($t['redeemed_at'] !== null) throw new BabError(409, 'already_redeemed', 'Este ticket ya estaba canjeado.');
  $t['redeemed_at'] = bab_now(); $t['redeemed_by'] = $by;
  q($pdo, 'UPDATE tickets SET redeemed_at = ?, redeemed_by = ? WHERE code = ?', [$t['redeemed_at'], $by, $t['code']]);
  return bab_door_ticket($t);
}
/** A group: every listed ticket still valid goes in; used or unknown ones are skipped, never an error. */
function bab_redeem_many(PDO $pdo, mixed $codes, string $by): array {
  if (!is_array($codes) || !$codes || count($codes) > 50) throw new BabError(400, 'codes', 'Elige de 1 a 50 tickets.');
  $done = []; $skipped = []; $now = bab_now();
  $up = $pdo->prepare('UPDATE tickets SET redeemed_at = ?, redeemed_by = ? WHERE code = ? AND ws = ? AND redeemed_at IS NULL AND voided_at IS NULL');
  foreach ($codes as $c) {
    $c = strtoupper(is_scalar($c) ? (string)$c : '');
    $up->execute([$now, $by, $c, bab_ws()]);
    if ($up->rowCount()) $done[] = $c; else $skipped[] = $c;
  }
  return ['done' => $done, 'skipped' => $skipped];
}
/** When a redemption made without connection happened: never in the future, at most 3 days back. */
function bab_sync_time(mixed $at): string {
  if (is_string($at) && preg_match('/^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)(?:\.(\d{1,3}))?Z$/', $at, $g)) {
    $sec = strtotime("$g[1] $g[2] UTC");
    if ($sec !== false && $sec <= time() && $sec >= time() - 3 * 86400) return gmdate('Y-m-d H:i:s', $sec) . '.' . str_pad($g[3] ?? '0', 3, '0');
  }
  return bab_now();
}
/** Redemptions a door made while the server could not be reached, sent when it is back (same as syncRedeems in rules.ts). */
function bab_redeem_sync(PDO $pdo, mixed $items, string $by): array {
  if (!is_array($items) || !$items || count($items) > 500) throw new BabError(400, 'items', 'Envía de 1 a 500 canjes.');
  $out = [];
  // a door that opened from its own copy only knows the Nº (the copy keeps no codes), so either one works
  foreach ($items as $it) {
    $code = strtoupper(is_array($it) && is_scalar($it['code'] ?? null) ? (string)$it['code'] : '');
    $serial = is_array($it) && is_int($it['serial'] ?? null) && $it['serial'] > 0 ? $it['serial'] : 0;
    $t = $code !== '' ? one($pdo, 'SELECT code, serial, redeemed_at, redeemed_by, voided_at FROM tickets WHERE code = ? AND ws = ? FOR UPDATE', [$code, bab_ws()])
      : ($serial ? one($pdo, 'SELECT code, serial, redeemed_at, redeemed_by, voided_at FROM tickets WHERE serial = ? AND ws = ? FOR UPDATE', [$serial, bab_ws()]) : null);
    $id = ['code' => $t['code'] ?? $code] + ($serial ? ['serial' => $serial] : ($t ? ['serial' => (int)$t['serial']] : []));
    if (!$t) { $out[] = $id + ['r' => 'missing']; continue; }
    if ($t['redeemed_at'] !== null) {
      $r = $id + ['r' => 'taken', 'redeemedAt' => bab_iso($t['redeemed_at'])];
      if ($t['redeemed_by'] !== null) $r['redeemedBy'] = $t['redeemed_by'];
      $out[] = $r; continue;
    }
    if ($t['voided_at'] !== null) { $out[] = $id + ['r' => 'void']; continue; }
    $when = bab_sync_time(is_array($it) ? ($it['at'] ?? null) : null);
    q($pdo, 'UPDATE tickets SET redeemed_at = ?, redeemed_by = ? WHERE code = ?', [$when, $by, $t['code']]);
    $out[] = $id + ['r' => 'done', 'redeemedAt' => bab_iso($when), 'redeemedBy' => $by];
  }
  return $out;
}
function bab_unredeem(PDO $pdo, string $code): array {
  $t = bab_find_ticket($pdo, $code);
  q($pdo, 'UPDATE tickets SET redeemed_at = NULL, redeemed_by = NULL WHERE code = ?', [$t['code']]);
  return bab_ticket_row(['redeemed_at' => null, 'redeemed_by' => null] + $t);
}
/** Anulado: stays in the list and the numbers, and the door turns it away. A used ticket is undone first. */
function bab_void_ticket(PDO $pdo, string $code, bool $on): array {
  $t = bab_find_ticket($pdo, $code);
  if ($on && $t['redeemed_at'] !== null) throw new BabError(409, 'void_used', 'Ese ticket ya entró. Deshaz el canje antes de anularlo.');
  $t['voided_at'] = $on ? bab_now() : null;
  q($pdo, 'UPDATE tickets SET voided_at = ? WHERE code = ?', [$t['voided_at'], $t['code']]);
  return bab_ticket_row($t);
}
function bab_update_ticket(PDO $pdo, string $code, array $in): array {
  $t = bab_find_ticket($pdo, $code);
  if (array_key_exists('eventId', $in)) {
    if (!one($pdo, 'SELECT 1 FROM events WHERE id = ? AND ws = ?', [(string)$in['eventId'], bab_ws()])) throw new BabError(400, 'event_missing', 'Ese evento no existe.');
    $t['event_id'] = (string)$in['eventId'];
  }
  if (array_key_exists('personId', $in)) {
    if (!one($pdo, 'SELECT 1 FROM people WHERE id = ? AND ws = ?', [(string)$in['personId'], bab_ws()])) throw new BabError(400, 'person_missing', 'Esa persona no existe.');
    if ($t['person_id'] !== (string)$in['personId']) { $t['share_token'] = null; $t['pass_token'] = null; } // a ticket that changes hands loses its links
    $t['person_id'] = (string)$in['personId'];
  }
  // a background taken out of the workspace later stays on the tickets that already have it
  if (array_key_exists('bg', $in) && $in['bg'] !== $t['bg']) $t['bg'] = bab_bg_in(one($pdo, 'SELECT bgs, bg FROM workspaces WHERE id = ?', [bab_ws()]), $in['bg']);
  if (array_key_exists('live', $in)) $t['live'] = bab_live_in($in['live']);
  q($pdo, 'UPDATE tickets SET event_id = ?, person_id = ?, bg = ?, live = ?, share_token = ?, pass_token = ? WHERE code = ?', [$t['event_id'], $t['person_id'], $t['bg'], (int)$t['live'], $t['share_token'], $t['pass_token'], $t['code']]);
  return bab_ticket_row($t);
}
function bab_delete_ticket(PDO $pdo, string $code): ?array {
  $t = bab_find_ticket($pdo, $code);
  q($pdo, 'DELETE FROM tickets WHERE code = ?', [$t['code']]);
  return null;
}

// ── views: each screen gets only what it needs ──
function bab_person_view(PDO $pdo, string $personId): array {
  $p = one($pdo, 'SELECT name, ws FROM people WHERE id = ?', [$personId]);
  if (!$p) throw new BabError(401, 'session', 'Tu sesión terminó. Abre tu enlace otra vez.');
  $rows = q($pdo, 'SELECT t.*, e.name AS ev_name, e.date AS ev_date, e.time AS ev_time, e.place AS ev_place FROM tickets t LEFT JOIN events e ON e.id = t.event_id WHERE t.person_id = ? ORDER BY t.serial', [$personId])->fetchAll();
  return ['name' => $p['name'], 'rev' => bab_rev($pdo), 'tickets' => array_map(fn($t) => [
    'code' => $t['code'], 'serial' => (int)$t['serial'], 'bg' => $t['bg'], 'live' => (int)$t['live'] === 1, 'receipt' => $t['receipt'], 'issuedAt' => bab_iso($t['issued_at']), 'redeemedAt' => bab_iso($t['redeemed_at']), 'voidedAt' => bab_iso($t['voided_at']),
    'shareToken' => $t['share_token'], 'passToken' => $t['pass_token'],
    'event' => ['name' => $t['ev_name'] ?? '—', 'date' => $t['ev_date'] ?? '', 'time' => $t['ev_time'] ?? '', 'place' => $t['ev_place'] ?? ''],
  ], $rows), 'msgs' => ['share' => bab_default_tpl($pdo, $p['ws'], 'share')['body'], 'pass' => bab_default_tpl($pdo, $p['ws'], 'pass')['body']], 'theme' => bab_theme_of($pdo, $p['ws'])];
}
function bab_admin_view(PDO $pdo): array {
  $now = bab_now();
  return [
    'rev' => bab_rev($pdo),
    'events' => array_map('bab_event_row', q($pdo, 'SELECT * FROM events WHERE ws = ? ORDER BY created_at, id', [bab_ws()])->fetchAll()),
    'people' => array_map(fn($p) => ['id' => $p['id'], 'name' => $p['name'], 'token' => $p['token'], 'createdAt' => bab_iso($p['created_at']), 'locked' => $p['locked_until'] !== null && $p['locked_until'] > $now],
      q($pdo, 'SELECT id, name, token, created_at, locked_until FROM people WHERE ws = ? ORDER BY created_at, id', [bab_ws()])->fetchAll()),
    'tickets' => array_map('bab_ticket_row', q($pdo, 'SELECT * FROM tickets WHERE ws = ? ORDER BY serial', [bab_ws()])->fetchAll()),
  ];
}
/** The door: names, numbers, events and whether each ticket is used. No receipts, backgrounds, links or accounts. */
function bab_door_view(PDO $pdo): array {
  return [
    'rev' => bab_rev($pdo),
    'events' => array_map(fn($e) => ['id' => $e['id'], 'name' => $e['name'], 'date' => $e['date'], 'time' => $e['time'], 'allowOther' => (bool)$e['allow_other']],
      q($pdo, 'SELECT id, name, date, time, allow_other FROM events WHERE ws = ? ORDER BY created_at, id', [bab_ws()])->fetchAll()),
    'people' => q($pdo, 'SELECT id, name FROM people WHERE ws = ? ORDER BY created_at, id', [bab_ws()])->fetchAll(),
    'tickets' => array_map('bab_door_ticket', q($pdo, 'SELECT code, serial, person_id, event_id, redeemed_at, redeemed_by, voided_at FROM tickets WHERE ws = ? ORDER BY serial', [bab_ws()])->fetchAll()),
  ];
}

// ── accounts ──
function bab_account_view(array $a): array {
  return ['id' => $a['id'], 'user' => $a['user'], 'name' => $a['name'], 'role' => $a['role'], 'createdAt' => bab_iso($a['created_at']), 'locked' => bab_locked($a['locked_until'])];
}
function bab_me_view(array $a, string $door = ''): array { return ['id' => $a['id'], 'user' => $a['user'], 'name' => $a['name'], 'role' => $a['role'], 'super' => bab_is_super($a)] + ($door !== '' ? ['door' => $door] : []); }
/** The accounts this workspace's admin can see and change; Abzu Studio's (every workspace) only for Abzu Studio. */
function bab_scope_sql(bool $sup): string { return $sup ? '(ws = ? OR ws IS NULL)' : 'ws = ?'; }
function bab_scope_accounts(PDO $pdo, bool $sup): array { return q($pdo, 'SELECT * FROM accounts WHERE ' . bab_scope_sql($sup) . ' ORDER BY created_at, id', [bab_ws()])->fetchAll(); }
function bab_scoped_account(PDO $pdo, string $id, bool $sup): array {
  $a = one($pdo, 'SELECT * FROM accounts WHERE id = ? AND ' . bab_scope_sql($sup), [$id, bab_ws()]);
  if (!$a) throw new BabError(404, 'account_missing', 'Esa cuenta ya no existe.');
  return $a;
}
function bab_can(string $role, string $action): bool {
  if ($role === 'admin') return true;
  if ($role === 'editor') return $action !== 'accounts';
  return $action === 'read' || $action === 'redeem';
}
function bab_check_password(mixed $p): string {
  if (!is_string($p) || mb_strlen($p) < 10) throw new BabError(400, 'password_short', 'La contraseña necesita al menos 10 caracteres.');
  if (mb_strlen($p) > 200) throw new BabError(400, 'password_long', 'La contraseña es demasiado larga.');
  return $p;
}
/** Admins on the same side as $a: Abzu Studio's, or one workspace's. Each side keeps at least one. */
function bab_admins(PDO $pdo, array $a): int {
  return (int)($a['ws'] === null ? $pdo->query("SELECT COUNT(*) FROM accounts WHERE role = 'admin' AND ws IS NULL")->fetchColumn()
    : q($pdo, "SELECT COUNT(*) FROM accounts WHERE role = 'admin' AND ws = ?", [$a['ws']])->fetchColumn());
}

/** $ws: the account's workspace, or null for Abzu Studio's (every workspace). */
function bab_add_account(PDO $pdo, array $in, string $password, ?string $ws): array {
  $user = mb_strtolower(bab_clean($in['user'] ?? null, 32));
  $name = bab_clean($in['name'] ?? null, 80) ?: $user;
  $role = $in['role'] ?? null;
  if (!preg_match('/^[a-z0-9._-]{1,32}$/', $user)) throw new BabError(400, 'user', 'El usuario va en minúsculas, sin espacios, hasta 32 caracteres.');
  if (!in_array($role, BAB_ROLES, true)) throw new BabError(400, 'role', 'Ese rol no existe.');
  if (one($pdo, 'SELECT 1 FROM accounts WHERE user = ?', [$user])) throw new BabError(409, 'user_exists', 'Ya hay una cuenta con ese usuario.');
  $a = ['id' => bab_id(), 'user' => $user, 'name' => $name, 'role' => $role, 'stamp' => bab_id(), 'created_at' => bab_now(), 'locked_until' => null, 'ws' => $ws];
  q($pdo, 'INSERT INTO accounts (id, user, name, role, pass_hash, stamp, created_at, ws) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [$a['id'], $user, $name, $role, bab_hash($password), $a['stamp'], $a['created_at'], $ws]);
  return $a;
}
function bab_create_account(PDO $pdo, array $in, ?string $ws): array {
  $password = bab_temp_password();
  return bab_account_view(bab_add_account($pdo, $ws === null ? ['role' => 'admin'] + $in : $in, $password, $ws)) + ['password' => $password, 'super' => $ws === null];
}
/** Like Adê: nobody gives themselves a temporary password (that once locked the owner out). */
function bab_reset_account(PDO $pdo, string $meId, string $id, bool $sup): array {
  if ($meId === $id) throw new BabError(400, 'reset_self', 'No puedes darte una contraseña temporal a ti. Cámbiala en «Mi contraseña».');
  $a = bab_scoped_account($pdo, $id, $sup);
  $password = bab_temp_password();
  q($pdo, 'UPDATE accounts SET pass_hash = ?, fails = 0, locked_until = NULL, stamp = ? WHERE id = ?', [bab_hash($password), bab_id(), $id]);
  q($pdo, "DELETE FROM sessions WHERE kind = 'admin' AND ref_id = ?", [$id]);
  return bab_account_view(['locked_until' => null] + $a) + ['password' => $password];
}
function bab_change_own_password(PDO $pdo, string $meId, mixed $current, mixed $next): array {
  $a = one($pdo, 'SELECT * FROM accounts WHERE id = ?', [$meId]);
  if (!$a) throw new BabError(401, 'session', 'Tu sesión terminó. Entra otra vez.');
  if (!is_string($current) || !password_verify($current, $a['pass_hash'])) throw new BabError(400, 'password_wrong', 'La contraseña actual no es correcta.');
  $a['stamp'] = bab_id();
  q($pdo, 'UPDATE accounts SET pass_hash = ?, stamp = ? WHERE id = ?', [bab_hash(bab_check_password($next)), $a['stamp'], $meId]);
  q($pdo, "DELETE FROM sessions WHERE kind = 'admin' AND ref_id = ?", [$meId]);
  return $a;
}
function bab_update_account(PDO $pdo, string $meId, string $id, array $in, bool $sup): array {
  $a = bab_scoped_account($pdo, $id, $sup);
  if (array_key_exists('role', $in)) {
    $role = $in['role'];
    if (!in_array($role, BAB_ROLES, true)) throw new BabError(400, 'role', 'Ese rol no existe.');
    if ($a['role'] === 'admin' && $role !== 'admin' && bab_admins($pdo, $a) <= 1) throw new BabError(400, 'last_admin', 'Debe quedar al menos un admin.');
    if ($id === $meId && $role !== 'admin') throw new BabError(400, 'self_role', 'No puedes quitarte el rol de admin a ti.');
    $a['role'] = $role;
  }
  if (array_key_exists('name', $in) && ($n = bab_clean($in['name'], 80)) !== '') $a['name'] = $n;
  q($pdo, 'UPDATE accounts SET role = ?, name = ? WHERE id = ?', [$a['role'], $a['name'], $id]);
  return bab_account_view($a);
}
function bab_delete_account(PDO $pdo, string $meId, string $id, bool $sup): ?array {
  if ($id === $meId) throw new BabError(400, 'self_delete', 'No puedes borrar tu propia cuenta.');
  $a = bab_scoped_account($pdo, $id, $sup);
  if ($a['role'] === 'admin' && bab_admins($pdo, $a) <= 1) throw new BabError(400, 'last_admin', 'Debe quedar al menos un admin.');
  q($pdo, 'DELETE FROM accounts WHERE id = ?', [$id]);
  q($pdo, "DELETE FROM sessions WHERE kind = 'admin' AND ref_id = ?", [$id]);
  return null;
}
function bab_check_login(PDO $pdo, mixed $user, mixed $password): array {
  $a = one($pdo, 'SELECT * FROM accounts WHERE user = ? FOR UPDATE', [mb_strtolower(bab_clean($user, 32))]);
  if ($a && bab_locked($a['locked_until'])) throw new BabError(429, 'locked', 'Demasiados intentos. Espera unos minutos y vuelve a probar.');
  if (!$a || !is_string($password) || !password_verify($password, $a['pass_hash'])) {
    if ($a) {
      $fails = (int)$a['fails'] + 1;
      if ($fails >= BAB_MAX_FAILS) q($pdo, 'UPDATE accounts SET fails = 0, locked_until = ? WHERE id = ?', [bab_lock_until(), $a['id']]);
      else q($pdo, 'UPDATE accounts SET fails = ? WHERE id = ?', [$fails, $a['id']]);
    }
    bab_missed($pdo);
    return ['error' => new BabError(401, 'login_wrong', 'Usuario o contraseña incorrectos.')];
  }
  q($pdo, 'UPDATE accounts SET fails = 0, locked_until = NULL WHERE id = ?', [$a['id']]);
  if (password_needs_rehash($a['pass_hash'], defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_DEFAULT)) q($pdo, 'UPDATE accounts SET pass_hash = ? WHERE id = ?', [bab_hash($password), $a['id']]);
  return $a;
}

// ── sessions: a random id in an HttpOnly cookie; the table keeps only its hash ──
function bab_https(): bool {
  if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') return true;
  if (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https') return true;
  return str_contains($_SERVER['HTTP_CF_VISITOR'] ?? '', 'https');
}
function bab_cookie(string $name, string $value, int $days): void {
  setcookie($name, $value, ['expires' => $days ? time() + $days * 86400 : time() - 3600, 'path' => '/', 'secure' => bab_https(), 'httponly' => true, 'samesite' => 'Lax']);
}
/** kind admin: check = the account stamp (a new password ends old sessions). kind person: check = the link token.
 *  $label: the name a door got with «Preparar puerta» (its session lasts one night, not 30 days). */
function bab_new_session(PDO $pdo, string $cookie, string $kind, string $ref, string $check, ?string $label = null): void {
  $sid = b64url(random_bytes(24));
  $hours = $label === null ? BAB_SESSION_DAYS * 24 : BAB_PAIR_HOURS;
  q($pdo, 'INSERT INTO sessions (id, kind, ref_id, check_value, expires_at, label) VALUES (?, ?, ?, ?, UTC_TIMESTAMP() + INTERVAL ' . $hours . ' HOUR, ?)', [hash('sha256', $sid), $kind, $ref, $check, $label]);
  if (random_int(1, 20) === 1) $pdo->exec('DELETE FROM sessions WHERE expires_at < UTC_TIMESTAMP()');
  setcookie($cookie, $sid, ['expires' => time() + $hours * 3600, 'path' => '/', 'secure' => bab_https(), 'httponly' => true, 'samesite' => 'Lax']);
}

// ── «Preparar puerta» ──
function bab_create_pair(PDO $pdo, mixed $accountId, mixed $label, bool $sup): array {
  $a = one($pdo, 'SELECT id, user, role FROM accounts WHERE id = ? AND ' . bab_scope_sql($sup), [is_string($accountId) ? $accountId : '', bab_ws()]);
  if (!$a) throw new BabError(404, 'account_missing', 'Esa cuenta ya no existe.');
  if ($a['role'] !== 'puerta') throw new BabError(400, 'pair_role', 'Solo se prepara un teléfono con una cuenta de puerta.');
  $name = bab_clean($label, 40);
  if ($name === '') throw new BabError(400, 'pair_label', 'Ponle un nombre a esta puerta.');
  $code = bab_pick(4) . '-' . bab_pick(4);
  $pdo->exec('DELETE FROM pairs WHERE expires_at < UTC_TIMESTAMP()');
  q($pdo, 'INSERT INTO pairs (hash, account_id, label, expires_at) VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL 15 MINUTE)', [hash('sha256', $code), $a['id'], $name]);
  return ['code' => $code, 'label' => $name, 'expiresAt' => gmdate('Y-m-d\\TH:i:s.000\\Z', time() + 900), 'user' => $a['user']];
}
/** Uses a pairing code once: the account it opens and the door's name. */
function bab_use_pair(PDO $pdo, mixed $code): array {
  $c = strtoupper(bab_clean($code, 9));
  if (strlen($c) === 8) $c = substr($c, 0, 4) . '-' . substr($c, 4);
  $p = preg_match('/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/', $c) ? one($pdo, 'SELECT * FROM pairs WHERE hash = ? AND expires_at > UTC_TIMESTAMP() FOR UPDATE', [hash('sha256', $c)]) : null;
  if (!$p) { bab_missed($pdo); return ['error' => new BabError(403, 'pair_code', 'Ese código no vale o ya caducó. Pide otro en el admin.')]; }
  q($pdo, 'DELETE FROM pairs WHERE hash = ?', [$p['hash']]);
  $a = one($pdo, 'SELECT * FROM accounts WHERE id = ?', [$p['account_id']]);
  if (!$a || $a['role'] !== 'puerta') return ['error' => new BabError(403, 'pair_code', 'Ese código no vale o ya caducó. Pide otro en el admin.')];
  return ['account' => $a, 'label' => $p['label']];
}
/** The phones signed in as a door account; the admin can close any of them. */
function bab_devices(PDO $pdo): array {
  return array_map(fn($r) => ['id' => substr($r['id'], 0, 16), 'label' => (string)($r['label'] ?? ''), 'account' => $r['name'] ?: $r['user'], 'expiresAt' => bab_iso($r['expires_at'] . '.000')],
    q($pdo, "SELECT s.id, s.label, s.expires_at, a.name, a.user FROM sessions s JOIN accounts a ON a.id = s.ref_id
      WHERE s.kind = 'admin' AND a.role = 'puerta' AND a.ws = ? AND s.check_value = a.stamp AND s.expires_at > UTC_TIMESTAMP() ORDER BY s.expires_at", [bab_ws()])->fetchAll());
}
function bab_close_device(PDO $pdo, string $id): string {
  $s = one($pdo, "SELECT s.id, s.label FROM sessions s JOIN accounts a ON a.id = s.ref_id WHERE s.kind = 'admin' AND a.ws = ? AND LEFT(s.id, 16) = ?", [bab_ws(), $id]);
  if ($s) q($pdo, 'DELETE FROM sessions WHERE id = ?', [$s['id']]);
  return (string)($s['label'] ?? '') ?: '—';
}

// ── a copy of the base, for the backup cron and the admin's «Descargar copia» ──
/** Writes plain SQL (restore with `gunzip -c file | mysql base`). Sessions, attempts and pairing codes are not copied. */
function bab_dump(PDO $pdo, callable $write): int {
  $write("-- Bâb · copia de MySQL · " . gmdate('c') . "\nSET NAMES utf8mb4;\n");
  $rows = 0;
  foreach (['meta', 'workspaces', 'events', 'people', 'tickets', 'accounts', 'log', 'templates'] as $t) {
    $write("\nDELETE FROM `$t`;\n");
    $st = $pdo->query("SELECT * FROM `$t`");
    $batch = []; $cols = null;
    while ($r = $st->fetch()) {
      $cols ??= '(`' . implode('`, `', array_keys($r)) . '`)';
      $batch[] = '(' . implode(', ', array_map(fn($v) => $v === null ? 'NULL' : (is_int($v) ? (string)$v : $pdo->quote((string)$v)), $r)) . ')';
      $rows++;
      if (count($batch) === 200) { $write("INSERT INTO `$t` $cols VALUES\n" . implode(",\n", $batch) . ";\n"); $batch = []; }
    }
    if ($batch) $write("INSERT INTO `$t` $cols VALUES\n" . implode(",\n", $batch) . ";\n");
  }
  return $rows;
}
function bab_session(PDO $pdo, string $cookie, string $kind): ?array {
  $sid = $_COOKIE[$cookie] ?? '';
  if (!is_string($sid) || $sid === '') return null;
  return one($pdo, 'SELECT * FROM sessions WHERE id = ? AND kind = ? AND expires_at > UTC_TIMESTAMP()', [hash('sha256', $sid), $kind]);
}
function bab_end_session(PDO $pdo, string $cookie): void {
  $sid = $_COOKIE[$cookie] ?? '';
  if (is_string($sid) && $sid !== '') q($pdo, 'DELETE FROM sessions WHERE id = ?', [hash('sha256', $sid)]);
  bab_cookie($cookie, '', 0);
}

// ── a person shares or passes a ticket ──
function bab_own_ticket(PDO $pdo, string $personId, string $code): array {
  $t = one($pdo, 'SELECT * FROM tickets WHERE code = ? AND person_id = ? FOR UPDATE', [strtoupper($code), $personId]);
  if (!$t) throw new BabError(404, 'ticket_missing', 'No hay ningún ticket con ese código.');
  if ($t['voided_at'] !== null) throw new BabError(409, 'voided', 'Este ticket está anulado.');
  if ($t['redeemed_at'] !== null) throw new BabError(409, 'already_redeemed', 'Este ticket ya estaba canjeado.');
  return $t;
}
/** «Compartir» (a live link to this ticket only, which the holder can take back) or «Pasar» (a one-time link). */
function bab_ticket_link(PDO $pdo, string $personId, string $code, string $kind, bool $on): array {
  $t = bab_own_ticket($pdo, $personId, $code);
  $col = $kind === 'share' ? 'share_token' : 'pass_token';
  $tok = $on ? ($t[$col] ?? bab_token()) : null;
  q($pdo, "UPDATE tickets SET $col = ? WHERE code = ?", [$tok, $t['code']]);
  return ['token' => $tok, 'serial' => (int)$t['serial'], 'ws' => $t['ws']];
}
function bab_first(string $name): string { return explode(' ', $name)[0]; }
function bab_link_ticket(PDO $pdo, string $col, string $token, bool $lock = false): ?array {
  if (strlen($token) < 20) return null;
  return one($pdo, "SELECT t.*, p.name AS p_name, e.name AS ev_name, e.date AS ev_date, e.time AS ev_time, e.place AS ev_place FROM tickets t
    LEFT JOIN people p ON p.id = t.person_id LEFT JOIN events e ON e.id = t.event_id WHERE t.$col = ?" . ($lock ? ' FOR UPDATE' : ''), [$token]);
}
function bab_ev_of(array $t): array { return ['name' => $t['ev_name'] ?? '—', 'date' => $t['ev_date'] ?? '', 'time' => $t['ev_time'] ?? '', 'place' => $t['ev_place'] ?? '']; }
function bab_share_view(PDO $pdo, string $token): array {
  $t = bab_link_ticket($pdo, 'share_token', $token);
  if (!$t) throw new BabError(404, 'link_unknown', 'Este enlace no existe o ya no es válido.');
  return ['rev' => bab_rev($pdo), 'from' => bab_first((string)($t['p_name'] ?? '')), 'theme' => bab_theme_of($pdo, $t['ws']), 'ticket' => ['code' => $t['code'], 'serial' => (int)$t['serial'], 'bg' => $t['bg'], 'live' => (int)$t['live'] === 1,
    'redeemedAt' => bab_iso($t['redeemed_at']), 'voidedAt' => bab_iso($t['voided_at']), 'event' => bab_ev_of($t)]];
}
/** What the «Pasar» link shows before it is taken: who passes it and for which event, never the code. */
function bab_pass_view(PDO $pdo, string $token, ?string $viewerId): array {
  $t = bab_link_ticket($pdo, 'pass_token', $token);
  if (!$t) throw new BabError(404, 'link_unknown', 'Este enlace ya se usó o ya no es válido.');
  $v = $viewerId ? one($pdo, 'SELECT id, name FROM people WHERE id = ? AND ws = ?', [$viewerId, $t['ws']]) : null;
  return ['from' => bab_first((string)($t['p_name'] ?? '')), 'serial' => (int)$t['serial'], 'event' => bab_ev_of($t), 'mine' => $viewerId === $t['person_id'],
    'me' => $v && $v['id'] !== $t['person_id'] ? $v['name'] : null, 'theme' => bab_theme_of($pdo, $t['ws'])];
}
/** Takes a passed ticket: into the account already open on this phone ($into), or a new one with the name and PIN the person chooses. */
function bab_claim_pass(PDO $pdo, string $token, array $in, ?string $into): array {
  $t = bab_link_ticket($pdo, 'pass_token', $token, true);
  if (!$t) throw new BabError(404, 'link_unknown', 'Este enlace ya se usó o ya no es válido.');
  if ($t['voided_at'] !== null) throw new BabError(409, 'voided', 'Este ticket está anulado.');
  if ($t['redeemed_at'] !== null) throw new BabError(409, 'already_redeemed', 'Este ticket ya estaba canjeado.');
  $person = null;
  if ($into !== null) {
    $person = one($pdo, 'SELECT id, name, token FROM people WHERE id = ? AND ws = ?', [$into, $t['ws']]);
    if (!$person) throw new BabError(401, 'session', 'Tu sesión terminó. Abre tu enlace otra vez.');
    if ($person['id'] === $t['person_id']) throw new BabError(400, 'pass_self', 'Este ticket ya es tuyo. Envía el enlace a quien vaya.');
  } else {
    $name = bab_clean($in['name'] ?? null, 80);
    if (mb_strlen($name) < 2) throw new BabError(400, 'person_name', 'Escribe tu nombre.');
    if (one($pdo, 'SELECT 1 FROM people WHERE ws = ? AND LOWER(name) = LOWER(?)', [$t['ws'], $name])) throw new BabError(409, 'person_exists', 'Ya hay alguien con ese nombre. Añade tu apellido.');
    $pin = is_string($in['pin'] ?? null) ? $in['pin'] : '';
    if (!preg_match('/^\d{4}$/', $pin)) throw new BabError(400, 'pin_format', 'El PIN son 4 cifras.');
    if (preg_match('/^(\d)\1{3}$/', $pin) || in_array($pin, ['1234', '4321', '0123', '9876'], true)) throw new BabError(400, 'pin_easy', 'Ese PIN es muy fácil de adivinar. Elige otro.');
    $person = ['id' => bab_id(), 'name' => $name, 'token' => bab_token()];
    q($pdo, 'INSERT INTO people (id, name, token, pin_hash, created_at, ws) VALUES (?, ?, ?, ?, ?, ?)', [$person['id'], $name, $person['token'], bab_hash($pin), bab_now(), $t['ws']]);
  }
  q($pdo, 'UPDATE tickets SET person_id = ?, pass_token = NULL, share_token = NULL WHERE code = ?', [$person['id'], $t['code']]);
  return ['person' => $person, 'serial' => (int)$t['serial'], 'from' => (string)($t['p_name'] ?? ''), 'ws' => $t['ws']];
}
/** A client's own copy: its workspace only, as JSON, without PIN or password hashes. */
function bab_ws_export(PDO $pdo): array {
  $w = bab_find_ws($pdo, bab_ws());
  $all = fn(string $sql) => q($pdo, $sql, [bab_ws()])->fetchAll();
  return ['kind' => 'bab-backup', 'at' => gmdate('Y-m-d\\TH:i:s.000\\Z'), 'workspace' => bab_ws_row($w),
    'events' => array_map('bab_event_row', $all('SELECT * FROM events WHERE ws = ? ORDER BY created_at, id')),
    'people' => array_map(fn($p) => ['id' => $p['id'], 'name' => $p['name'], 'token' => $p['token'], 'createdAt' => bab_iso($p['created_at'])], $all('SELECT * FROM people WHERE ws = ? ORDER BY created_at, id')),
    'tickets' => array_map('bab_ticket_row', $all('SELECT * FROM tickets WHERE ws = ? ORDER BY serial')),
    'templates' => array_map('bab_tpl_row', $all('SELECT * FROM templates WHERE ws = ? ORDER BY created_at, id')),
    'accounts' => array_map('bab_account_view', $all('SELECT * FROM accounts WHERE ws = ? ORDER BY created_at, id')),
    'log' => array_map(fn($r) => ['at' => bab_iso($r['at']), 'who' => $r['who'], 'action' => $r['action'], 'detail' => $r['detail']], $all('SELECT * FROM log WHERE ws = ? ORDER BY id'))];
}

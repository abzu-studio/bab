<?php
// Bâb's API on the PHP host: the same routes and answers as the local server (src/server/main.ts).
// .htaccess sends every /api/... here; the rules live in bab.php.

declare(strict_types=1);
require __DIR__ . '/bab.php';
require __DIR__ . '/wallet.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function reply(int $status, mixed $body): never {
  http_response_code($status);
  echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}
function body(): array {
  $raw = file_get_contents('php://input', false, null, 0, 100_001);
  if ($raw === false || $raw === '') return [];
  if (strlen($raw) > 100_000) throw new BabError(413, 'too_big', 'Petición demasiado grande.');
  $b = json_decode($raw, true);
  if (!is_array($b)) throw new BabError(400, 'json', 'Petición mal formada.');
  return $b;
}

/** Setup is only open with the one-time code in bab-data/setup.code (install.php writes it). */
function setup_code_file(): string { return bab_data_dir() . '/setup.code'; }

function route(PDO $pdo, string $method, string $path): never {
  if ($method !== 'GET' && ($_SERVER['HTTP_X_BAB'] ?? '') !== '1') throw new BabError(403, 'csrf', 'Petición no permitida.');
  $m = fn(string $re) => preg_match($re, $path, $g) ? $g : null;
  $since = isset($_GET['rev']) ? (int)$_GET['rev'] : -1;
  bab_upgrade($pdo); // an older base gets its new columns once; after that it is one small read
  // the outage alert asks this every few minutes: it answers only when the database does
  if ($path === '/api/health' && $method === 'GET') { $pdo->query('SELECT 1'); reply(200, ['ok' => true]); }

  // ── person ──
  if (($g = $m('#^/api/p/link/([\w-]+)$#')) && $method === 'GET') {
    $p = one($pdo, 'SELECT id, name, token FROM people WHERE token = ?', [$g[1]]);
    if (!$p) throw new BabError(404, 'link_unknown', 'Este enlace no existe o ya no es válido.');
    $s = bab_session($pdo, 'bab_p', 'person');
    reply(200, ['first' => explode(' ', $p['name'])[0], 'signedIn' => $s !== null && $s['ref_id'] === $p['id'] && hash_equals($p['token'], $s['check_value'])]);
  }
  if (($g = $m('#^/api/p/link/([\w-]+)/login$#')) && $method === 'POST') {
    bab_guard($pdo);
    $pin = body()['pin'] ?? null;
    $r = bab_write($pdo, fn($pdo) => bab_check_pin($pdo, $g[1], $pin));
    if (isset($r['error'])) throw $r['error'];
    bab_new_session($pdo, 'bab_p', 'person', $r['id'], $r['token']);
    reply(200, ['ok' => true]);
  }
  if ($path === '/api/p/me' && $method === 'GET') {
    $s = bab_session($pdo, 'bab_p', 'person');
    if (!$s) throw new BabError(401, 'session', 'Abre tu enlace para entrar.');
    $p = one($pdo, 'SELECT token FROM people WHERE id = ?', [$s['ref_id']]);
    if (!$p || !hash_equals($p['token'], $s['check_value'])) throw new BabError(401, 'session', 'Tu enlace cambió. Pide el nuevo.');
    $rev = bab_rev($pdo);
    if ($since === $rev) reply(200, ['same' => true, 'rev' => $rev]);
    reply(200, bab_person_view($pdo, $s['ref_id']) + ['wallet' => bab_wallet_on()]);
  }
  // the person signed in on this phone (or null)
  $person = function () use ($pdo): ?array {
    $s = bab_session($pdo, 'bab_p', 'person');
    $p = $s ? one($pdo, 'SELECT id, name, token, ws FROM people WHERE id = ?', [$s['ref_id']]) : null;
    return $p && hash_equals($p['token'], $s['check_value']) ? $p : null;
  };
  // Apple Wallet: one of this person's tickets as a signed .pkpass (a plain GET, so Safari hands it to Wallet)
  if (($g = $m('#^/api/p/tickets/([\w-]+)/wallet$#')) && $method === 'GET') {
    $p = $person();
    if (!$p) throw new BabError(401, 'session', 'Abre tu enlace para entrar.');
    bab_wallet_send($pdo, $p, $g[1]);
  }
  // «Compartir» / «Pasar»: the holder makes (or takes back) a link for one of their tickets
  if (($g = $m('#^/api/p/tickets/([\w-]+)/(share|pass)$#')) && $method === 'POST') {
    $p = $person();
    if (!$p) throw new BabError(401, 'session', 'Abre tu enlace para entrar.');
    $on = (body()['on'] ?? true) !== false; $kind = $g[2];
    $r = bab_write($pdo, function ($pdo) use ($p, $g, $kind, $on) {
      $r = bab_ticket_link($pdo, $p['id'], $g[1], $kind, $on);
      $GLOBALS['bab_ws'] = $r['ws'];
      bab_log($pdo, $p['name'], $kind . ($on ? '' : '_off'), bab_n4($r['serial']));
      return $r;
    });
    reply(200, ['token' => $r['token']]);
  }
  // a shared ticket: only that ticket, live, no PIN (the link is the secret, and the holder can take it back)
  if (($g = $m('#^/api/s/([\w-]+)$#')) && $method === 'GET') {
    $v = bab_share_view($pdo, $g[1]);
    reply(200, $since === $v['rev'] ? ['same' => true, 'rev' => $v['rev']] : $v);
  }
  // a passed ticket, before it is taken
  if (($g = $m('#^/api/r/([\w-]+)$#')) && $method === 'GET') reply(200, bab_pass_view($pdo, $g[1], $person()['id'] ?? null));
  if (($g = $m('#^/api/r/([\w-]+)/claim$#')) && $method === 'POST') {
    bab_guard($pdo);
    $b = body();
    $into = ($b['mine'] ?? false) === true ? ($person()['id'] ?? null) : null;
    if (($b['mine'] ?? false) === true && $into === null) throw new BabError(401, 'session', 'Tu sesión terminó. Abre tu enlace otra vez.');
    $r = bab_write($pdo, function ($pdo) use ($g, $b, $into) {
      $r = bab_claim_pass($pdo, $g[1], $b, $into);
      $GLOBALS['bab_ws'] = $r['ws'];
      bab_log($pdo, $r['person']['name'], 'pass_take', bab_n4($r['serial']) . ' · ' . $r['from'] . ' → ' . $r['person']['name']);
      return $r;
    });
    bab_new_session($pdo, 'bab_p', 'person', $r['person']['id'], $r['person']['token']);
    reply(200, ['token' => $r['person']['token'], 'name' => $r['person']['name']]);
  }
  if ($path === '/api/p/logout' && $method === 'POST') { bab_end_session($pdo, 'bab_p'); reply(200, ['ok' => true]); }

  // ── admin side: accounts ──
  $door = '';
  $me = function () use ($pdo, &$door): ?array {
    $s = bab_session($pdo, 'bab_admin', 'admin');
    if (!$s) return null;
    $a = one($pdo, 'SELECT * FROM accounts WHERE id = ?', [$s['ref_id']]);
    if (!$a || !hash_equals($a['stamp'], $s['check_value'])) return null;
    $door = (string)($s['label'] ?? '');
    return $a;
  };
  $noAccounts = fn() => !one($pdo, 'SELECT 1 FROM accounts LIMIT 1');
  if ($path === '/api/admin/session' && $method === 'GET') {
    $a = $me();
    reply(200, ['setup' => $noAccounts(), 'code' => true, 'me' => $a ? bab_me_view($a, $door) : null]);
  }
  if ($path === '/api/admin/setup' && $method === 'POST') {
    bab_guard($pdo);
    $b = body();
    $f = setup_code_file();
    $code = is_file($f) ? trim((string)file_get_contents($f)) : '';
    if ($code === '' || !is_string($b['code'] ?? null) || !hash_equals($code, strtoupper(trim($b['code'])))) {
      bab_missed($pdo);
      throw new BabError(403, 'setup_code', 'El código de instalación no es correcto.');
    }
    $a = bab_write($pdo, function ($pdo) use ($b) {
      if (one($pdo, 'SELECT 1 FROM accounts LIMIT 1 FOR UPDATE')) throw new BabError(409, 'setup_done', 'La web ya tiene cuentas. Entra con la tuya.');
      return bab_add_account($pdo, ['role' => 'admin'] + $b, bab_check_password($b['password'] ?? null), null);
    });
    @unlink($f); // one use only
    bab_new_session($pdo, 'bab_admin', 'admin', $a['id'], $a['stamp']);
    reply(200, ['me' => bab_me_view($a)]);
  }
  if ($path === '/api/admin/login' && $method === 'POST') {
    bab_guard($pdo);
    $b = body();
    $r = bab_write($pdo, fn($pdo) => bab_check_login($pdo, $b['user'] ?? null, $b['password'] ?? null));
    if (isset($r['error'])) { usleep(400_000); throw $r['error']; }
    bab_new_session($pdo, 'bab_admin', 'admin', $r['id'], $r['stamp']);
    reply(200, ['me' => bab_me_view($r)]);
  }
  // «Preparar puerta»: the phone opens /panel#par=CODE and signs in as that door, for one night
  if ($path === '/api/admin/pair/use' && $method === 'POST') {
    bab_guard($pdo);
    $code = body()['code'] ?? null;
    $r = bab_write($pdo, fn($pdo) => bab_use_pair($pdo, $code));
    if (isset($r['error'])) throw $r['error'];
    bab_new_session($pdo, 'bab_admin', 'admin', $r['account']['id'], $r['account']['stamp'], $r['label']);
    reply(200, ['me' => bab_me_view($r['account'], $r['label'])]);
  }
  if ($path === '/api/admin/logout' && $method === 'POST') { bab_end_session($pdo, 'bab_admin'); reply(200, ['ok' => true]); }
  if (!str_starts_with($path, '/api/admin/')) throw new BabError(404, 'route', 'Ruta desconocida.');

  $acct = $me();
  if (!$acct) throw new BabError(401, 'admin', 'Entra con tu cuenta.');
  // the workspace this request works in: the account's own, or the one Abzu Studio picked
  $sup = bab_is_super($acct);
  $picked = $_SERVER['HTTP_X_BAB_WS'] ?? '';
  $GLOBALS['bab_ws'] = $sup ? (is_string($picked) && $picked !== '' && one($pdo, 'SELECT 1 FROM workspaces WHERE id = ?', [$picked]) ? $picked : BAB_WS_MAIN) : $acct['ws'];
  $wsNow = bab_find_ws($pdo, bab_ws());
  $need = function (string $action) use ($acct, $sup, $wsNow) {
    if (!bab_can($acct['role'], $action)) throw new BabError(403, 'role', 'Tu cuenta no puede hacer esto.');
    // a closed workspace (paused or past its date): its admins and editors look, its doors keep letting people in
    if (($action === 'edit' || $action === 'accounts') && !$sup && !bab_ws_open($wsNow)) throw bab_ws_closed_error($wsNow);
  };
  $superOnly = function () use ($sup) { if (!$sup) throw new BabError(403, 'role', 'Tu cuenta no puede hacer esto.'); };
  $who = $acct['name'] ?: $acct['user'];
  $by = $door !== '' ? $door : $who; // a prepared door signs with its own name (Puerta norte)
  /** One change and, when $log says what it did, one line in the change log, in the same transaction. */
  $done = fn(callable $fn, ?callable $log = null) => reply(200, ['result' => bab_write($pdo, function ($pdo) use ($fn, $log, $who) {
    $r = $fn($pdo);
    if ($log && ($l = $log($r, $pdo))) bab_log($pdo, $who, $l[0], $l[1]);
    return $r;
  }), 'rev' => bab_rev($pdo)]);

  if ($path === '/api/admin/state' && $method === 'GET') {
    $rev = bab_rev($pdo);
    if ($since === $rev) reply(200, ['same' => true, 'rev' => $rev]);
    // the door gets only what it needs to let people in: no receipts, backgrounds, links or accounts
    if (!bab_can($acct['role'], 'edit')) reply(200, bab_door_view($pdo) + ['me' => bab_me_view($acct, $door), 'accounts' => [], 'ws' => ['id' => $wsNow['id'], 'name' => $wsNow['name']]]);
    $admin = bab_can($acct['role'], 'accounts');
    $accounts = $admin ? array_map(fn($a) => bab_account_view($a) + ['super' => bab_is_super($a)], bab_scope_accounts($pdo, $sup)) : [];
    $exported = (int)($pdo->query("SELECT v FROM meta WHERE k = 'exported'")->fetchColumn() ?: 0);
    $w = bab_ws_row($wsNow);
    reply(200, bab_admin_view($pdo) + ['me' => bab_me_view($acct), 'ws' => ['id' => $w['id'], 'name' => $w['name'], 'until' => $w['until'], 'paused' => $w['paused'], 'open' => bab_ws_open($wsNow), 'maxEvents' => $w['maxEvents'], 'maxTickets' => $w['maxTickets'], 'bgs' => bab_bgs_of($wsNow), 'bg' => bab_bg_of($wsNow), 'live' => bab_live_of($wsNow), 'theme' => $wsNow['theme'] ?? null],
      'templates' => bab_templates($pdo), 'accounts' => $accounts, 'devices' => $admin ? bab_devices($pdo) : []]
      + ($sup ? ['exportedAt' => $exported ? gmdate('Y-m-d\\TH:i:s.000\\Z', $exported) : null, 'workspaces' => bab_ws_list($pdo)] : []));
  }
  if ($path === '/api/admin/password' && $method === 'POST') {
    $b = body();
    $a = bab_write($pdo, fn($pdo) => bab_change_own_password($pdo, $acct['id'], $b['current'] ?? null, $b['next'] ?? null));
    bab_new_session($pdo, 'bab_admin', 'admin', $a['id'], $a['stamp']);
    reply(200, ['ok' => true]);
  }
  // ── workspaces: Abzu Studio's clients (only Abzu Studio's accounts) ──
  if ($path === '/api/admin/workspaces' && $method === 'POST') {
    $superOnly();
    $b = body();
    $adm = is_array($b['admin'] ?? null) ? $b['admin'] : null;
    $r = bab_write($pdo, function ($pdo) use ($b, $adm, $who) {
      $w = bab_create_ws($pdo, $b);
      $GLOBALS['bab_ws'] = $w['id'];
      $first = $adm ? bab_create_account($pdo, ['role' => 'admin'] + $adm, $w['id']) : null;
      bab_log($pdo, $who, 'ws_new', $w['name']);
      return ['ws' => $w, 'admin' => $first ? array_diff_key($first, ['super' => 1]) : null];
    });
    reply(200, ['result' => $r, 'rev' => bab_rev($pdo)]);
  }
  if ($g = $m('#^/api/admin/workspaces/([\w-]+)$#')) {
    $superOnly();
    if ($method === 'PATCH') { $b = body(); reply(200, ['result' => bab_write($pdo, fn($pdo) => bab_update_ws($pdo, $g[1], $b)), 'rev' => bab_rev($pdo)]); }
    if ($method === 'DELETE') reply(200, ['result' => bab_write($pdo, fn($pdo) => bab_delete_ws($pdo, $g[1])), 'rev' => bab_rev($pdo)]);
  }
  // ── messages: this workspace's templates ──
  if ($path === '/api/admin/templates' && $method === 'POST') { $need('edit'); $b = body(); $done(fn($pdo) => bab_create_tpl($pdo, $b), fn($r) => ['tpl_new', $r['name']]); }
  if ($g = $m('#^/api/admin/templates/([\w-]+)$#')) {
    $need('edit');
    if ($method === 'PATCH') { $b = body(); $done(fn($pdo) => bab_update_tpl($pdo, $g[1], $b), fn($r) => ['tpl_edit', $r['name']]); }
    if ($method === 'DELETE') { $n = one($pdo, 'SELECT name FROM templates WHERE id = ? AND ws = ?', [$g[1], bab_ws()])['name'] ?? ''; $done(fn($pdo) => bab_delete_tpl($pdo, $g[1]), fn() => ['tpl_delete', $n]); }
  }
  if (($g = $m('#^/api/admin/tickets/([\w-]+)/redeem$#')) && $method === 'POST') { $need('redeem'); $done(fn($pdo) => bab_redeem($pdo, $g[1], $by)); }
  // what a door let in without the server: tickets another door got first also go in the log, so the admin sees them
  if ($path === '/api/admin/redeem-sync' && $method === 'POST') {
    $need('redeem'); $items = body()['items'] ?? null;
    $done(fn($pdo) => bab_redeem_sync($pdo, $items, $by), function ($r, $pdo) {
      $c = array_values(array_filter($r, fn($x) => $x['r'] !== 'done'));
      return $c ? ['clash', implode(' / ', array_map(fn($x) => bab_ticket_line($pdo, $x['code']) . ' · ' . ($x['r'] === 'taken' ? ($x['redeemedBy'] ?? '') : $x['r']), $c))] : null;
    });
  }
  if ($path === '/api/admin/redeem-many' && $method === 'POST') { $need('redeem'); $codes = body()['codes'] ?? null; $done(fn($pdo) => bab_redeem_many($pdo, $codes, $by)); }
  if (($g = $m('#^/api/admin/tickets/([\w-]+)/unredeem$#')) && $method === 'POST') { $need('redeem'); $done(fn($pdo) => bab_unredeem($pdo, $g[1]), fn($r, $pdo) => ['unredeem', bab_ticket_line($pdo, $r['code'])]); }

  if ($path === '/api/admin/pair' && $method === 'POST') {
    $need('accounts'); $b = body();
    $done(fn($pdo) => bab_create_pair($pdo, $b['accountId'] ?? null, $b['label'] ?? null, $sup), fn($r) => ['pair', $r['label'] . ' · ' . $r['user']]);
  }
  if (($g = $m('#^/api/admin/devices/([\w-]+)$#')) && $method === 'DELETE') { $need('accounts'); $done(fn($pdo) => bab_close_device($pdo, $g[1]), fn($r) => ['device_out', $r]); }
  if ($path === '/api/admin/log' && $method === 'GET') { if (!bab_can($acct['role'], 'accounts')) throw new BabError(403, 'role', 'Tu cuenta no puede hacer esto.'); reply(200, ['log' => bab_log_view($pdo)]); }
  // the whole base as SQL, for a copy kept off the server
  if ($path === '/api/admin/export' && $method === 'GET') {
    if (!bab_can($acct['role'], 'accounts')) throw new BabError(403, 'role', 'Tu cuenta no puede hacer esto.');
    // a client copies only its own workspace
    if (!$sup) {
      header('Content-Disposition: attachment; filename="bab-' . gmdate('Y-m-d') . '.json"');
      reply(200, bab_ws_export($pdo));
    }
    q($pdo, "INSERT INTO meta (k, v) VALUES ('exported', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [time()]);
    $pdo->exec("UPDATE meta SET v = v + 1 WHERE k = 'rev'");
    header('Content-Type: application/gzip');
    header('Content-Disposition: attachment; filename="bab-mysql-' . gmdate('Y-m-d') . '.sql.gz"');
    $sql = '';
    bab_dump($pdo, function (string $s) use (&$sql) { $sql .= $s; });
    echo gzencode($sql, 6);
    exit;
  }

  if (str_starts_with($path, '/api/admin/accounts')) {
    $need('accounts');
    if ($path === '/api/admin/accounts' && $method === 'POST') {
      $b = body();
      // only Abzu Studio makes accounts that see every workspace
      if (($b['super'] ?? false) === true) $superOnly();
      $done(fn($pdo) => bab_create_account($pdo, $b, ($b['super'] ?? false) === true ? null : bab_ws()), fn($r) => ['account_new', $r['user'] . ' · ' . ($r['super'] ? 'Abzu Studio' : $r['role'])]);
    }
    if (($g = $m('#^/api/admin/accounts/([\w-]+)/reset$#')) && $method === 'POST') $done(fn($pdo) => bab_reset_account($pdo, $acct['id'], $g[1], $sup), fn($r) => ['account_reset', $r['user']]);
    if ($g = $m('#^/api/admin/accounts/([\w-]+)$#')) {
      if ($method === 'PATCH') { $b = body(); $done(fn($pdo) => bab_update_account($pdo, $acct['id'], $g[1], $b, $sup), fn($r) => ['account_edit', $r['user'] . ' · ' . $r['role']]); }
      if ($method === 'DELETE') { $u = one($pdo, 'SELECT user FROM accounts WHERE id = ?', [$g[1]])['user'] ?? ''; $done(fn($pdo) => bab_delete_account($pdo, $acct['id'], $g[1], $sup), fn() => ['account_delete', $u]); }
    }
    throw new BabError(404, 'route', 'Ruta desconocida.');
  }

  $need('edit');
  $evLine = fn(?array $e) => $e ? $e['name'] . ' · ' . $e['date'] . ' ' . $e['time'] : '';
  // the contract's caps bind the client; Abzu Studio can go past them
  $cap = function (PDO $pdo, int $events, int $tickets) use ($sup) { if (!$sup) bab_ws_caps($pdo, bab_find_ws($pdo, bab_ws()), $events, $tickets); };
  if ($path === '/api/admin/events' && $method === 'POST') { $b = body(); $done(function ($pdo) use ($b, $cap) { $cap($pdo, 1, 0); return bab_create_event($pdo, $b); }, fn($r) => ['event_new', $evLine($r)]); }
  if ($g = $m('#^/api/admin/events/([\w-]+)$#')) {
    $was = $evLine(one($pdo, 'SELECT name, date, time FROM events WHERE id = ? AND ws = ?', [$g[1], bab_ws()]));
    if ($method === 'PATCH') { $b = body(); $done(fn($pdo) => bab_update_event($pdo, $g[1], $b), fn($r) => ['event_edit', $was === $evLine($r) ? $was : "$was → " . $evLine($r)]); }
    if ($method === 'DELETE') $done(fn($pdo) => bab_delete_event($pdo, $g[1]), fn() => ['event_delete', $was]);
  }
  $personName = fn(string $id) => one($pdo, 'SELECT name FROM people WHERE id = ?', [$id])['name'] ?? '';
  if ($path === '/api/admin/people' && $method === 'POST') { $b = body(); $done(fn($pdo) => bab_create_person($pdo, $b), fn($r) => ['person_new', $personName($r['id'])]); }
  if (($g = $m('#^/api/admin/people/([\w-]+)/reset$#')) && $method === 'POST') { $link = !empty(body()['link']); $done(fn($pdo) => bab_reset_access($pdo, $g[1], $link), fn($r) => [$link ? 'person_link' : 'person_pin', $personName($r['id'])]); }
  if (($g = $m('#^/api/admin/people/([\w-]+)$#')) && $method === 'DELETE') { $n = $personName($g[1]); $done(fn($pdo) => bab_delete_person($pdo, $g[1]), fn() => ['person_delete', $n]); }
  if ($path === '/api/admin/issue' && $method === 'POST') {
    $b = body();
    $n = $b['count'] ?? 1;
    $n = max(1, is_int($n) || (is_string($n) && ctype_digit($n)) ? (int)$n : 1);
    $done(function ($pdo) use ($b, $cap, $n) { $cap($pdo, 0, $n); return bab_issue($pdo, $b); }, function ($r, $pdo) use ($personName) {
      if (!$r) return null;
      $ev = one($pdo, 'SELECT name FROM events WHERE id = ?', [$r[0]['eventId']])['name'] ?? '';
      $range = bab_n4($r[0]['serial']) . (count($r) > 1 ? '–' . str_pad((string)$r[count($r) - 1]['serial'], 4, '0', STR_PAD_LEFT) : '');
      return ['issue', count($r) . ' · ' . $personName($r[0]['personId']) . " · $ev · " . $r[0]['receipt'] . " · $range"];
    });
  }
  if (($g = $m('#^/api/admin/tickets/([\w-]+)/void$#')) && $method === 'POST') {
    $on = (body()['on'] ?? true) !== false;
    $done(fn($pdo) => bab_void_ticket($pdo, $g[1], $on), fn($r, $pdo) => [$r['voidedAt'] ? 'void' : 'unvoid', bab_ticket_line($pdo, $r['code'])]);
  }
  if ($g = $m('#^/api/admin/tickets/([\w-]+)$#')) {
    if ($method === 'PATCH') {
      $b = body();
      $t0 = one($pdo, 'SELECT * FROM tickets WHERE code = ? AND ws = ?', [strtoupper($g[1]), bab_ws()]);
      $done(fn($pdo) => bab_update_ticket($pdo, $g[1], $b), function ($r, $pdo) use ($t0, $b, $personName) {
        if (!$t0) return null;
        $ch = [];
        if (array_key_exists('personId', $b) && $t0['person_id'] !== $r['personId']) $ch[] = $personName($t0['person_id']) . ' → ' . $personName($r['personId']);
        $evn = fn($id) => one($pdo, 'SELECT name FROM events WHERE id = ?', [$id])['name'] ?? '';
        if (array_key_exists('eventId', $b) && $t0['event_id'] !== $r['eventId']) $ch[] = $evn($t0['event_id']) . ' → ' . $evn($r['eventId']);
        if (array_key_exists('bg', $b) && $t0['bg'] !== $r['bg']) $ch[] = $t0['bg'] . ' → ' . $r['bg'];
        if (array_key_exists('live', $b) && ((int)$t0['live'] === 1) !== $r['live']) $ch[] = $r['live'] ? 'escena viva' : 'escena quieta';
        return $ch ? ['move', bab_n4($r['serial']) . ' · ' . implode(' · ', $ch)] : null;
      });
    }
    if ($method === 'DELETE') { $line = bab_ticket_line($pdo, $g[1]); $done(fn($pdo) => bab_delete_ticket($pdo, $g[1]), fn() => ['delete', $line]); }
  }
  throw new BabError(404, 'route', 'Ruta desconocida.');
}

try {
  $path = rawurldecode((string)parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH));
  route(bab_pdo(), $_SERVER['REQUEST_METHOD'] ?? 'GET', $path);
} catch (BabError $e) {
  reply($e->status, $e->extra + ['error' => $e->codeName, 'message' => $e->getMessage()]);
} catch (Throwable $e) {
  error_log('bab: ' . $e);
  reply(500, ['error' => 'server', 'message' => 'Algo falló en el servidor. Vuelve a intentarlo.']);
}

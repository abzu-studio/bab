<?php
// Apple Wallet on the PHP host: the twin of src/core/wallet.ts + pkpass() in src/server/main.ts. Same pass.json.
// The Pass Type ID certificate lives in bab-data/wallet (never in the repo, never under the web root):
//   wallet.php  → ['passTypeId' => 'pass.com.abzustudio.bab', 'teamId' => 'ABCDE12345', 'password' => '…']
//   pass.p12    (the certificate with its key, as exported from Keychain)  or  pass.pem + pass.key
//   wwdr.cer or wwdr.pem (Apple's WWDR intermediate)
// Without them the button is not offered and the route answers 404 wallet_off.

declare(strict_types=1);

function bab_wallet_dir(): string { return getenv('BAB_WALLET') ?: bab_data_dir() . '/wallet'; }

/** The configuration with the certificate and key already read, or null when Wallet is not set up. */
function bab_wallet_conf(): ?array {
  static $c = false;
  if ($c !== false) return $c;
  $c = null;
  $d = bab_wallet_dir();
  if (!is_file("$d/wallet.php")) return null;
  $w = require "$d/wallet.php";
  if (!is_array($w) || !is_string($w['passTypeId'] ?? null) || !is_string($w['teamId'] ?? null)) return null;
  $pw = (string)($w['password'] ?? '');
  if (is_file("$d/pass.p12")) {
    if (!openssl_pkcs12_read((string)file_get_contents("$d/pass.p12"), $p12, $pw)) return null;
    $cert = $p12['cert']; $key = $p12['pkey'];
  } elseif (is_file("$d/pass.pem") && is_file("$d/pass.key")) {
    $cert = (string)file_get_contents("$d/pass.pem"); $key = [(string)file_get_contents("$d/pass.key"), $pw];
  } else return null;
  $wwdr = is_file("$d/wwdr.pem") ? (string)file_get_contents("$d/wwdr.pem") : (is_file("$d/wwdr.cer") ? (string)file_get_contents("$d/wwdr.cer") : '');
  if ($wwdr === '') return null;
  if (!str_contains($wwdr, '-----BEGIN')) $wwdr = "-----BEGIN CERTIFICATE-----\n" . chunk_split(base64_encode($wwdr), 64, "\n") . "-----END CERTIFICATE-----\n";
  return $c = $w + ['cert' => $cert, 'key' => $key, 'wwdr' => $wwdr];
}
function bab_wallet_on(): bool { try { return bab_wallet_conf() !== null; } catch (Throwable) { return false; } }

/** The look of the pass: Bâb's black screen with gold, or a client's own identity (its identity.json «wallet»). */
function bab_wallet_look(string $bg): array {
  foreach (bab_identities() as $i) if ($i['id'] === $bg && is_array($i['wallet'] ?? null)) return $i['wallet'] + ['art' => $bg];
  return ['bg' => 'rgb(20,20,21)', 'fg' => 'rgb(242,242,240)', 'label' => 'rgb(242,169,0)', 'art' => 'bab'];
}
const BAB_WALLET_STRINGS = [
  'es' => ['NO' => 'Nº', 'EVENT' => 'EVENTO', 'DATE' => 'FECHA', 'PLACE' => 'LUGAR', 'NAME' => 'NOMBRE', 'STATE' => 'ESTADO', 'REDEEMED' => 'CANJEADO', 'VOIDED' => 'ANULADO', 'CODE' => 'CÓDIGO', 'FROM' => 'EMITIDO POR', 'DOOR' => 'En la puerta, enseña el QR. Cada ticket entra una vez.', 'MORE' => 'TU TICKET'],
  'en' => ['NO' => 'No.', 'EVENT' => 'EVENT', 'DATE' => 'DATE', 'PLACE' => 'PLACE', 'NAME' => 'NAME', 'STATE' => 'STATUS', 'REDEEMED' => 'REDEEMED', 'VOIDED' => 'VOID', 'CODE' => 'CODE', 'FROM' => 'ISSUED BY', 'DOOR' => 'Show the QR at the door. Each ticket gets in once.', 'MORE' => 'YOUR TICKET'],
];
function bab_wallet_strings(string $lang): string {
  $o = '';
  foreach (BAB_WALLET_STRINGS[$lang] as $k => $v) $o .= '"' . $k . '" = "' . str_replace(['\\', '"'], ['\\\\', '\\"'], $v) . "\";\n";
  return $o;
}

/** pass.json for one ticket. $t: code, serial, bg, redeemedAt, voidedAt, person, org, event[name, date, time, place]. */
function bab_wallet_pass(array $c, array $t, string $base): array {
  $look = bab_wallet_look((string)$t['bg']);
  $off = (string)($c['utcOffset'] ?? '-04:00');
  $e = $t['event']; $w = null;
  if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $e['date'])) {
    $tm = preg_match('/^\d{2}:\d{2}$/', $e['time']) ? $e['time'] : '00:00';
    $next = (new DateTimeImmutable($e['date'] . 'T00:00:00Z'))->modify('+1 day')->format('Y-m-d');
    $w = ['start' => "{$e['date']}T{$tm}:00{$off}", 'end' => "{$next}T06:00:00{$off}"];
  }
  $state = $t['voidedAt'] ? 'VOIDED' : ($t['redeemedAt'] ? 'REDEEMED' : null);
  $n4 = str_pad((string)$t['serial'], 4, '0', STR_PAD_LEFT);
  $bar = ['format' => 'PKBarcodeFormatQR', 'message' => $t['code'], 'messageEncoding' => 'iso-8859-1', 'altText' => $t['code']];
  $p = [
    'formatVersion' => 1, 'passTypeIdentifier' => $c['passTypeId'], 'teamIdentifier' => $c['teamId'], 'serialNumber' => $t['code'],
    'organizationName' => $t['org'], 'description' => "{$e['name']} · Nº $n4", 'logoText' => $t['org'],
    'foregroundColor' => $look['fg'], 'backgroundColor' => $look['bg'], 'labelColor' => $look['label'], 'sharingProhibited' => true,
  ];
  if ($w) $p += ['relevantDate' => $w['start'], 'expirationDate' => $w['end']];
  if ($state) $p['voided'] = true;
  $p['barcodes'] = [$bar]; $p['barcode'] = $bar;
  $p['semantics'] = ['eventName' => $e['name']] + ($w ? ['eventStartDate' => $w['start']] : []) + ($e['place'] !== '' ? ['venueName' => $e['place']] : []);
  $p['eventTicket'] = [
    'headerFields' => [['key' => 'serial', 'label' => 'NO', 'value' => $n4]],
    'primaryFields' => [['key' => 'event', 'label' => 'EVENT', 'value' => $e['name']]],
    'secondaryFields' => array_merge(
      [$w ? ['key' => 'date', 'label' => 'DATE', 'value' => $w['start'], 'dateStyle' => 'PKDateStyleMedium', 'timeStyle' => 'PKDateStyleShort', 'ignoresTimeZone' => true] : ['key' => 'date', 'label' => 'DATE', 'value' => '—']],
      $e['place'] !== '' ? [['key' => 'place', 'label' => 'PLACE', 'value' => $e['place']]] : []),
    'auxiliaryFields' => array_merge([['key' => 'name', 'label' => 'NAME', 'value' => $t['person']]], $state ? [['key' => 'state', 'label' => 'STATE', 'value' => $state]] : []),
    'backFields' => [
      ['key' => 'door', 'label' => 'MORE', 'value' => 'DOOR'],
      ['key' => 'code', 'label' => 'CODE', 'value' => $t['code']],
      ['key' => 'from', 'label' => 'FROM', 'value' => $t['org'] . ' · ' . preg_replace('#^https?://#', '', $base)],
    ],
  ];
  return $p;
}

/** A plain zip (stored), which is all Wallet needs. */
function bab_zip(array $files): string {
  $out = ''; $cen = ''; $n = 0;
  foreach ($files as $name => $data) {
    $crc = crc32($data); $len = strlen($data); $nl = strlen($name);
    $cen .= pack('VvvvvvvVVVvvvvvVV', 0x02014b50, 20, 20, 0x0800, 0, 0, 0x21, $crc, $len, $len, $nl, 0, 0, 0, 0, 0, strlen($out)) . $name;
    $out .= pack('VvvvvvVVVvv', 0x04034b50, 20, 0x0800, 0, 0, 0x21, $crc, $len, $len, $nl, 0) . $name . $data;
    $n++;
  }
  return $out . $cen . pack('VvvvvVVv', 0x06054b50, 0, 0, $n, $n, strlen($cen), strlen($out), 0);
}

/** The signed .pkpass: pictures from wallet/ next to this file, both languages, the manifest and its detached CMS signature. */
function bab_wallet_file(array $c, array $pass, string $bg): string {
  $look = bab_wallet_look($bg);
  $art = __DIR__ . '/wallet';
  $files = ['pass.json' => json_encode($pass, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
    'es.lproj/pass.strings' => bab_wallet_strings('es'), 'en.lproj/pass.strings' => bab_wallet_strings('en')];
  foreach (['icon.png', 'icon@2x.png', 'icon@3x.png', 'logo.png', 'logo@2x.png'] as $f) if (is_file("$art/{$look['art']}/$f")) $files[$f] = (string)file_get_contents("$art/{$look['art']}/$f");
  foreach (['strip.png' => "$bg.png", 'strip@2x.png' => "$bg@2x.png"] as $f => $src) if (preg_match('/^[a-z]+$/', $bg) && is_file("$art/strip/$src")) $files[$f] = (string)file_get_contents("$art/strip/$src");
  $files['manifest.json'] = json_encode(array_map('sha1', $files), JSON_UNESCAPED_SLASHES);
  $dir = sys_get_temp_dir();
  $in = tempnam($dir, 'bm'); $out = tempnam($dir, 'bs'); $chain = tempnam($dir, 'bw');
  try {
    file_put_contents($in, $files['manifest.json']); file_put_contents($chain, $c['wwdr']);
    if (!openssl_cms_sign($in, $out, $c['cert'], $c['key'], [], OPENSSL_CMS_DETACHED | OPENSSL_CMS_BINARY, OPENSSL_ENCODING_DER, $chain))
      throw new BabError(500, 'wallet_sign', 'No se pudo firmar el pase.');
    $files['signature'] = (string)file_get_contents($out);
  } finally { @unlink($in); @unlink($out); @unlink($chain); }
  return bab_zip($files);
}

/** One of this person's tickets as a .pkpass (the route sends it and stops). */
function bab_wallet_send(PDO $pdo, array $p, string $code): never {
  $c = bab_wallet_conf();
  if (!$c) throw new BabError(404, 'wallet_off', 'Apple Wallet aún no está listo.');
  $t = one($pdo, 'SELECT t.code, t.serial, t.bg, t.redeemed_at, t.voided_at, e.name AS ev_name, e.date AS ev_date, e.time AS ev_time, e.place AS ev_place
    FROM tickets t LEFT JOIN events e ON e.id = t.event_id WHERE t.code = ? AND t.person_id = ?', [strtoupper($code), $p['id']]);
  if (!$t) throw new BabError(404, 'ticket_missing', 'Ese ticket no existe.');
  $ws = one($pdo, 'SELECT name FROM workspaces WHERE id = ?', [$p['ws'] ?? BAB_WS_MAIN]);
  $pass = bab_wallet_pass($c, ['code' => $t['code'], 'serial' => (int)$t['serial'], 'bg' => (string)$t['bg'], 'redeemedAt' => $t['redeemed_at'], 'voidedAt' => $t['voided_at'],
    'person' => $p['name'], 'org' => $ws['name'] ?? 'Bâb',
    'event' => ['name' => $t['ev_name'] ?? '—', 'date' => (string)($t['ev_date'] ?? ''), 'time' => (string)($t['ev_time'] ?? ''), 'place' => (string)($t['ev_place'] ?? '')]],
    'https://' . ($_SERVER['HTTP_HOST'] ?? 'localhost'));
  $file = bab_wallet_file($c, $pass, (string)$t['bg']);
  header('Content-Type: application/vnd.apple.pkpass');
  header('Content-Disposition: attachment; filename="bab-' . str_pad((string)$t['serial'], 4, '0', STR_PAD_LEFT) . '.pkpass"');
  header('Content-Length: ' . strlen($file));
  echo $file;
  exit;
}

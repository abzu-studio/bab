<?php
// Daily copy of Bâb's database. Command line only (a cron job on the host):
//   php /path/to/the/web/folder/backup.php
// Writes ~/bab-backups/bab-mysql-YYYY-MM-DD.sql.gz (plain SQL; restore with `gunzip -c file | mysql db`)
// and deletes copies older than 30 days. Sessions and failed attempts are not copied.
// The connection comes from bab-data/mysql.php, so no password is ever in the cron.

declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__ . '/bab.php';

$out = getenv('BAB_BACKUPS') ?: dirname(bab_data_dir()) . '/bab-backups';
$pdo = bab_pdo();
if (!is_dir($out) && !mkdir($out, 0700, true)) { fwrite(STDERR, "Could not create $out\n"); exit(1); }

$file = "$out/bab-mysql-" . gmdate('Y-m-d') . '.sql.gz';
$tmp = "$file.tmp";
$gz = gzopen($tmp, 'wb6');
$rows = bab_dump($pdo, fn(string $s) => gzwrite($gz, $s));
gzclose($gz);
rename($tmp, $file);
chmod($file, 0600);

$gone = 0;
foreach (glob("$out/bab-mysql-*.sql.gz") ?: [] as $old) if (filemtime($old) < time() - 30 * 86400) { unlink($old); $gone++; }
echo "OK $file · $rows rows · $gone old backups deleted\n";

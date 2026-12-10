<?php
// One-time install of Bâb on the PHP host. Command line only (e.g. a one-off cron job on the host):
//   php install.php <database> <user> <password>
// 1. Connects with the database user just created in the host's panel, then gives it a new random password that
//    only the server knows (the one passed here stops working), and keeps it in bab-data/mysql.php.
// 2. Creates the tables (running it again changes nothing).
// 3. While there are no accounts, writes a one-time setup code to bab-data/setup.code and prints it:
//    /admin asks for it to create the first admin, and deletes it once used.
// Both files live outside the web root. From the web, .htaccess blocks this file and it does nothing.

declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__ . '/bab.php';

$dir = bab_data_dir();
if (!is_dir($dir) && !mkdir($dir, 0700, true)) { fwrite(STDERR, "Could not create $dir\n"); exit(1); }
file_put_contents("$dir/.htaccess", "Require all denied\n");
$conf = "$dir/mysql.php";

if (is_file($conf)) {
  $pdo = bab_pdo();
  echo "Connection already saved; using $conf\n";
} else {
  [, $name, $user, $pass] = $argv + [null, '', '', ''];
  if ($name === '' || $user === '' || $pass === '') { fwrite(STDERR, "Usage: php install.php <database> <user> <password>\n"); exit(1); }
  $c = ['dsn' => "mysql:host=127.0.0.1;port=3306;dbname=$name;charset=utf8mb4", 'user' => $user, 'password' => $pass];
  $pdo = bab_pdo($c);
  // a password nobody has seen: the one that came through the command line stops working here
  $fresh = b64url(random_bytes(30));
  $rotated = false;
  foreach (['ALTER USER CURRENT_USER() IDENTIFIED BY %s', 'SET PASSWORD = PASSWORD(%s)'] as $sql) {
    try { $pdo->exec(sprintf($sql, $pdo->quote($fresh))); $rotated = true; break; } catch (PDOException) { /* try the other syntax */ }
  }
  if ($rotated) {
    try { bab_pdo(['password' => $fresh] + $c); $c['password'] = $fresh; }
    catch (PDOException) { // the new one does not connect: put the old one back and keep it
      foreach (['ALTER USER CURRENT_USER() IDENTIFIED BY %s', 'SET PASSWORD = PASSWORD(%s)'] as $sql) {
        try { $pdo->exec(sprintf($sql, $pdo->quote($pass))); break; } catch (PDOException) {}
      }
      $rotated = false;
    }
  }
  $tmp = "$conf.tmp";
  file_put_contents($tmp, "<?php\n// Bâb's MySQL connection. Outside the web root; never committed.\nreturn " . var_export($c, true) . ";\n");
  chmod($tmp, 0600);
  rename($tmp, $conf);
  echo 'Connection saved in ' . $conf . ($rotated ? ' (new password, only on the server)' : ' (could not rotate the password; keeping the one given)') . "\n";
}

bab_schema($pdo);
echo 'Tables ready: ' . implode(', ', $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN)) . "\n";

if (one($pdo, 'SELECT 1 FROM accounts LIMIT 1')) {
  @unlink("$dir/setup.code");
  echo "There are accounts already: no setup code needed.\n";
} else {
  $f = "$dir/setup.code";
  $code = is_file($f) ? trim((string)file_get_contents($f)) : '';
  if ($code === '') { $code = bab_temp_password(); file_put_contents($f, $code); chmod($f, 0600); }
  echo "Setup code (one use, at /admin): $code\n";
}

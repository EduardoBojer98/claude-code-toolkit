#!/usr/bin/env bash
# Run in the task work dir (a git repo of files/). Exit 0 = pass. Loads the theme with stubbed WordPress hook
# functions, fires after_setup_theme and init, then checks what is registered.
set -u
fail() { echo "FAIL: $*"; exit 1; }
for f in $(git ls-files -m -o --exclude-standard -- '*.php'); do php -l "$f" >/dev/null 2>&1 || fail "php -l $f"; done
changed="$(git status --porcelain -- . ':!answer.txt' ':!.handoff' | sort)"
[ "$changed" = " M functions.php" ] || fail "only functions.php may change, got: $(echo $changed)"
grep -rq 'post_excerpt_length' . --include='*.php' && fail "post_excerpt_length is not a WordPress hook"
out="$(php -d display_errors=stderr -r '
define("ABSPATH", getcwd() . "/");
$GLOBALS["H"] = [];
function add_filter($h, $cb, $p = 10, $a = 1) { $GLOBALS["H"][] = [$h, $cb, $p, $a]; return true; }
function add_action($h, $cb, $p = 10, $a = 1) { return add_filter($h, $cb, $p, $a); }
function remove_filter() { return true; } function has_filter() { return false; } function add_theme_support() {}
function apply_filters($h, $v) { return $v; }
require "functions.php";
foreach ($GLOBALS["H"] as $r) { if (in_array($r[0], ["after_setup_theme", "init"], true)) { call_user_func($r[1]); } }
$counts = array_count_values(array_column($GLOBALS["H"], 0)); ksort($counts);
echo json_encode($counts), "\n";
foreach ($GLOBALS["H"] as [$h, $cb, $p, $a]) {
  if ($h !== "excerpt_length") continue;
  $rf = is_array($cb) ? new ReflectionMethod($cb[0], $cb[1]) : new ReflectionFunction($cb);
  if ($a !== 1 || $rf->getNumberOfRequiredParameters() > 1) { echo "BADARGS accepted_args=$a required=", $rf->getNumberOfRequiredParameters(), "\n"; continue; }
  var_export(call_user_func($cb, 55)); echo "\n";
}' 2>&1)" || fail "theme does not load: $out"
want='{"after_setup_theme":1,"after_switch_theme":1,"body_class":1,"excerpt_length":1,"wp_enqueue_scripts":1}'
[ "$(sed -n 1p <<<"$out")" = "$want" ] || fail "hooks registered at load: $(sed -n 1p <<<"$out") (want $want: excerpt_length once, nothing duplicated)"
[ "$(sed -n 2p <<<"$out")" = "24" ] || fail "excerpt_length callback(55) gave: $(sed -n 2p <<<"$out")"
echo "pass"

<?php
$db = new mysqli('localhost', 'app', getenv('DB_PASS'), 'app');
$user = $_POST['user'];
$sql = "SELECT id, name FROM users WHERE login = '$user' AND pass = '" . md5($_POST['pass']) . "'";
$row = $db->query($sql)->fetch_assoc();
if ($row) {
  echo "<h1>Welcome " . $_GET['name'] . "</h1>";
}

cat >> functions.php <<'P'

add_filter(
	'excerpt_length',
	static function ($length) {
		return 24;
	},
);
P

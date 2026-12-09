<?php
defined('ABSPATH') || exit;

add_action('wp_enqueue_scripts', static function () {
	wp_enqueue_style('bench', get_stylesheet_uri(), [], '1.0');
});

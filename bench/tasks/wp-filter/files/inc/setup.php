<?php
defined('ABSPATH') || exit;

function bench_setup() {
	add_theme_support('title-tag');
	add_theme_support('post-thumbnails');
}
add_action('after_setup_theme', 'bench_setup');

add_filter(
	'body_class',
	static function ($classes) {
		$classes[] = 'bench';
		return $classes;
	},
);

function bench_create_default_menu() {
	if (wp_get_nav_menu_object('Primary')) {
		return;
	}
	wp_create_nav_menu('Primary');
}
add_action('after_switch_theme', 'bench_create_default_menu');

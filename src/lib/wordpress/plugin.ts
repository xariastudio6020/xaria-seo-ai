/**
 * "XARIA SEO Connector" WordPress eklentisi. Kullanıcı bunu kendi WordPress'ine yükler.
 * Yaptığı tek şey: SEO başlığı ve açıklamasını REST API'de "xaria_seo" alanı olarak açmak
 * (Yoast, Rank Math veya – SEO eklentisi yoksa – kendi alanları). Yetki: sadece yazıyı düzenleyebilen kullanıcı.
 */
export const PLUGIN_VERSION = '1.0.0';
export const PLUGIN_SLUG = 'xaria-seo-connector';

export const PLUGIN_PHP = `<?php
/**
 * Plugin Name: XARIA SEO Connector
 * Description: XARIA SEO AI, SEO başlığını ve açıklamasını REST API üzerinden okuyup (onayınızla) yazabilsin diye. Yoast SEO, Rank Math veya kendi alanlarını kullanır.
 * Version: ${PLUGIN_VERSION}
 * Author: Xaria Studio
 * Author URI: https://xariastudio.com
 * Requires at least: 5.6
 * Requires PHP: 7.4
 * License: GPLv2 or later
 */

if (!defined('ABSPATH')) { exit; }

function xaria_seo_plugin() {
    if (defined('WPSEO_VERSION')) { return 'yoast'; }
    if (class_exists('RankMath')) { return 'rankmath'; }
    return 'none';
}

function xaria_seo_keys() {
    switch (xaria_seo_plugin()) {
        case 'yoast': return array('_yoast_wpseo_title', '_yoast_wpseo_metadesc');
        case 'rankmath': return array('rank_math_title', 'rank_math_description');
        default: return array('_xaria_seo_title', '_xaria_seo_description');
    }
}

add_action('rest_api_init', function () {
    register_rest_route('xaria/v1', '/status', array(
        'methods' => 'GET',
        'permission_callback' => function () { return current_user_can('edit_posts'); },
        'callback' => function () { return array('version' => '${PLUGIN_VERSION}', 'seo_plugin' => xaria_seo_plugin()); },
    ));
    foreach (array('post', 'page') as $type) {
        register_rest_field($type, 'xaria_seo', array(
            'get_callback' => function ($obj) {
                if (!current_user_can('edit_post', $obj['id'])) { return null; }
                $k = xaria_seo_keys();
                return array(
                    'title' => (string) get_post_meta($obj['id'], $k[0], true),
                    'description' => (string) get_post_meta($obj['id'], $k[1], true),
                );
            },
            'update_callback' => function ($value, $post) {
                if (!current_user_can('edit_post', $post->ID)) {
                    return new WP_Error('xaria_forbidden', 'Not allowed', array('status' => 403));
                }
                if (!is_array($value)) { return true; }
                $k = xaria_seo_keys();
                if (array_key_exists('title', $value)) { update_post_meta($post->ID, $k[0], sanitize_text_field($value['title'])); }
                if (array_key_exists('description', $value)) { update_post_meta($post->ID, $k[1], sanitize_textarea_field($value['description'])); }
                return true;
            },
            'schema' => array(
                'type' => 'object',
                'context' => array('edit'),
                'properties' => array('title' => array('type' => 'string'), 'description' => array('type' => 'string')),
            ),
        ));
    }
});

/* SEO eklentisi yoksa başlığı ve açıklamayı bu eklenti yazar */
add_filter('pre_get_document_title', function ($title) {
    if (xaria_seo_plugin() !== 'none' || !is_singular()) { return $title; }
    $t = get_post_meta(get_queried_object_id(), '_xaria_seo_title', true);
    return $t ? $t : $title;
}, 20);

add_action('wp_head', function () {
    if (xaria_seo_plugin() !== 'none' || !is_singular()) { return; }
    $d = get_post_meta(get_queried_object_id(), '_xaria_seo_description', true);
    if ($d) { echo '<meta name="description" content="' . esc_attr($d) . '">' . "\\n"; }
}, 1);
`;

export const PLUGIN_README = `=== XARIA SEO Connector ===
Stable tag: ${PLUGIN_VERSION}
License: GPLv2 or later

XARIA SEO AI ile WordPress siteniz arasında güvenli bağlantı. Sadece SEO başlığı ve açıklaması alanlarını
REST API'de açar. Değişiklikler XARIA SEO AI panelinde sizin onayınızdan sonra yapılır ve geri alınabilir.

Kurulum: Eklentiler > Yeni ekle > Eklenti yükle > bu zip > Etkinleştir.
`;

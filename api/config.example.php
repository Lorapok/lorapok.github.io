<?php
/**
 * Copy to api/config.php on the ChemiCloud account. Do not commit config.php.
 * Database user and password come from the vault category `chemicloud`.
 */
return [
    'db_driver' => 'mysql',
    'db_host' => 'localhost',
    'db_port' => '3306',
    'db_name' => 'lorapok_labs',
    'db_user' => 'lorapok_labs',
    'db_pass' => '',
    'google_client_id' => '',
    'google_client_secret' => '',
    'google_redirect_uri' => 'https://lorapok.tech/api/auth/google/callback',
    'firebase_project_id' => 'lorapok-labs',
    'firebase_web_api_key' => '',
    'app_origin' => 'https://lorapok.tech',
    'office_super_admin_email' => 'mdshuvo40@gmail.com',
    'session_name' => 'lorapok_office',
    'cron_token' => '',
];

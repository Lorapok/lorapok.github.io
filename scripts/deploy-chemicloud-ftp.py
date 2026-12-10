#!/usr/bin/env python3
"""Upload dist (and optionally api zip) to ChemiCloud via FTP. Never overwrites api/config.php."""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import ssl
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from ftplib import FTP
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VAULT_GPG = Path(os.environ.get("CRED_VAULT_GPG", "/mnt/NewVolume/Personal_Projects/cred/credentials.json.gpg"))
PASSPHRASE_FILE = Path(
    os.environ.get("CRED_VAULT_PASSPHRASE_FILE", "/mnt/NewVolume/Personal_Projects/cred/.cred-vault-passphrase")
)


def load_chemicloud_config() -> dict:
    if os.environ.get("CHEMICLOUD_CP_USER") and os.environ.get("CHEMICLOUD_WHM_TOKEN"):
        host = os.environ.get("CHEMICLOUD_WHM_URL", "")
        if host.startswith("http"):
            host = host.split("://", 1)[1]
        host = host.split("/")[0].split(":")[0]
        return {
            "hostname": host,
            "server_ip": os.environ.get("CHEMICLOUD_SERVER_IP") or host,
            "username": os.environ["CHEMICLOUD_CP_USER"],
            "password": os.environ.get("CHEMICLOUD_FTP_PASSWORD", ""),
            "whm_username": os.environ.get("CHEMICLOUD_WHM_USER", "root"),
            "whm_api_token": os.environ["CHEMICLOUD_WHM_TOKEN"],
        }
    return load_vault()["chemicloud"]


def load_vault() -> dict:
    raw = subprocess.check_output(
        [
            "gpg",
            "--batch",
            "--quiet",
            "--yes",
            "--pinentry-mode",
            "loopback",
            "--passphrase-file",
            str(PASSPHRASE_FILE),
            "-d",
            str(VAULT_GPG),
        ],
        stderr=subprocess.DEVNULL,
    )
    return json.loads(raw)


def scrub(text: str, secrets: list[str]) -> str:
    out = str(text)
    for secret in secrets:
        if secret and len(secret) > 2:
            out = out.replace(secret, "[redacted]")
    return out[:400]


def whm_call(host: str, whm_user: str, token: str, user: str, module: str, func: str, extra: dict | None, ctx: ssl.SSLContext) -> dict:
    params = {
        "cpanel_jsonapi_user": user,
        "cpanel_jsonapi_apiversion": "3",
        "cpanel_jsonapi_module": module,
        "cpanel_jsonapi_func": func,
        "api.version": "1",
    }
    if extra:
        params.update(extra)
    body = urllib.parse.urlencode(params).encode()
    request = urllib.request.Request(f"https://{host}:2087/json-api/cpanel", data=body)
    request.add_header("Authorization", f"whm {whm_user}:{token}")
    with urllib.request.urlopen(request, context=ctx, timeout=90) as response:
        data = json.loads(response.read().decode())
    return data.get("result") if isinstance(data.get("result"), dict) else data


def zip_tree(source: Path, dest: Path, exclude_names: set[str]) -> None:
    if dest.exists():
        dest.unlink()
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(source.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(source)
            if rel.name in exclude_names or any(part in exclude_names for part in rel.parts):
                continue
            archive.write(path, rel.as_posix())


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="ChemiCloud FTP dist/api zip deploy")
    parser.add_argument("--skip-build", action="store_true", help="Assume dist/ is already built")
    parser.add_argument("--dist-only", action="store_true", help="Upload only the dist zip (API via WHM)")
    parser.add_argument("--api-only", action="store_true", help="Upload only the api zip")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if not args.skip_build:
        subprocess.check_call(["npm", "run", "build"], cwd=ROOT)

    cf = load_chemicloud_config()
    hide = [str(v) for v in cf.values() if isinstance(v, str)]
    host = str(cf["hostname"]).strip()
    if host.startswith("http"):
        host = host.split("://", 1)[1]
    host = host.split("/")[0]
    server_ip = str(cf["server_ip"])
    user = str(cf["username"])
    password = str(cf["password"])
    whm_user = str(cf.get("whm_username") or "root")
    token = str(cf["whm_api_token"])
    hide.extend([server_ip, host, user, token, password])
    ctx = ssl.create_default_context()

    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        api_stage = tmp_path / "api"
        shutil.copytree(ROOT / "api", api_stage)
        for drop in ("config.php", "var", "seed"):
            target = api_stage / drop
            if target.is_file():
                target.unlink()
            elif target.is_dir():
                shutil.rmtree(target)

        uploads: list[tuple[str, Path]] = []
        if not args.api_only:
            dist_zip = tmp_path / "lorapok-dist.zip"
            zip_tree(ROOT / "dist", dist_zip, set())
            uploads.append(("lorapok-dist.zip", dist_zip))
        if not args.dist_only:
            api_zip = tmp_path / "lorapok-api.zip"
            zip_tree(api_stage, api_zip, set())
            uploads.append(("lorapok-api.zip", api_zip))
        sizes = [round(p.stat().st_size / 1_048_576, 2) for _, p in uploads]
        print("zip_mb", *sizes)

        ftp = FTP()
        ftp.connect(server_ip, 21, timeout=60)
        ftp.login(user, password)
        ftp.set_pasv(True)
        ftp.cwd("public_html")
        for name, path in uploads:
            with path.open("rb") as handle:
                ftp.storbinary(f"STOR {name}", handle, blocksize=262144)
            print("ftp_upload", name, "ok")
        ftp.quit()

        home = f"/home/{user}/public_html"
        extract_dist = """<?php
$zip = new ZipArchive();
if ($zip->open(__DIR__ . "/lorapok-dist.zip") !== true) { echo "open_dist_fail"; exit; }
$zip->extractTo(__DIR__);
$zip->close();
unlink(__DIR__ . "/lorapok-dist.zip");
unlink(__FILE__);
echo "dist_ok";
"""
        extract_api = """<?php
$target = __DIR__ . "/api";
if (!is_dir($target)) { mkdir($target, 0755, true); }
$zip = new ZipArchive();
if ($zip->open(__DIR__ . "/lorapok-api.zip") !== true) { echo "open_api_fail"; exit; }
$zip->extractTo($target);
$zip->close();
unlink(__DIR__ . "/lorapok-api.zip");
unlink(__FILE__);
echo "api_ok";
"""
        extractors: list[tuple[str, str]] = []
        if not args.api_only:
            extractors.append(("extract-dist.php", extract_dist))
        if not args.dist_only:
            extractors.append(("extract-api.php", extract_api))
        for fname, content in extractors:
            saved = whm_call(
                host,
                whm_user,
                token,
                user,
                "Fileman",
                "save_file_content",
                {"dir": home, "file": fname, "content": content, "from_charset": "utf-8"},
                ctx,
            )
            print("extractor", fname, saved.get("status"), scrub(str(saved.get("errors")), hide))

        info = whm_call(host, whm_user, token, user, "Variables", "get_user_information", None, ctx)
        domain = str((info.get("data") or {}).get("domain") or "lorapok.tech")

        for script, _ in extractors:
            request = urllib.request.Request(f"http://{server_ip}/{script}")
            request.add_header("Host", domain)
            try:
                with urllib.request.urlopen(request, timeout=240) as response:
                    print("extract", script, response.status, response.read(80).decode("utf-8", "replace").strip())
            except urllib.error.HTTPError as error:
                print("extract", script, error.code, scrub(error.read(200).decode(), hide))

    print("deploy_complete")


if __name__ == "__main__":
    main()
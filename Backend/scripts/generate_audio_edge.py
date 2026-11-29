#!/usr/bin/env python3
"""
generate_audio_edge.py  (BACKUP: use only if the Sarvam script cannot be used)

Free alternative to generate-audio.js. Uses the unofficial `edge-tts` library, which talks to
Microsoft Edge's online read-aloud service. No account and no key, but it is NOT an official
public API: it can change or stop working, and its terms are unclear. Use it only to create the
files ONCE for a prototype. After that, the app plays the saved files and never contacts Microsoft.

It writes the SAME folder and manifest.json format as generate-audio.js, so the backend and
speak.js need no changes.

Setup (once):   pip install edge-tts
Run (from the Backend folder):
    python scripts/generate_audio_edge.py --list          # which Indian voices exist on this service
    python scripts/generate_audio_edge.py --langs od      # test one language first
    python scripts/generate_audio_edge.py                 # all languages
    python scripts/generate_audio_edge.py --force         # regenerate everything

Options: --translations PATH   --out DIR   --rate -10%   --langs od,ta   --force   --list
"""
import argparse
import asyncio
import hashlib
import json
import os
import re
import sys
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))

SPOKEN_KEYS = ["greeting", "ask_dose", "thanks", "remind_later",
               "did_not_catch", "medical_redirect", "disclaimer"]
LANGS = ["hi", "od", "gu", "mr", "ta", "te", "bn", "kn", "ml", "pa", "en"]

# Preferred voice first. The script checks the live voice list and uses the first one that exists.
# Bengali and Punjabi names were not verified when this was written: check with --list.
VOICES = {
    "hi": ["hi-IN-SwaraNeural"],
    "od": ["or-IN-TariniNeural"],
    "gu": ["gu-IN-DhwaniNeural"],
    "mr": ["mr-IN-AarohiNeural"],
    "ta": ["ta-IN-PallaviNeural"],
    "te": ["te-IN-ShrutiNeural"],
    "bn": ["bn-IN-TanishaaNeural"],
    "kn": ["kn-IN-SapnaNeural"],
    "ml": ["ml-IN-SobhanaNeural"],
    "pa": ["pa-IN-GagandeepNeural"],
    "en": ["en-IN-NeerjaNeural"],
}


def clean_text(text, name=""):
    """Same rules as the Node script: drop {name} without leaving stray punctuation."""
    out = str(text or "")
    if name:
        out = out.replace("{name}", name)
    else:
        out = re.sub(r"\s*,?\s*\{name\}", "", out)
    return re.sub(r"\s{2,}", " ", out).strip()


def find_translations(explicit):
    candidates = [
        explicit,
        os.environ.get("TRANSLATIONS_PATH"),
        os.path.join(HERE, "..", "src", "interpret", "engine", "translations.json"),
        os.path.join(HERE, "..", "src", "interpret", "translations.json"),
        os.path.join(HERE, "..", "..", "Model_generation&Refinemnt", "translations.json"),
        os.path.join(HERE, "..", "translations.json"),
    ]
    for c in candidates:
        if c and os.path.exists(c):
            return c
    raise SystemExit("translations.json not found. Use --translations PATH.")


async def synthesize(edge_tts, text, voice, rate, out_path, retries=3, delay=1.5):
    last = None
    for attempt in range(1, retries + 1):
        try:
            await edge_tts.Communicate(text, voice, rate=rate).save(out_path)
            if os.path.exists(out_path) and os.path.getsize(out_path) > 0:
                return
            last = RuntimeError("empty audio file")
        except Exception as err:  # network trouble, service change, ...
            last = err
        await asyncio.sleep(delay * attempt)
    raise last


async def generate(edge_tts, translations_path, out_dir, langs, force=False, rate="-10%", name="",
                   log=print, call_delay=0.3):
    with open(translations_path, encoding="utf-8-sig") as f:
        translations = json.load(f)
    os.makedirs(out_dir, exist_ok=True)

    manifest_path = os.path.join(out_dir, "manifest.json")
    manifest = {"version": 1, "languages": {}}
    try:
        with open(manifest_path, encoding="utf-8") as f:
            old = json.load(f)
        if old.get("languages") is not None:
            manifest = old
    except (OSError, ValueError):
        pass
    manifest["provider"] = "edge-tts"
    manifest["rate"] = rate

    try:
        available = {v["ShortName"] for v in await edge_tts.list_voices()}
    except Exception as err:
        raise SystemExit(
            f"Cannot reach the voice service ({type(err).__name__}). Check your internet. "
            "If it keeps failing, the service may have changed: use the Sarvam script instead."
        )
    result = {"generated": [], "skipped": [], "failed": []}

    for lang in langs:
        block = translations.get(lang)
        if not block:
            result["failed"].append((lang, "*", "language missing in translations.json"))
            continue
        voice = next((v for v in VOICES[lang] if v in available), None)
        if not voice:
            result["failed"].append((lang, "*", "no matching voice on the service (run --list)"))
            continue
        manifest["languages"].setdefault(lang, {})

        for key in SPOKEN_KEYS:
            if not block.get(key):
                result["failed"].append((lang, key, "message missing in translations.json"))
                continue
            text = clean_text(block[key], name)
            digest = hashlib.sha1("|".join([text, voice, rate, "edge"]).encode("utf-8")).hexdigest()[:12]
            rel = f"{lang}/{key}.mp3"
            existing = manifest["languages"][lang].get(key)
            valid = (existing and existing.get("file") and existing.get("hash") == digest
                     and os.path.exists(os.path.join(out_dir, existing["file"])))
            if valid and not force:
                result["skipped"].append(rel)
                continue
            try:
                os.makedirs(os.path.join(out_dir, lang), exist_ok=True)
                await synthesize(edge_tts, text, voice, rate, os.path.join(out_dir, rel))
                manifest["languages"][lang][key] = {"text": text, "file": rel, "codec": "mp3",
                                                    "hash": digest, "langCode": voice}
                result["generated"].append(rel)
                log(f"  ok   {rel}")
            except Exception as err:
                manifest["languages"][lang][key] = {"text": text, "file": None}
                result["failed"].append((lang, key, str(err)))
                log(f"  FAIL {lang}/{key}: {err}")
            await asyncio.sleep(call_delay)

        manifest["generatedAt"] = datetime.now(timezone.utc).isoformat()
        with open(manifest_path, "w", encoding="utf-8") as f:
            json.dump(manifest, f, ensure_ascii=False, indent=2)

    manifest["generatedAt"] = datetime.now(timezone.utc).isoformat()
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    return result


async def list_indian_voices(edge_tts):
    wanted = ("hi-", "bn-", "gu-", "kn-", "ml-", "mr-", "or-", "pa-", "ta-", "te-", "en-IN")
    for v in sorted(await edge_tts.list_voices(), key=lambda x: x["ShortName"]):
        if v["ShortName"].startswith(wanted):
            print(f'{v["ShortName"]:28} {v.get("Gender", "")}')


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--translations")
    p.add_argument("--out", default=os.environ.get("AUDIO_DIR") or os.path.join(HERE, "..", "public", "audio"))
    p.add_argument("--langs", default="")
    p.add_argument("--rate", default="-10%")
    p.add_argument("--force", action="store_true")
    p.add_argument("--list", action="store_true")
    args = p.parse_args()

    try:
        import edge_tts
    except ImportError:
        raise SystemExit("edge-tts is not installed. Run: pip install edge-tts")

    if args.list:
        asyncio.run(list_indian_voices(edge_tts))
        return

    langs = [l.strip() for l in args.langs.split(",") if l.strip()] or LANGS
    langs = [l for l in langs if l in LANGS]
    r = asyncio.run(generate(edge_tts, find_translations(args.translations), args.out, langs,
                             force=args.force, rate=args.rate))
    print(f"\nDone. generated: {len(r['generated'])}, skipped: {len(r['skipped'])}, failed: {len(r['failed'])}")
    for lang, key, err in r["failed"]:
        print(f"  {lang}/{key}: {err}")
    if r["failed"]:
        sys.exit(1)
    print("Next: commit Backend/public/audio/ (never commit .env).")


if __name__ == "__main__":
    main()

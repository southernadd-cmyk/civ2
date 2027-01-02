#!/usr/bin/env python3
"""Build the explicit Hub snapshot only from the already assembled public site.
Run after the unchanged Pages audit that excludes all original game files.
Never use it with GAME=1. Online source files and paths are left untouched.
"""
import gzip
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
SITE = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / 'build/web'
if (SITE / 'game').exists():
    raise RuntimeError('Cannot package a site containing original game files')
if json.loads((SITE / 'hub.config.json').read_text())['id'] != 'civ2':
    raise RuntimeError('Not the public OpenCiv2 stage')
# Allowed directories are precisely those produced by tools/build_web.py.
# No arbitrary user files, source trees or private GAME data enter this list.
ROOTS = {'index.html','main.js','host.js','wasi.js','store.js','zip.js','saves.js',
         'setup_run.js','setup_worker.js','net.js','options.js','i18n.js','switch.js',
         'profile.js','download.js','hub.config.json','art-start.json','favicon.svg',
         'texts.js','civ2.wasm','setup.wasm'}
PREFIXES = ('hd/','data/fonts/','data/fonts_aa/','data/maps/','data/music/','data/sound/',
            'data/wonders/','data/text/','lang/','shared/')
prior = {'offline-worker.js','offline-manifest.json'}
# Remove only generated aliases on a re-run, never canonical online files.
for f in SITE.rglob('*.bin'):
    rel = f.relative_to(SITE).as_posix()
    if rel.endswith('.gz.bin') or rel.startswith('data/fonts_aa/') and rel.endswith('.aa.bin'):
        f.unlink()
# Only this build's dedicated art-alias tree can be replaced.
if (SITE/'hd/offline-art').exists():
    shutil.rmtree(SITE/'hd/offline-art')
stage = sorted(p.relative_to(SITE).as_posix() for p in SITE.rglob('*') if p.is_file() and p.relative_to(SITE).as_posix() not in prior)
for rel in stage:
    if rel not in ROOTS and rel != 'data/fonts_win.bin.gz' and not rel.startswith(PREFIXES):
        raise RuntimeError('Unexpected public file: '+rel)
    if rel != 'hd/art.bin' and rel != 'data/fonts_win.bin.gz' and re.search(r'\.(exe|dll|avi|wav|gif|bmp|ico|cur|fon|flc|fli|mid|sav|net|scn|map|hlp|cnt|zip|cab|hdr|cue|iso|bin|img|ini|dat|lnk|log)$',rel.removesuffix('.gz'),re.I):
        raise RuntimeError('Forbidden original-data path: '+rel)

# Prove the excluded art pack is fully represented by the individual files,
# exactly as the legal Pages audit checks. The online range optimisation stays.
art = json.loads((SITE/'hd/index.json').read_text())
with (SITE/'hd/art.bin').open('rb') as pack:
    for rel,n in art:
        b=(SITE/'hd/f'/rel).read_bytes()
        if len(b)!=n or pack.read(n)!=b:
            raise RuntimeError('Art pack mismatch: '+rel)
    if pack.read(1):
        raise RuntimeError('Art pack trailing bytes')
paths=[]; font_raw=font_zipped=0; existing_gzip=art_aliases=0
for rel in stage:
    if rel=='hd/art.bin':
        continue
    f=SITE/rel
    if rel.startswith('hd/f/') and ',' in rel:
        # Commas occur in existing cropped picture names, but not in the
        # Hub's deliberately strict manifest path alphabet. Exact aliases
        # are in a separate directory, with a deterministic name mapping.
        target='hd/offline-art/'+rel[len('hd/f/'):].replace(',','_comma_')
        dest=SITE/target;dest.parent.mkdir(parents=True,exist_ok=True)
        if dest.exists():raise RuntimeError('Art alias collision '+target)
        shutil.copyfile(f,dest)
        if dest.read_bytes()!=f.read_bytes():raise RuntimeError('Art alias mismatch '+rel)
        art_aliases+=1
    elif rel.endswith('.gz'):
        # Hub downloader rejects archive-looking extensions. A byte-identical
        # alias uses the exact same runtime gzip decoder, no change to content.
        target=rel+'.bin';shutil.copyfile(f,SITE/target)
        if (SITE/target).read_bytes()!=f.read_bytes():raise RuntimeError('gzip alias mismatch '+rel)
        existing_gzip+=1
    elif rel.startswith('data/fonts_aa/') and rel.endswith('.aa'):
        # Store a lossless compressed face rather than raw antialias glyphs.
        # Decode exactly one face lazily, just as the online build does.
        target=rel+'.bin';raw=f.read_bytes();packed=gzip.compress(raw,compresslevel=9,mtime=0)
        if gzip.decompress(packed)!=raw:raise RuntimeError('font compression mismatch '+rel)
        (SITE/target).write_bytes(packed);font_raw+=len(raw);font_zipped+=len(packed)
    else:
        target=rel
    paths.append(target)
shutil.copyfile(ROOT/'src/web/offline-worker.js',SITE/'offline-worker.js')
subprocess.run(['node',str(ROOT/'tools/generate-offline-manifest.cjs'),str(SITE),'civ2',*paths],check=True)
manifest=json.loads((SITE/'offline-manifest.json').read_text())
assert len(manifest['files'])==len(stage)-1 and {f['path'] for f in manifest['files']}==set(paths)
assert len(paths)<=2000 and all(f['bytes']<=64*1024*1024 for f in manifest['files'])
assert manifest['totalBytes']<=256*1024*1024
assert manifest['totalBytes']==sum((SITE/p).stat().st_size for p in paths)
print(f'No duplicate art.bin in offline snapshot; {existing_gzip} exact gzip and {art_aliases} exact art aliases; antialias fonts {font_raw} -> {font_zipped} bytes, decoded pixels unchanged.')

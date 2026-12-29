"""Übernimmt die im App Store veröffentlichte Version samt Neuerungen in app-version.json (für Android und Browser).
Zeilen, die nur iPhone oder Apple Watch betreffen, fallen weg. Aufruf: python3 tools/app_version.py [app-version.json]"""
import json, re, sys, time, urllib.request

APP = '6848145267'
NUR_IPHONE = re.compile(r'widget|home ?screen|homescreen|sperrbildschirm|lock ?screen|apple|watch|\buhr\b|handgelenk|wrist|siri|iphone|ipad|\bios\b|testflight|app store', re.I)
ERSATZ = {'de': ('Neue Funktionen und Verbesserungen', 'Verbesserungen und Fehlerbehebungen'),
          'en': ('New features and improvements', 'Improvements and bug fixes')}


def nummer(v):
    return tuple(int(x) for x in (v.split('.') + ['0', '0'])[:3])


def fuer_web(version, text, lang):
    zeilen = [z.strip() for z in re.sub(r'[<>]', '', text or '').splitlines() if z.strip()]
    kopf = re.match(r'^\D*' + re.escape(version) + r'(?![\d.]*\d)\s*[–:-]?\s*(.*)$', zeilen[0]) if zeilen else None
    teile = [t for t in (kopf.group(1).split(', ') if kopf else []) if t and not NUR_IPHONE.search(t)]
    titel = ', '.join(teile) or ERSATZ[lang][0]
    punkte = [z for z in zeilen if re.match(r'^[•*-]\s', z) and not NUR_IPHONE.search(z)] or ['• ' + ERSATZ[lang][1]]
    return '\n'.join([f'Version {version} – {titel[0].upper()}{titel[1:]}'] + punkte)


def hole(lang):
    # t= umgeht Apples Zwischenspeicher (bis zu 24 Stunden alt)
    url = f'https://itunes.apple.com/lookup?id={APP}&country=de&lang={lang}&t={int(time.time())}'
    with urllib.request.urlopen(url, timeout=30) as r:
        return json.load(r)['results'][0]


def main(datei):
    alt = json.load(open(datei, encoding='utf-8'))
    de, en = hole('de_de'), hole('en_us')
    v = de['version']
    if not re.fullmatch(r'\d+(\.\d+){1,2}', v) or en['version'] != v:
        sys.exit(f'Unklare Version bei Apple: {v!r} / {en["version"]!r}')
    if nummer(v) <= nummer(alt['version']):
        print('Unverändert:', alt['version'], '| Apple:', v)
        return
    neu = {'version': v, 'notesDe': fuer_web(v, de.get('releaseNotes'), 'de'), 'notesEn': fuer_web(v, en.get('releaseNotes'), 'en')}
    with open(datei, 'w', encoding='utf-8') as f:
        f.write(json.dumps(neu, ensure_ascii=False, indent=1) + '\n')
    print('Neu:', alt['version'], '→', v)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'app-version.json')

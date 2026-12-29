"""Stage audited v5.8.2 replay files in a local copy of the existing archive."""

import argparse
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory

RELEASE = 'dbe4b3ddfebadebcc9172969b274478220d1b398'
SOURCES = ('report.json', 'launch.json', 'empty-kernel-scoped.json', 'cu.json')
TABLES = (
    'empty-kernel-relaunch.csv', 'empty-kernel-release-fence.csv', 'empty-kernel-scoped-paired.csv',
    'instruction-page-paired.csv', 'instruction-page-slopes.csv', 'instruction-startup-paired.csv',
)


def check(condition, message):
    if not condition:
        raise ValueError(message)


def panels(report):
    for b in report['benchmarks']:
        for i, g in enumerate(b['groups']):
            for j, p in enumerate(g['panels']):
                yield (b['id'], i, g['title'], j, p['title']), p['points']


def validate(before, after, name):
    models = [(m['id'], m['label']) for m in after['models']]
    check(models == [('hardware', 'MI300X'), ('main', 'main · v5.8.2')], f'{name}: unexpected series')
    check(after['provenance']['release'] == RELEASE, f'{name}: unexpected release')
    check(not after.get('synthetic'), f'{name}: synthetic data')
    old = dict(panels(before))
    new = dict(panels(after))
    check(old and list(old) == list(new), f'{name}: panel definitions changed')
    same_release = before.get('provenance', {}).get('release') == RELEASE
    for key, rows in new.items():
        check(len(rows) == len(old[key]), f'{name}: row count changed at {key}')
        for first, row in zip(old[key], rows):
            check(len(row) == 3 and row[:2] == first[:2], f'{name}: inconsistent reference at {key}')
            value = row[2]
            check(value is None or (type(value) in (float, int) and math.isfinite(value)),
                  f'{name}: invalid simulation at {key}')
            if same_release and first[2] is not None:
                check(value == first[2], f'{name}: attempted to replace a verified simulation at {key}')


def stage(export, target):
    # Only these published report files belong in the static data directory.
    files = {}
    for name in SOURCES + TABLES:
        data = (export / name).read_bytes()
        check(data and b'#451' not in data and b'pr451' not in data, f'{name}: missing or stale output')
        if name in SOURCES:
            validate(json.loads((target / name).read_bytes()), json.loads(data), name)
        files[name] = data
    catalog = json.loads((target / 'catalog.json').read_bytes())
    catalog['baseline'] = RELEASE
    catalog['description'] = (
        'MGPUSim v5.8.2 compared with the Dec 13 MI300X measurements. Missing replays stay blank. '
        'Strided Tile and Store Ack use separate experiments.'
    )
    files['catalog.json'] = (json.dumps(catalog, indent=2, ensure_ascii=False) + '\n').encode()
    with TemporaryDirectory(dir=target.parent) as folder:
        for name, data in files.items():
            (Path(folder) / name).write_bytes(data)
        for name in files:
            (Path(folder) / name).replace(target / name)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('export', type=Path, help='Output folder of import_v582.py')
    parser.add_argument('target', type=Path, help='Local staging copy of site/data')
    args = parser.parse_args()
    stage(args.export, args.target)

"""Publish an audited MI300X tile comparison to an existing MemoryKit archive."""

import argparse
import csv
import hashlib
import io
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory

NAME = 'strided-tile'
SOURCE = f'data/{NAME}.json'
SHAPES = {4: 256, 16: 384}
WIDTHS = (2, 4, 8, 16)
SERIES = {
    'read': ('MI300X', 'main & #534', None, 'minimum 4 read'),
    'write': ('MI300X', 'main', '#534', 'read rule on write'),
}
METRICS = {
    'cycles_per_round_at_1680_MHz': 'Time per round',
    'ta_busy_per_wave_round': 'TA busy per wave per round',
    'td_busy_per_wave_round': 'TD busy per wave per round',
    'ta_data_stall_per_wave_round': 'TA data stall per wave per round',
    'td_tc_stall_per_wave_round': 'TD TC stall per wave per round',
}
MODELS = [
    dict(id='hardware', label='MI300X', color='#123044'),
    dict(id='main', label='main', color='#c15416'),
    dict(id='pr534', label='#534 (writes)', color='#007967'),
    dict(id='experiment', label='TA experiment', color='#8055ac'),
]
# Publish only the reviewed artifacts. No raw profiles or local run logs.
INPUTS = {
    'tile.csv': '58a7eae8384975c94c1230fb6e74b1aef8dad1bca9e273d1ab71131af0bdc611',
    'hardware-counters.csv': 'e8b1fe6c33befa1ade521e2f97d8d80c9c9fce02c2e6374939d99a70adfcec4c',
    'tile-4.png': 'e0d6fc940300cf5e731a42a1e57ef999beab920c4dcf92ef3a9a2751175b501c',
    'tile-16.png': '48b0a182b9e3aea5c3bd6bd0b0040fcbe2bcc84a42c74b2091b8161b65d8aead',
}


def read_table(raw):
    table = {}
    for row in csv.DictReader(io.StringIO(raw.decode('utf-8-sig'))):
        waves, pitch, width = (int(row[key]) for key in ('waves', 'row_pitch_B', 'dwords_per_row'))
        op, series = row['op'], row['series']
        key = waves, width, op, series
        if (SHAPES.get(waves) != pitch or width not in WIDTHS or op not in SERIES
                or not series or series not in SERIES[op] or key in table):
            raise ValueError(f'Unexpected or repeated tile row {key}')
        values = {k: float(row[k]) if row[k] != '' else None for k in METRICS}
        ns = float(row['ns_per_round'])
        if (not all(v is None or math.isfinite(v) for v in values.values())
                or not ns > 0 or not math.isclose(values['cycles_per_round_at_1680_MHz'] or 0, ns * 1.68)):
            raise ValueError(f'Invalid cycles or counter in {key}')
        table[key] = values
    if len(table) != 56:
        raise ValueError('Expected 56 rows for the two private tile layouts')
    return table


def benchmark(table, waves):
    panels = []
    for metric, title in METRICS.items():
        for op, labels in SERIES.items():
            points = []
            for x, width in enumerate(WIDTHS, 1):
                # The chart's countLog2 formatter converts the exponent to a width.
                values = [table[waves, width, op, label][metric] if label else None for label in labels]
                points.append([x, *values])
            panels.append(dict(title=f'{op.title()} · {title}', points=points))
    return {
        'id': f'{NAME}-{waves}',
        'title': f'Strided Tile · {waves} waves · {SHAPES[waves]} B row pitch',
        'description': (
            'Private tiles. Hardware and simulation use the same instrumented kernel image for timing. '
            'Time per round is the slope of wave-clock duration against 1, 8, 64 and 512 rounds, with a '
            'fitted intercept. Hardware timing uses the median of five independent processes. '
            'We convert ns to equivalent cycles at 1.68 GHz. For hardware counters, rocprofv3 profiles '
            'a separate, uninstrumented gfx942 HSACO built from the same source. For each counter, '
            'subtract the median at 64 rounds from the median at '
            '512 rounds (three runs each), then divide by 448 and the wave count. Simulation uses the '
            'same counter difference. Stall counters measure similar events at different observation points.'
        ),
        'links': [
            {'label': f'{waves} waves · PNG', 'href': f'data/tile-{waves}.png'},
            {'label': 'All curves · CSV', 'href': 'data/tile.csv'},
            {'label': 'Hardware counters · CSV', 'href': 'data/hardware-counters.csv'},
        ],
        'groups': [{
            'title': 'Private layout · 1.68 GHz equivalent cycles for time · counter cycles per wave per round',
            'xLabel': 'Dwords per row', 'yLabel': 'Cycles', 'xFormat': 'countLog2',
            'xMin': 1, 'xMax': 4, 'xValues': [1, 2, 3, 4], 'showErrors': False,
            'panels': panels,
        }],
    }


def report(table, ui):
    return {
        'version': 1, 'title': 'MI300X Strided Tile', 'models': MODELS, 'ui': ui,
        'description': (
            'The main curve also represents #534 on reads. The two TA experiments are outside #534. '
            'One merges reads only with at least four active dword destinations per cache line within '
            'a SIMD16 slice. The other applies the original read rule to writes.'
        ),
        'summaryDescription': (
            'Diagnostic comparison only. Missing values stay blank. Small negative differences can arise '
            'when subtracting counters from separate runs. Stall and busy cycles can overlap. '
            'Interactive panels scale independently. The PNG pairs share a scale. '
            'No values contribute to calibration scores.'
        ),
        'provenance': {
            'time': 'MI300X v5.8.2 wave-clock reference and matching instrumented simulator images',
            'main': '4b6042c4 (same relevant paths as dbe4b3dd)',
            '#534': 'f281895f write model, equivalent to df07d623. Reads identical to main.',
            'counters': {
                'TA_TA_BUSY': 'ta_busy_cycles',
                'TD_TD_BUSY': 'td_busy_cycles',
                'TA_DATA_STALLED_BY_TC_CYCLES': 'ta_data_exit_stall_cycles',
                'TD_TC_STALL': 'td_tc_stall_cycles',
            },
            'sha256': INPUTS,
        },
        'benchmarks': [benchmark(table, w) for w in SHAPES],
    }


def extend(catalog):
    section, = (s for s in catalog['sections'] if s['title'] == 'Memory access')
    entry = {'source': SOURCE, 'ids': [f'{NAME}-{w}' for w in SHAPES]}
    diagnostics = section.setdefault('diagnostics', [])
    if entry not in diagnostics:
        if any(item['source'] == SOURCE for item in diagnostics):
            raise ValueError('Conflicting tile comparison in the archive')
        diagnostics.append(entry)
    return catalog


def build(folder, output):
    assets = {}
    for name, digest in INPUTS.items():
        data = (folder / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(f'Unreviewed file {name}')
        assets[name] = data
    ui = json.loads((output / 'report.json').read_text())['ui']
    archive = extend(json.loads((output / 'catalog.json').read_text()))
    study = report(read_table(assets['tile.csv']), ui)
    assets[f'{NAME}.json'] = json.dumps(study, ensure_ascii=False, allow_nan=False).encode()
    assets['catalog.json'] = (json.dumps(archive, indent=2, ensure_ascii=False) + '\n').encode()
    with TemporaryDirectory(dir=output.parent) as tmp:
        for name, data in assets.items():
            path = output / name
            if name != 'catalog.json' and path.exists() and path.read_bytes() != data:
                raise ValueError(f'Refusing to overwrite {name}')
            (Path(tmp) / name).write_bytes(data)
        for name in assets:  # Expose the catalog only after its dependencies.
            (Path(tmp) / name).replace(output / name)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('measurements', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    build(args.measurements, args.output)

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
STRIDE = 'tile-stride'
PITCHES = (256, 384, 448, 512, 576, 1024)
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
    dict(id='main', label='main · v5.8.2', color='#c15416'),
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

STRIDE_INPUTS = {
    'stride.csv': 'b43417537784fd73e4b09d0881f522b00e535ce4061ec92989ebd3a5a14e4039',
    'stride-hardware.csv': '373f2ab6c1085eaf65823aa8840807ba4ad8136a7291316a8b466313b9f96da0',
    'stride-4-2.png': 'a9c000b3b33dfe133b7192bdb361184d161a93527eb6e415496d0ddb510440fd',
    'stride-4-4.png': '24a973fdf91c4b770c3d5f69a08b732dd38e1547deb5fe0eada0bf525dea84f7',
    'stride-4-8.png': 'e12601ea2c464dd692165d3067c5744874882e658bda45368ab29b051377a3f6',
    'stride-4-16.png': '7d12c44e6f50430c16153d8179273d14b71f77794ab7fac8c234f9dd84fb6b49',
    'stride-16-2.png': '3f4c228f81a3a5c87663ff746e9f19c4cb4479d6d61f6f3ea82c1628ca8c2be2',
    'stride-16-4.png': '6e1a2b5af76a9ef3a956fdd305f6fe970b31d377335c948529eb472cfc7f40fc',
    'stride-16-8.png': '97fbb1e89872ec1ecbedfcc7bf9da90ab362a7849fa600649246adedc961ca42',
    'stride-16-16.png': '7b21ce25ee48e0940d3b99680222641a161d5f34d5d4479276ffe4c48d8c236f',
}


def read_table(raw, stride=False):
    table = {}
    for row in csv.DictReader(io.StringIO(raw.decode('utf-8-sig'))):
        waves, pitch, width = (int(row[key]) for key in ('waves', 'row_pitch_B', 'dwords_per_row'))
        op, series = row['op'], row['series']
        key = waves, pitch, width, op, series
        pitches = PITCHES if stride else (SHAPES.get(waves),)
        if (waves not in SHAPES or pitch not in pitches or width not in WIDTHS or op not in SERIES
                or not series or series not in SERIES[op] or key in table):
            raise ValueError(f'Unexpected or repeated tile row {key}')
        values = {k: float(row[k]) if row[k] != '' else None for k in METRICS}
        ns = float(row['ns_per_round'])
        if (not all(v is None or math.isfinite(v) for v in values.values())
                or not ns > 0 or not math.isclose(values['cycles_per_round_at_1680_MHz'] or 0, ns * 1.68)):
            raise ValueError(f'Invalid cycles or counter in {key}')
        table[key] = values
    expected = 336 if stride else 56
    if len(table) != expected:
        raise ValueError(f'Expected {expected} rows for the private tile comparison')
    return table


def panels_for(table, waves, axis):
    panels = []
    for metric, title in METRICS.items():
        for op, labels in SERIES.items():
            points = []
            for x, pitch, width in axis:
                values = [table[waves, pitch, width, op, label][metric] if label else None for label in labels]
                points.append([x, *values])
            panels.append(dict(title=f'{op.title()} · {title}', points=points))
    return panels


def benchmark(table, waves, stride):
    if stride:
        name = f'{STRIDE}-{waves}'
        title = f'Strided Tile · {waves} waves · Row stride'
        links = [
            {'label': f'{width} dwords · PNG', 'href': f'data/stride-{waves}-{width}.png'}
            for width in WIDTHS
        ] + [
            {'label': 'All curves · CSV', 'href': 'data/stride.csv'},
            {'label': 'Hardware counters · CSV', 'href': 'data/stride-hardware.csv'},
        ]
        groups = []
        for width in WIDTHS:
            axis = [(i, pitch, width) for i, pitch in enumerate(PITCHES)]
            groups.append({
                'title': f'{width} dwords per row · Private · Linear · Temporal',
                'slug': f'{width}-dwords',
                'xLabel': 'Row stride (B)', 'yLabel': 'Cycles',
                'xMin': 0, 'xMax': len(PITCHES)-1, 'xValues': list(range(len(PITCHES))),
                'xLabels': list(PITCHES), 'showErrors': False, 'pairedY': True, 'panels': panels_for(table, waves, axis),
            })
    else:
        name = f'{NAME}-{waves}'
        title = f'Strided Tile · {waves} waves · {SHAPES[waves]} B row pitch'
        links = [
            {'label': f'{waves} waves · PNG', 'href': f'data/tile-{waves}.png'},
            {'label': 'All curves · CSV', 'href': 'data/tile.csv'},
            {'label': 'Hardware counters · CSV', 'href': 'data/hardware-counters.csv'},
        ]
        axis = [(i, SHAPES[waves], width) for i, width in enumerate(WIDTHS, 1)]
        groups = [{
            'title': 'Private layout · 1.68 GHz equivalent cycles for time · counter cycles per wave per round',
            'xLabel': 'Dwords per row', 'yLabel': 'Cycles', 'xFormat': 'countLog2',
            'xMin': 1, 'xMax': 4, 'xValues': [1, 2, 3, 4], 'showErrors': False, 'pairedY': True,
            'panels': panels_for(table, waves, axis),
        }]
    return {
        'id': name, 'title': title,
        'description': (
            'Private tiles. Hardware and simulation use the same instrumented kernel image for timing. '
            'Time per round is the slope of wave-clock duration against 1, 8, 64 and 512 rounds, with a '
            'fitted intercept. Hardware timing uses the median of five independent processes. '
            'We convert ns to equivalent cycles at 1.68 GHz. For hardware counters, rocprofv3 profiles '
            'a separate, uninstrumented gfx942 HSACO built from the same source. For each counter, '
            'subtract the median at 64 rounds from the median at '
            '512 rounds (three runs each), then divide by 448 and the wave count. Simulation uses the '
            'same counter difference. Stall counters measure similar events at different observation points. '
            'Interpret the four-wave read with a 256 B row stride and eight dwords per row with care. '
            'TA and TD busy measured 9.55 and 20.45 cycles per wave per round in the width sweep, '
            'versus 16.50 and 25.85 in the stride sweep on another MI300X. Both measurements are shown.'
        ) + (
            ' All 576 counter samples in this row-stride study come from one MI300X. We independently '
            'remeasured the overlapping configurations, so counters can differ from the row-width study.'
            if stride else ''
        ),
        'links': links, 'groups': groups,
    }


def report(table, ui, stride=False):
    note = ('Row strides are equally spaced categories. Timing uses equivalent cycles at 1.68 GHz. '
            if stride else '')
    return {
        'version': 1, 'title': 'MI300X Strided Tile', 'models': MODELS, 'ui': ui,
        'description': note + (
            'The main curve also represents #534 on reads. The two TA experiments are outside #534. '
            'One merges reads only with at least four active dword destinations per cache line within '
            'a SIMD16 slice. The other applies the original read rule to writes.'
        ),
        'summaryDescription': (
            'Diagnostic comparison only. Missing values stay blank. Small negative differences can arise '
            'when subtracting counters from separate runs. Stall and busy cycles can overlap. '
            'Each read and write pair shares a vertical scale. '
            'No values contribute to calibration scores.'
        ),
        'provenance': {
            'time': 'MI300X v5.8.2 wave-clock reference and matching instrumented simulator images',
            'main': 'MGPUSim v5.8.2 · dbe4b3ddfebadebcc9172969b274478220d1b398',
            '#534': 'f281895f write model, equivalent to df07d623. Reads identical to main.',
            'counters': {
                'TA_TA_BUSY': 'ta_busy_cycles',
                'TD_TD_BUSY': 'td_busy_cycles',
                'TA_DATA_STALLED_BY_TC_CYCLES': 'ta_data_exit_stall_cycles',
                'TD_TC_STALL': 'td_tc_stall_cycles',
            },
            'sha256': STRIDE_INPUTS if stride else INPUTS,
        },
        'benchmarks': [benchmark(table, w, stride) for w in SHAPES],
    }


def extend(catalog, name):
    section, = (s for s in catalog['sections'] if s['title'] == 'Memory access')
    entry = {'source': f'data/{name}.json', 'ids': [f'{name}-{w}' for w in SHAPES]}
    diagnostics = section.setdefault('diagnostics', [])
    if entry not in diagnostics:
        if any(item['source'] == entry['source'] for item in diagnostics):
            raise ValueError('Conflicting tile comparison in the archive')
        diagnostics.append(entry)
    return catalog


def build(folder, output, stride=False):
    assets = {}
    inputs = STRIDE_INPUTS if stride else INPUTS
    for name, digest in inputs.items():
        data = (folder / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(f'Unreviewed file {name}')
        assets[name] = data
    ui = json.loads((output / 'report.json').read_text())['ui']
    name = STRIDE if stride else NAME
    archive = extend(json.loads((output / 'catalog.json').read_text()), name)
    table = read_table(assets['stride.csv' if stride else 'tile.csv'], stride)
    study = report(table, ui, stride)
    assets[f'{name}.json'] = json.dumps(study, ensure_ascii=False, allow_nan=False).encode()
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
    parser.add_argument('--row-stride', action='store_true', help='Use the six row strides as the X axis')
    args = parser.parse_args()
    build(args.measurements, args.output, args.row_stride)

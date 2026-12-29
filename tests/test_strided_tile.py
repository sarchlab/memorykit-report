"""Synthetic checks for the Strided Tile importer. No captures required."""

import csv
import hashlib
import io
import json
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import import_strided_tile as tile


def encode(rows):
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=rows[0].keys())
    writer.writeheader()
    writer.writerows(rows)
    return buf.getvalue().encode('utf-8-sig')


class TileTests(unittest.TestCase):
    def setUp(self):
        self.rows = [
            dict(waves=w, row_pitch_B=p, dwords_per_row=b, op=op, series=s,
                 ns_per_round=b, cycles_per_round_at_1680_MHz=b * 1.68,
                 ta_busy_per_wave_round=i, td_busy_per_wave_round=b,
                 ta_data_stall_per_wave_round=-0.01, td_tc_stall_per_wave_round='')
            for w, p in tile.SHAPES.items() for b in tile.WIDTHS
            for op, series in tile.SERIES.items() for i, s in enumerate(series) if s
        ]

    def test_groups_and_counter_mapping(self):
        table = tile.read_table(encode(self.rows[::-1]))
        report = tile.report(table, {})
        self.assertEqual(len(report['benchmarks']), 2)
        for bench in report['benchmarks']:
            group, = bench['groups']
            self.assertFalse(group['showErrors'])
            self.assertTrue(group['pairedY'])
            panels = group['panels']
            self.assertEqual(len(panels), 10)
            self.assertEqual(panels[0]['points'][0], [1, 3.36, 3.36, None, 3.36])
            self.assertEqual(panels[2]['points'][1], [2, 0, 1, None, 3])
            self.assertEqual(panels[3]['points'][1], [2, 0, 1, 2, 3])
            self.assertEqual(panels[5]['points'][3], [4, 16, 16, 16, 16])
            self.assertEqual(panels[6]['points'][0][1], -0.01)
            self.assertEqual(panels[9]['points'][1], [2, None, None, None, None])

    def test_stride_groups_keep_original_width_report_separate(self):
        rows = [dict(row, row_pitch_B=pitch, ns_per_round=pitch, cycles_per_round_at_1680_MHz=pitch*1.68)
                for row in self.rows for pitch in tile.PITCHES]
        table = tile.read_table(encode(rows[::-1]), stride=True)
        report = tile.report(table, {}, stride=True)
        for waves, bench in zip((4, 16), report['benchmarks']):
            self.assertEqual(bench['id'], f'tile-stride-{waves}')
            self.assertEqual(len(bench['groups']), 4)
            for width, group in zip((2, 4, 8, 16), bench['groups']):
                self.assertTrue(group['title'].startswith(f'{width} dwords'))
                self.assertFalse(group['showErrors'])
                self.assertTrue(group['pairedY'])
                self.assertEqual(group['xLabels'], [256, 384, 448, 512, 576, 1024])
                self.assertEqual(group['xValues'], list(range(6)))
                self.assertEqual(len(group['panels']), 10)
                for panel in group['panels']:
                    self.assertEqual(len(panel['points']), 6)
                for i, pitch in enumerate(group['xLabels']):
                    self.assertEqual(group['panels'][0]['points'][i][1], pitch*1.68)
                    self.assertEqual(group['panels'][5]['points'][i][1], width)
            self.assertEqual(len(bench['links']), 6)
        archive = {'sections': [{'title': 'Memory access', 'ids': ['read']}]}
        for name in (tile.NAME, tile.STRIDE, tile.STRIDE):
            tile.extend(archive, name)
        items = archive['sections'][0]['diagnostics']
        self.assertEqual([e['source'] for e in items], ['data/strided-tile.json', 'data/tile-stride.json'])
        with self.assertRaises(ValueError):
            tile.read_table(encode(rows[:-1]), stride=True)
        with self.assertRaises(ValueError):
            tile.read_table(encode(rows[:-1] + [dict(rows[-1], row_pitch_B=288)]), stride=True)
        with self.assertRaises(ValueError):
            tile.read_table(encode(rows))

    def test_reject_bad_rows(self):
        for change in (dict(row_pitch_B=384), dict(series='main'), dict(dwords_per_row=3),
                       dict(ta_busy_per_wave_round='nan'), dict(ns_per_round=7)):
            with self.assertRaises(ValueError):
                tile.read_table(encode([dict(self.rows[0], **change)] + self.rows[1:]))
        for rows in (self.rows[1:], self.rows + self.rows[:1]):
            with self.assertRaises(ValueError):
                tile.read_table(encode(rows))

    def test_overlay_preserves_archive_and_fails_closed(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            dest = folder / 'data'
            dest.mkdir()
            old = {'sections': [{'title': 'Memory access', 'ids': ['read']}], 'supplements': []}
            catalog = dest / 'catalog.json'
            catalog.write_text(json.dumps(old))
            (dest / 'report.json').write_text('{"ui":{}}')
            assets = {key: b'test' for key in tile.INPUTS}
            assets['tile.csv'] = encode(self.rows)
            for key, value in assets.items():
                (folder / key).write_bytes(value)
            with self.assertRaises(ValueError):
                tile.build(folder, dest)
            self.assertEqual(json.loads(catalog.read_text()), old)
            hashes = {k: hashlib.sha256(v).hexdigest() for k, v in assets.items()}
            with patch.object(tile, 'INPUTS', hashes):
                tile.build(folder, dest)
                tile.build(folder, dest)
                result = json.loads(catalog.read_text())
                self.assertEqual(len(result['sections'][0].pop('diagnostics')), 1)
                self.assertEqual(result, old)
                (dest / 'tile.csv').write_text('unrelated')
                with self.assertRaises(ValueError):
                    tile.build(folder, dest)
                self.assertEqual((dest / 'tile.csv').read_text(), 'unrelated')


if __name__ == '__main__':
    unittest.main()

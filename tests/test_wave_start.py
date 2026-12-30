"""Check that the standalone summary contains only approved single-launch fields."""

import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from import_wave_start import DEST, prepare


def fixture():
    case = {
        'stream': 'default', 'wg': 2, 'threads': 64, 'n': 2, 'span': [30, 40], 'spread': [20, 10],
        'p05': [0, 10.5], 'p10': [0, 11], 'p50': [0, 15], 'p90': [0, 19],
        'fastestStart': [0, 20], 'fastestSpan': 30, 'fastestSpread': 20,
        'sim': {'v583': {'start': [0, 20], 'span': 30}, 'pr542': None},
    }
    return {'device': 'MI300X', 'version': 1, 'date': '2001-01-01', 'cases': [case]}


class WaveStartTests(unittest.TestCase):
    def test_no_unreviewed_fields_or_paired_process_records(self):
        for container in (lambda d: d, lambda d: d['cases'][0],
                          lambda d: d['cases'][0]['sim']['v583']):
            d = fixture()
            container(d)['private'] = 'remove me'
            with self.assertRaises(ValueError):
                prepare(d)
        case = prepare(fixture())['cases'][0]
        self.assertEqual(case['spread'], [10, 20])
        self.assertEqual(case['fastestSpread'], 20)

    def test_bad_geometry_and_timing(self):
        for field, value in [('threads', 128), ('stream', 'S2'), ('span', [5, 40]),
                             ('p50', [0, 21]), ('p05', [0, float('nan')]),
                             ('fastestStart', [0, 10]), ('sim', {'v583': {'start': [10, 20]}})]:
            with self.subTest(field=field), self.assertRaises(ValueError):
                data = fixture()
                data['cases'][0][field] = value
                prepare(data)

    def test_published_summary(self):
        content = DEST.read_bytes()
        self.assertEqual(prepare(json.loads(content)), json.loads(content))


if __name__ == '__main__':
    unittest.main()

"""Validate individual points and safe refreshes without private benchmarks."""

from copy import deepcopy
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import stage_v582 as stage


def sample(duration):
    panel = {'title': 'Synthetic', 'points': [[8, 16, duration]]}
    group = {'title': 'Tests', 'panels': [panel]}
    return {
        'models': [{'id': 'hardware', 'label': 'MI300X'}, {'id': 'main', 'label': 'main · v5.8.2'}],
        'benchmarks': [{'id': 'test', 'groups': [group]}], 'provenance': {'release': stage.RELEASE},
    }


class StageTests(unittest.TestCase):
    def test_coverage_cannot_decrease(self):
        stage.validate(sample(None), sample(15), 'test')
        for duration in (None, 16, float('nan'), float('inf')):
            with self.assertRaises(ValueError):
                stage.validate(sample(15), sample(duration), 'test')
        bad = sample(15)
        bad['benchmarks'][0]['groups'][0]['panels'][0]['points'][0][1] = 17
        with self.assertRaises(ValueError):
            stage.validate(sample(15), bad, 'test')

    def test_preserve_diagnostics_and_check_before_write(self):
        with TemporaryDirectory() as tmp:
            export = Path(tmp) / 'release'
            dest = Path(tmp) / 'data'
            export.mkdir()
            dest.mkdir()
            current = sample(None)
            previous = deepcopy(current)
            previous['provenance'] = {}
            previous['models'].append({'id': 'previous', 'label': 'Previous'})
            previous['benchmarks'][0]['groups'][0]['panels'][0]['points'][0] += [19]
            catalog = {'sections': [{'diagnostics': [{'ids': ['test']}]}]}
            (dest / 'catalog.json').write_text(json.dumps(catalog))
            for name in stage.SOURCES:
                (export / name).write_text(json.dumps(current))
                (dest / name).write_text(json.dumps(previous))
            for name in stage.TABLES:
                (export / name).write_text('reference,simulation\n')
            (export / 'private.log').write_text('do not publish')
            (export / stage.SOURCES[-1]).write_text(json.dumps(previous))
            with self.assertRaises(ValueError):
                stage.stage(export, dest)
            self.assertEqual(json.loads((dest / stage.SOURCES[0]).read_text()), previous)
            (export / stage.SOURCES[-1]).write_text(json.dumps(current))
            stage.stage(export, dest)
            stage.stage(export, dest)
            self.assertFalse((dest / 'private.log').exists())
            self.assertEqual(json.loads((dest / 'catalog.json').read_text())['sections'], catalog['sections'])
            self.assertEqual(json.loads((dest / stage.SOURCES[0]).read_text()), current)


if __name__ == '__main__':
    unittest.main()

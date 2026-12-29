"""Exercise replay transforms without measured files."""

from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from import_v582 import Replay, slope


class ReplayTests(unittest.TestCase):
    def test_keep_intercept_out_of_slope(self):
        self.assertEqual(slope([1, 8, 64, 512], [104, 132, 356, 2148]), 4)
        self.assertIsNone(slope([1, 8, 64, 512], [104, None, 356, 2148]))

    def test_matching_reads_and_writes_preserve_signed_counter_differences(self):
        for kind, page in [('strided_read', 'read'), ('strided_write', 'store')]:
            plan = [
                dict(i=n, b=kind, p=dict(policy='T', waves=4, stride_B=256, rounds=n))
                for n in (1, 8, 64, 512)
            ]
            rows = {n: dict(dispatches=[[100, 300 + 595 * n * 3]]) for n in (1, 8, 64, 512)}
            rows[1]['c'] = dict(ta_write_data_stall_cycles=35)
            rows[8]['c'] = dict(ta_write_data_stall_cycles=21)
            replay = Replay(plan, rows)
            panel = {'title': '4 waves'}
            metric = {'title': 'T · TA data stall'}
            duration = {'title': 'T · cache-line stride'}
            self.assertAlmostEqual(replay.point(page, duration, panel, 2), 3)
            self.assertEqual(replay.point(page, metric, panel, 256), -0.5)
            rows.pop(512)
            self.assertIsNone(replay.point(page, duration, panel, 2))
            self.assertEqual(replay.point(page, metric, panel, 256), -0.5)
            rows.pop(8)
            self.assertIsNone(replay.point(page, metric, panel, 256))


if __name__ == '__main__':
    unittest.main()

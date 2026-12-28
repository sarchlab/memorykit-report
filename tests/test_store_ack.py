"""Data-contract tests. Generated rows never enter the measured site."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import import_store_ack as store


class StoreAckTests(unittest.TestCase):
    def setUp(self):
        self.rows = [dict(waves=w, k=k, offset=o, median_ns=30, rep1=20, rep2=10,
                          rep3=30, rep4=50, rep5=40, src='src', obj='obj')
                     for w,k,o in sorted(store.KEYS)]
        self.hw = store.index(self.rows)
        self.sim = store.index([dict(r,sim_ns=60) for r in reversed(self.rows)])

    def test_hardware_preview_is_unpaired(self):
        result = store.pair(self.hw)
        self.assertTrue(all(r['sim_ns'] is None for r in result))
        report = store.formal_report(result,None,{})
        self.assertIsNone(report['provenance']['simulator_revision'])
        self.assertEqual(report['models'][1]['label'],'Pending')

    def test_pairing_and_coverage(self):
        self.sim[7,64,2048]['sim_ns']=100
        data = store.pair(self.hw,self.sim)
        report = store.formal_report(data,'b'*40,{})
        first, second = report['benchmarks'][0]['groups']
        self.assertEqual(report['models'][1]['label'],'#540')
        self.assertEqual(len(first['panels']),7)
        self.assertEqual(first['panels'][0]['points'][0],[0,30e-6,60e-6])
        self.assertEqual(second['panels'][6]['points'][6],[6,30e-6,100e-6])
        self.assertEqual(len(data),98)
        self.assertEqual(list(data[0]),['waves','k','offset_bytes','median_ns','sim_ns'])

    def test_reject_missing_duplicate_and_unexpected(self):
        for rows in (self.rows[:-1], self.rows+[self.rows[0]],
                     self.rows[:-1]+[dict(self.rows[-1],offset=1024)]):
            with self.assertRaises(ValueError):
                store.index(rows)

    def test_reject_changed_image_invalid_timing(self):
        key = (5,8,0)
        for field,value in [('obj','different'),('src','different'),('sim_ns',0)]:
            with self.assertRaises(ValueError):
                bad=dict(self.sim)
                bad[key]=dict(bad[key],**{field:value})
                store.pair(self.hw,bad)
        self.hw[key]['median_ns']=40
        with self.assertRaises(ValueError):
            store.pair(self.hw,self.sim)

    def test_all_positions_and_equal_engine_weights(self):
        samples = {(o,r,s,b):o+r+10*s+b for o in store.OFFSETS for r in range(1,5)
                   for s in range(4) for b in range(1,65)}
        result = store.flip_report(samples,{})
        group = result['benchmarks'][0]['groups'][0]
        self.assertFalse(group['showErrors'])
        for offset,panel in zip(store.OFFSETS,group['panels']):
            self.assertEqual(panel['points'], [[b, offset+b+7.5, offset+b+27.5]
                                              for b in range(1,65)])

    def test_preserve_original_sections_and_fail_on_conflicting_l2(self):
        old = dict(title='Memory hierarchy',source='data/report.json',ids=['a'])
        config = dict(snapshot='Dec 13, 2026',sections=[old])
        store.extend(config)
        store.extend(config)
        self.assertEqual(len(config['sections']),2)
        self.assertEqual(config['sections'][0],old)
        self.assertEqual(len(config['supplements']),3)
        config['sections'][1]['source']='data/other.json'
        with self.assertRaises(ValueError):
            store.extend(config)


if __name__=='__main__':
    unittest.main()

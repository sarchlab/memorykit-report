#!/usr/bin/env python3
"""Create an entirely synthetic report without reading measurement files."""
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]

def main():
    layout = json.loads((ROOT/'examples/layout.json').read_text())
    for b in layout['benchmarks']:
        b['description'] = 'Synthetic layout demonstration for ' + b['title'] + '. All panel values are generated, and the axes and sizes are illustrative.'
        for g in b['groups']:
            xs = g.pop('xValues')
            g['xMin'], g['xMax'] = min(xs), max(xs)
            g['panels'] = [
                dict(title=title, points=[[x, 40+10*i+5*j, (40+10*i+5*j)*1.2,
                                          (40+10*i+5*j)*1.05] for j,x in enumerate(xs)])
                for i,title in enumerate(g['panels'])]
    report = dict(version=1, title='MemoryKit Report',
        description='Synthetic example. All values are generated for demonstration and are not hardware measurements or simulator results.',
        models=[dict(id='hardware',label='Hardware example',color='#b3770b'),
                dict(id='baseline',label='Baseline example',color='#4769ac'),
                dict(id='candidate',label='Candidate example',color='#16846b')],
        summaryDescription='Errors use paired points from every chart in a benchmark. Mean relative error averages |simulation − hardware| / |hardware|. Max error is the largest value. Missing values and zero-valued hardware points are excluded. Very small hardware counters can produce large percentages.',
        ui=dict(mean='Mean',max='Max',meanRelativeError='Mean relative error',maxError='Max error',
                backToTop='↑ Back to top',nextBenchmark='Next benchmark ↓',lastBenchmark='Last benchmark',
                navigation='Benchmarks',pairedPoints='paired points'),
        benchmarks=layout['benchmarks'])
    out=ROOT/'site/examples/report.json'
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(report,separators=(',',':'),allow_nan=False)+'\n')
    print('Generated synthetic report:',out)

if __name__=='__main__':
    main()

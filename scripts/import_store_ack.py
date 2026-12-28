#!/usr/bin/env python3
"""Build a scoped Store Ack Latency overlay for the MemoryKit archive."""
import argparse
import csv
import hashlib
import io
import itertools
import json
import math
from pathlib import Path
import re
from statistics import median
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parents[1]
NAME = 'store-ack-latency'
ATT = 'store-ack-att'
BENCHMARK_REVISION = '22fab13001abceffec80d3f2c96acdfe7f0c06c6'
# Only the audited #272 capture and reviewed #187 artifacts belong to this overlay.
INPUTS = {
    'formal/hardware.csv': '5a2f326a4bb49400a6e98f4e51b5451b1c13f207a0a3151529010fc2baa575f5',
    'series.csv': '3947bb3a10df9b4f1ada88ca23f07960012fc455be6ab161fc74f6c855ac08f8',
    'figures/compare.png': 'd857edc62fa8fa339623dafb715e07074f9b45cdcb5a2c76ce7863c5d3276d1f',
    'figures/all49.png': '2547c29b3d1421216f6a7e6031f01f49f2f86fe90f7ced420750efc057692fed',
}
WAVES = range(1, 8)
BURSTS = [1, 2, 4, 8, 16, 32, 64]
OFFSETS = [0, 2048]
KEYS = set(itertools.product(WAVES, BURSTS, OFFSETS))
HARDWARE = dict(id='mi300x', label='MI300X', color='#b3770b')


def check(ok, message):
    if not ok:
        raise ValueError(message)


def rows(blob):
    return csv.DictReader(io.StringIO(blob.decode('utf-8-sig')))


def index(records, revision=None):
    result = {}
    for r in records:
        key = tuple(int(r[k]) for k in ('waves', 'k', 'offset'))
        check(key in KEYS and key not in result, f'Unexpected or duplicate case {key}')
        if revision is not None:
            check(r.get('simulator_sha') == revision, f'Simulator revision mismatch {key}')
        result[key] = r
    check(set(result) == KEYS, 'Expected exactly 98 configurations')
    return result


def pair(hw, sim=None):
    """Validate before publishing anything. Empty simulator fields mean pending."""
    output = []
    for w, k, offset in sorted(KEYS):
        key = (w, k, offset)
        row = hw[key]
        samples = [int(row[f'rep{i}']) for i in range(1, 6)]
        ns = int(row['median_ns'])
        check(min(samples) > 0 and median(samples) == ns, f'Invalid hardware median {key}')
        duration = None
        if sim is not None:
            other = sim[key]
            for field in ('src', 'obj'):
                check(other[field] == row[field], f'{field} mismatch {key}')
            duration = int(other['sim_ns'])
            check(duration > 0, f'Nonpositive simulation {key}')
        output.append(dict(waves=w, k=k, offset_bytes=offset, median_ns=ns, sim_ns=duration))
    return output


def diagnostic(records):
    # Keep means separate from their constituent path classes. The control
    # chooses an orientation only for the latter, never for the pooled mean.
    output, means = [], {}
    for row in records:
        w, k, tail = int(row['waves']), int(row['k']), row['tail']
        values = [float(row[f]) for f in ('HW','AB','ref')]
        count = int(row['count'])
        check(all(math.isfinite(v) and v > 0 for v in values), 'Invalid wait cycles')
        if tail == 'all':
            check(count == w * 63 * 512 // k, 'Wrong wait count')
            means[w,k] = values
        output.append(dict(waves=w, k=k, offset_bytes=2048, tail=tail, waits=count,
                           att_cycles=values[0], ab_cycles=values[1], ref_cycles=values[2]))
    check(len(output) == 217 and set(means) == set(itertools.product(WAVES,BURSTS)),
          'Incomplete diagnostic')
    return output, means


def group(title, ylabel, values, timing=True):
    # countLog2 takes exponents and the renderer displays literal K values.
    panels = [dict(title=f'{w} wave' + ('s' if w>1 else ''),
                   points=[[i, *values(w,k)] for i,k in enumerate(BURSTS)]) for w in WAVES]
    result = dict(title=title, xLabel='Stores per wait (K)', xFormat='countLog2',
                  xMin=0, xMax=6, xValues=list(range(7)), yLabel=ylabel, panels=panels)
    if timing:
        result['errorMetric'] = 'symmetric-time'
    else:
        result['showErrors'] = False
    return result


def link(label, path):
    return dict(label=label, href=path)


def formal_report(data, revision, ui):
    times = {(r['waves'],r['k'],r['offset_bytes']): [r['median_ns']/1e6,
             r['sim_ns']/1e6 if r['sim_ns'] else None] for r in data}
    title = 'Store Ack Latency'
    simulator = '#540' if revision else 'Pending'
    status = (f'MGPUSim #540 at {revision[:10]} replays the same instrumented objects.'
              if revision else 'Simulation is pending. Only MI300X measurements are available.')
    b = dict(id=NAME, title=title, description=(
        'One workgroup, 1–7 wave64 waves. Each wave writes its own 512 KiB region 64 times '
        '(32 MiB total per wave) and waits after every K stores. Offsets are relative to a '
        '2 MiB aligned virtual base. Median of five independent processes per configuration. '
        'For each launch, subtract the earliest wave start from the latest wave end. '
        'Exclude the two surrounding copies. The span includes the entire store kernel.'),
        links=[link('98 configurations (CSV)',f'data/{NAME}.csv'),
               link('Separate ATT diagnostic · 2 KiB',f'?report=data/{ATT}.json')],
        groups=[group(label, 'Kernel span (ms)', lambda w,k: times[w,k,offset])
                for offset,label in zip(OFFSETS,['Offset 0 B','Offset 2 KiB'])])
    return dict(version=1, title=title, synthetic=False, ui=ui, benchmarks=[b],
                description='MI300X · ROCm 10.2 · gpu_benchmarks #272. ' + status,
                provenance=dict(benchmark_revision=BENCHMARK_REVISION, simulator_revision=revision,
                                timer='wave-clock', repetitions=5, unit='ms'),
                models=[HARDWARE,dict(id='pr540',label=simulator,color='#16846b')],
                summaryDescription='Chart errors divide the absolute difference by the shorter '
                'positive duration. Overview errors divide by the hardware duration.')


def diagnostic_report(means, ui):
    b = dict(id=ATT, title='Store waits · ATT study #187',
             description='XCD 6, SE 3, CU 0. Each wave writes 512 KiB per sweep. Mean duration '
             'of s_waitcnt vmcnt(0) over sweeps 2–64, weighted by wait count. ATT uses trace '
             'cycles and simulations use CU cycles. N and F in the CSV are hypothetical paths. '
             'A separate K=8 control orients hardware groups for each wave count. This choice '
             'does not change the overall means.',
             groups=[group('Offset 2 KiB · sweeps 2–64','Mean wait (cycles)',
                           lambda w,k: means[w,k],False)],
             links=[link('Return to kernel spans',f'?report=data/{NAME}.json'),
                    link('Batch waits (CSV)',f'data/{ATT}.csv'),
                    link('Mean waits (PNG)',f'data/{ATT}-compare.png'),
                    link('49 route comparisons (PNG)',f'data/{ATT}-all49.png')])
    return dict(version=1, title=b['title'], ui=ui, synthetic=False, benchmarks=[b],
                description='Earlier experiment #187, with matching diagnostic binaries. '
                'Both interconnect models are experimental. Independent of #540 and release calibration.',
                models=[dict(HARDWARE,label='MI300X ATT'),dict(id='ab',label='A+B',color='#16846b'),
                        dict(id='ref',label='Original',color='#754ca7')],
                summaryDescription='These per-batch wait cycles are excluded from the kernel-span score.')


def extend(catalog):
    original = 'Dec 13, 2026'
    check(catalog['snapshot'] in (original, 'Dec 13 + 28, 2026'), 'Unexpected archive version')
    catalog['snapshot'] = 'Dec 13 + 28, 2026'
    catalog['description'] = ('Historical MI300X results. Main and #451 refer to Dec 13. '
                              'The Dec 28 L2 study is separate from v5.8.2.')
    for key, item in (
        ('sections',dict(title='L2', source=f'data/{NAME}.json', ids=[NAME],
                         description='Separate kernel-span and ATT studies. ' +
                         'The offsets probe address sensitivity. These data cannot identify physical L2 partitions.')),
        ('supplements',dict(title='L2', source=f'data/{ATT}.json'))):
        entries = catalog.setdefault(key,[])
        for i,entry in enumerate(entries):
            if entry['title']=='L2':
                check(entry['source']==item['source'] and entry.get('ids')==item.get('ids'),
                      'Refusing to overwrite another L2 study')
                entries[i]=item
                break
        else:
            entries.append(item)
    return catalog


def write_csv(path, data):
    with path.open('w',newline='',encoding='utf-8') as stream:
        writer=csv.DictWriter(stream,fieldnames=list(data[0]))
        writer.writeheader()
        writer.writerows(data)


def build(folder, output, revision=None):
    blobs = {}
    for name,digest in INPUTS.items():
        blobs[name] = (folder/name).read_bytes()
        check(hashlib.sha256(blobs[name]).hexdigest()==digest, f'Unexpected {name}')
    sim = None
    if revision is not None:
        check(re.fullmatch('[0-9a-f]{40}',revision), 'Expected full simulator commit')
        sim=index(rows((folder/'formal/sim.csv').read_bytes()), revision)
    target = output/f'{NAME}.json'
    if target.exists() and not revision:
        check(not json.loads(target.read_text())['provenance']['simulator_revision'],
              'Refusing to replace paired measurements with a preview')
    data = pair(index(rows(blobs['formal/hardware.csv'])), sim)
    waits, means = diagnostic(rows(blobs['series.csv']))
    catalog = extend(json.loads((output/'catalog.json').read_text()))
    ui = json.loads((output/'report.json').read_text())['ui']
    # Stage the allowlisted output and switch the local index last.
    with TemporaryDirectory(dir=output.parent) as tmp:
        stage = Path(tmp)
        write_csv(stage/f'{NAME}.csv',data)
        write_csv(stage/f'{ATT}.csv',waits)
        for stem in ['compare','all49']:
            (stage/f'{ATT}-{stem}.png').write_bytes(blobs[f'figures/{stem}.png'])
        for stem,report in [(NAME,formal_report(data,revision,ui)), (ATT,diagnostic_report(means,ui))]:
            (stage/f'{stem}.json').write_text(json.dumps(report,allow_nan=False)+'\n')
        for path in stage.iterdir():
            path.replace(output/path.name)
        path = stage/'catalog.json'
        path.write_text(json.dumps(catalog,indent=2,ensure_ascii=False)+'\n')
        path.replace(output/path.name)
    print('Store Ack Latency:',len(data),'hardware,',len(sim or {}),'simulation,',len(means),'ATT means')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder',type=Path,help='Audited experiment folder containing formal/ and figures/')
    parser.add_argument('--out',type=Path,default=HERE/'site/data')
    mode=parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--hardware-only',action='store_true')
    mode.add_argument('--sim-revision',help='Full audited #540 revision for formal/sim.csv')
    args=parser.parse_args()
    build(args.folder,args.out,args.sim_revision)

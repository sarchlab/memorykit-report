"""Validate the public single-launch summary and sort the two distributions independently."""

from argparse import ArgumentParser
from datetime import date
import json
import math
from pathlib import Path
import re

DEST = Path(__file__).resolve().parents[1] / 'site/studies/single-wave.json'
MODELS = {'v583', 'pr542'}
CURVES = ('p05', 'p10', 'p50', 'p90', 'fastestStart')


def check(condition, reason):
    if not condition:
        raise ValueError(reason)


def fields(obj, required, optional=()):
    check(isinstance(obj, dict) and set(required) <= obj.keys() <= set(required) | set(optional),
          'Unexpected or missing field')


def numeric(value):
    return type(value) in (float, int) and math.isfinite(value) and value >= 0


def samples(values, size):
    check(isinstance(values, list) and len(values) == size and all(map(numeric, values)),
          'Expected one non-negative duration per sample or wave')


def prepare(data):
    """Accept only known fields. No provenance strings, paths or raw per-process traces."""
    fields(data, ['version', 'device', 'date', 'cases'], ['imageSha256', 'commits'])
    check(type(data['version']) is int and data['version'] == 1 and data['device'] == 'MI300X',
          'Expected a version 1 MI300X summary')
    check(date.fromisoformat(data['date']).isoformat() == data['date'], 'Expected YYYY-MM-DD')
    if 'imageSha256' in data:
        check(re.fullmatch('[0-9a-f]{64}', data['imageSha256']), 'Expected an image SHA-256')
    commits = data.get('commits', {})
    fields(commits, [], MODELS)
    for sha in commits.values():
        check(re.fullmatch('[0-9a-f]{40}', sha), 'Expected a full simulator commit ID')

    seen = set()
    check(isinstance(data['cases'], list) and data['cases'], 'No launches')
    for c in data['cases']:
        fields(c, ['stream', 'wg', 'threads', 'n', 'spread', 'span', 'fastestSpan',
                   'fastestSpread', *CURVES], ['sim'])
        check(c['stream'] in ('default', 'explicit'), 'Unsupported stream')
        check(all(type(c[k]) is int and c[k] > 0 for k in ('wg', 'threads', 'n')),
              'Invalid launch dimensions or count')
        key = (c['stream'], c['wg'], c['threads'])
        check(key not in seen, 'Duplicate geometry for the same stream')
        seen.add(key)
        count = c['wg'] * ((c['threads'] + 63) // 64)
        for name in CURVES:
            samples(c[name], count)
        for values in zip(c['p05'], c['p10'], c['p50'], c['p90']):
            check(tuple(sorted(values)) == values, 'Percentiles out of order')
        for name in ('span', 'spread'):
            samples(c[name], c['n'])
            # Distribution ranks carry no launch IDs and cannot reconstruct the pairings.
            c[name].sort()
        check(all(a <= b for a, b in zip(c['spread'], c['span'])), 'Spread exceeds span')
        check(numeric(c['fastestSpan']) and numeric(c['fastestSpread']) and
              c['fastestSpan'] == c['span'][0] and min(c['fastestStart']) == 0 and
              max(c['fastestStart']) == c['fastestSpread'] <= c['fastestSpan'] and
              c['fastestSpread'] in c['spread'], 'Inconsistent fastest trace')
        if c.get('sim') is None:
            continue
        fields(c['sim'], [], MODELS)
        for sim in c['sim'].values():
            if sim is None:
                continue
            fields(sim, ['start'], ['span'])
            samples(sim['start'], count)
            check(min(sim['start']) == 0, 'Simulated delays must start at zero')
            if sim.get('span') is not None:
                check(numeric(sim['span']) and max(sim['start']) <= sim['span'], 'Invalid simulator span')
    return data


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('summary', type=Path, help='Reviewed single-wave summary JSON')
    args = parser.parse_args()
    data = prepare(json.loads(args.summary.read_bytes()))
    DEST.parent.mkdir(exist_ok=True)
    DEST.write_text(json.dumps(data, separators=(',', ':'), allow_nan=False) + '\n')

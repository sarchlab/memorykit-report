"""Rebuild the December 13 archive against the v5.8.2 SLAIM #186 replay.

The frozen input archive is separate from both the replay directory and the
destination. No process is launched, no network connection is needed, and
only the re-rendered JSON and six paired CSV files go into the destination.
"""
import argparse
import collections
import csv
import gzip
import hashlib
import io
import json
import math
import re
from pathlib import Path

SHA = "dbe4b3ddfebadebcc9172969b274478220d1b398"
LABEL = "main · v5.8.2"
PS_PER_CYCLE = 595
PLAN_HASHES = {
    "inputs/plan.gz": "f80f36b040a977462ee50f900533f6fffb5cac6dc97cf2dc8d609df502838953",
    "inputs/hashes.json": "7a68c79b16ba6aa6d90f2f1f25b9f0226258858cb0ef9323fc434b3eb277995f",
    "inputs/run.py": "d7f9a7429aaad1597495eea24fcac528b214366201900daf01cf931d065725eb",
    "snapshot.json": "85c6c864b46085f21f8368713156229496d1bacdefe664de2371450962a058b7",
}
ARCHIVE_HASHES = {
    "report.json": "00601553e154a98f24a7e93aa9724d3bb9fd1aacb99af6775c6761a28a347cd1",
    "launch.json": "2a749e44eaa2657260f73eeb07ff56d0692203ce9ff225652dc73f8b0107cff8",
    "cu.json": "b66f41e1730f9e21ebdb38769ed769063bd6183b0cca1f1d525ba5e6bc178f14",
    "empty-kernel-scoped.json": "a458425ae21f4325a97a89cc8c3d9fc6f8643ab90759002d6ec2c287bb94982a",
}
CSV_HASHES = {
    "empty-kernel-relaunch.csv": "df7529cbbfd406733c9326cf6cef55ae1059f4d6362b8604e79b7cd57ed0b8bc",
    "empty-kernel-release-fence.csv": "dcad2a2b7c9025d36f9b1fffc0793d30c152da13c01bf02c78e2585f90044ab9",
    "empty-kernel-scoped-paired.csv": "2d4e041dc1587dbdbd708ccc46081f4bff0477d7a7a2bcbb8bacacbe1450bfc4",
    "instruction-page-paired.csv": "777e57e007367ae74df3f2401e96dab73cce24c95ed03c4767c3ea6f60c9f1a4",
    "instruction-page-slopes.csv": "1a6f500545ec38c7eb229384a38f452b87832459bbff6a319d18c000c98da2a0",
    "instruction-startup-paired.csv": "9936603dff01c78cefe2aa92f7cea2b4436322fddedfaac7464ffc526684ded6",
}
COUNTERS = {
    "TA busy": "ta_busy_cycles", "TA address stall": "ta_address_stall_cycles",
    "TA data stall": "ta_write_data_stall_cycles", "TD busy": "td_busy_cycles",
    "TD cache stall": "td_tc_stall_cycles",
}
SCANS = {
    "H2D A → read A": "after_h2d", "Read A → read A": "after_read",
    "Read A → GPU write A → read A": "after_read_write",
    "Read A → GPU write B → read A": "after_read_write_b",
    "Read A → H2D A → read A": "after_read_h2d_a",
    "Read A → H2D B → read A": "after_read_h2d_b",
}
CONDITIONS = ("same_pc", "same_region", "different_region")


def check(ok, detail):
    if not ok:
        raise ValueError(str(detail))


def checked_files(root, digests):
    for name, expected in digests.items():
        check(hashlib.sha256((root/name).read_bytes()).hexdigest() == expected, name)


def load_replay(root):
    checked_files(root, PLAN_HASHES)
    hashes = json.loads((root/"inputs/hashes.json").read_bytes())
    plan = json.loads(gzip.decompress((root/"inputs/plan.gz").read_bytes()))
    tasks = json.loads((root/"snapshot.json").read_bytes())
    index = {t["i"]: t for t in plan}
    expected = {t["id"]: list(map(int, t["command"].split("run.py ")[1].split()))
                for t in tasks}
    issued = [i for chunk in expected.values() for i in chunk]
    check(len(expected) == 5369 and len(index) == len(issued) == 34909 and
          set(issued) == set(index), "inconsistent replay manifest")
    valid, failed = {}, set()
    for path in sorted((root/"outputs").iterdir()):
        if not path.name.isdecimal():
            continue
        rows = json.loads(path.read_bytes())
        ids = [r["i"] for r in rows]
        check(ids == expected[int(path.name)], "incomplete or mixed task " + path.name)
        for r in rows:
            i = r["i"]
            task = index[i]
            binary = task["b"].replace("empty_kernel_scoped", "empty_kernel")
            check(r["sha"] == SHA and r["binary"] == hashes[r["platform"]][binary], i)
            if "error" in r:
                failed.add(i)
                continue
            ds = r["dispatches"]
            check(ds and all(len(d) == 9 and d[-1] > d[-2] >= 0 for d in ds), i)
            check(ds[task.get("dispatch", -1)][-2:] == [r["start"], r["end"]], i)
            if "sig" in task:
                sig = task["sig"]
                check(len(ds) == 1 and ds[0][1:7] == sig[1:] and
                      (ds[0][0] == sig[0] or (ds[0][0], sig[0]) ==
                       ("byte_load_coalescing", "strided_access")), i)
            if "names" in task:
                check([d[0] for d in ds] == task["names"], i)
            if "geometries" in task:
                check([d[1:7] for d in ds] == task["geometries"], i)
            if task["diag"]:
                check(r["c"] and all(math.isfinite(v) for v in r["c"].values()), i)
            valid[i] = r
    return plan, valid, failed


def key(t):
    b = t["b"]
    if t.get("kind") == "instruction":
        return (b, *(a.split("=", 1)[1] for a in t["args"]))
    if "key" in t:
        return (b, *t["key"])
    fields = {
        "strided_read": "policy waves stride_B rounds",
        "strided_write": "policy waves stride_B rounds",
        "cu_grid": "program workgroups", "cu_loop": "program waves_per_group rounds",
        "cu_vmem": "operation pattern shape rounds",
        "global_memory_concurrency": "op grid bytes",
        "grouped_memory_access": "operation instruction_stride_bytes group_stride_bytes ops_per_group num_groups",
        "wide_memory": "operation num_waves dwords_per_lane lane_stride_bytes rounds",
        "sustained_memory": "operation num_waves burst footprint instructions_per_lane",
        "baselineprobe": "symbol waves count",
    }
    return (b, *(t["p"][k] for k in fields[b].split()))


def slope(xs, ys):
    if any(y is None for y in ys):
        return None
    center = sum(xs)/len(xs)
    return sum((x-center)*y for x, y in zip(xs, ys))/sum((x-center)**2 for x in xs)


def first_int(label):
    return int(re.search(r"\d+", label.replace(",", ""))[0])


class Replay:
    def __init__(self, plan, valid):
        self.ids = {key(t): t["i"] for t in plan}
        check(len(self.ids) == len(plan), "duplicate case coordinates")
        self.pointer = {tuple(t["key"][:2]): t["key"][2] for t in plan
                        if t["b"] == "pointer_chasing_vector"}
        self.valid, self.used = valid, set()

    def row(self, *coords):
        i = self.ids[coords]
        self.used.add(i)
        return self.valid.get(i)

    def ns(self, *coords, launch=-1, divisor=1):
        r = self.row(*coords)
        if r:
            d = r["dispatches"][launch]
            return (d[-1] - d[-2]) / (1000*divisor)

    def fit(self, *coords, xs=(1, 8, 64, 512), divisor=1):
        ys = [self.ns(*coords, n) for n in xs]
        value = slope(xs, ys)
        if value is not None:
            return value/divisor

    def throughput(self, coords, payload):
        duration = self.fit(*coords, xs=(64, 128, 256, 512))
        if duration and duration > 0:
            return payload * PS_PER_CYCLE / (duration*1000)

    def point(self, b, group, panel, x):
        g, p = group["title"], panel["title"]
        if b in ("read", "store"):
            policy, metric = g.split(" · ", 1)
            w = first_int(p)
            stride = int(x)*(128 if "cache-line" in metric else 1)
            coords = ("strided_read" if b == "read" else "strided_write", policy, w, stride)
            if metric in COUNTERS:
                samples = [self.row(*coords, n) for n in (1, 8)]
                counter = COUNTERS[metric]
                if all(r and counter in (r["c"] or {}) for r in samples):
                    return (samples[1]["c"][counter]-samples[0]["c"][counter])/(7*w)
                return None
            cycles = self.fit(*coords, divisor=PS_PER_CYCLE/1000)
            if metric == "effective bandwidth":
                return w*256/cycles if cycles and cycles > 0 else None
            return cycles
        if b in ("wide-read", "wide-write"):
            op = b.split("-")[1]
            if g.startswith("Fixed 1 KiB"):
                if p == "Sequential order":
                    return self.throughput(("sustained_memory", op, x, 0, "per_group"), x*1024)
                return self.throughput(("baselineprobe", f"perm_{op}_p{first_int(p)}", x), x*1024)
            if g.startswith("Contiguous dwords"):
                return self.throughput(("baselineprobe", f"stream_{op}_dword", x), x*256)
            w = first_int(p)
            if g.startswith("dwordx4"):
                foot = "per_group" if "/ workgroup" in g else "per_wave"
                burst = 0 if "wait only at the end" in g else x
                return self.throughput(("sustained_memory", op, w, burst, foot), w*1024)
            stride = 4*x if g.startswith("Contiguous") else first_int(g)
            cycles = self.fit("wide_memory", op, w, x, stride, divisor=PS_PER_CYCLE/1000)
            if "bandwidth" in g:
                return w*256*x/cycles if cycles and cycles > 0 else None
            return cycles
        if b == "grouped":
            return self.fit("grouped_memory_access", g.split()[0].lower(), first_int(p),
                            first_int(g), int(x), xs=(64, 128, 256, 512))
        if b == "concurrency":
            return self.ns("global_memory_concurrency", g.split()[0].lower(), p,
                           round(x*1048576), divisor=1000)
        if b == "grid":
            return self.ns("cu_grid", p, x, divisor=1000)
        if b == "loop":
            return self.ns("cu_loop", g, first_int(p), x, divisor=1000)
        if b == "vmem":
            return self.ns("cu_vmem", *g.split(" · "), p, x, divisor=1000)
        if b == "memory-level-bandwidth":
            mib = round(2**(x-20))
            coords = ("memory_level_bandwidth", g.split()[0].lower(),
                      "device_scope" if "device scope" in g else "default",
                      g.split()[-2], str(first_int(p)), str(mib))
            t2, t4 = (self.ns(*coords, n) for n in ("2", "4"))
            if t2 and t4 and t4 > t2:
                return 2*math.ceil(128/mib)*mib*1048576 / ((t4-t2)*1000)
            return None
        if b == "sequential-memory-scan":
            size = round(2**x)
            return self.ns("sequential_memory_scan", size, SCANS[p], divisor=size//128)
        if b == "pointer-chasing-vector":
            lanes, size = first_int(p), round(2**x)
            count = self.pointer[lanes, size]
            return self.ns("pointer_chasing_vector", lanes, size, count, divisor=count)
        if b == "h2d-overwrite":
            state, grid = g.split(" · ")
            return self.ns("h2d_overwrite", state, "same" if p.endswith("A") else "other",
                           grid, str(int(x)), launch=-2 if p.startswith("First") else -1,
                           divisor=1000)
        if b == "empty-kernel-relaunch":
            return self.ns("empty_kernel", "each" if "each" in g else "end", "",
                           first_int(g), first_int(p), launch=x-1)
        if b == "empty-kernel-release-fence":
            return self.ns("empty_kernel", "each" if "each" in g else "end", p.lower(),
                           1, 128, launch=x-1)
        if b.startswith("empty-kernel-"):
            scope, sync = b.split("-")[-2:]
            return self.ns("empty_kernel_scoped", first_int(g), x, sync, p.split()[0],
                           scope, launch=first_int(p)-1)
        if b == "code-fetch-latency":
            return self.ns("code_fetch_latency", str(round(2**x)), str(first_int(p)))
        if b == "instruction-startup" and g.startswith("Target kernel"):
            return self.ns("instruction_startup", CONDITIONS[x-1])
        if b.startswith("instruction-") and group["yLabel"] in ("Events / dispatch", "Cycles"):
            return None  # Job 186 captured neither fetch counters nor ATT issue times.
        if b == "instruction-pointer-chase":
            blocks = round(2**x/64)
            coords = ("instruction_pointer_chase", str(blocks), p.split()[0].lower())
            if g == "Kernel duration":
                return self.ns(*coords, str(first_int(p)))
            return self.branch_latency(coords, blocks)
        if b == "instruction-page-chase":
            coords = ("instruction_page_chase", str(x), str(first_int(p)*1024))
            if g.startswith("Kernel duration"):
                return self.ns(*coords, str(first_int(g)))
            return self.branch_latency(coords, 64)
        raise ValueError((b, g, p, x))

    def branch_latency(self, coords, hops):
        passes = (1, 2, 4, 8)
        value = slope(passes, [self.ns(*coords, str(n)) for n in passes])
        if value is not None:
            return value/hops

    def update_csv(self, name, row):
        idx = int(row.get("launch", "1"))-1
        if name == "empty-kernel-relaunch":
            coords = ("empty_kernel", row["sync_mode"], "", int(row["num_blocks"]), int(row["block_size"]))
            r = self.row(*coords) if coords in self.ids else None
            row["simulator_ns"] = self.ns(*coords, launch=idx) if r else None
            row["simulator_inter_dispatch_gap_ns"] = None
            if r and idx:
                ds = r["dispatches"]
                row["simulator_inter_dispatch_gap_ns"] = max(0, ds[idx][-2]-ds[idx-1][-1])/1000
        elif name == "empty-kernel-release-fence":
            row["simulator_ns"] = self.ns("empty_kernel", row["sync_mode"], row["release_fence"],
                                          1, 128, launch=idx)
        elif name == "empty-kernel-scoped-paired":
            row["mgpusim_ns"] = self.ns("empty_kernel_scoped", int(row["num_blocks"]),
                                        int(row["block_size"]), row["sync_mode"],
                                        row["launch_sequence"], row["fence_scope"], launch=idx)
        elif name == "instruction-startup-paired":
            row["simulator_ns"] = self.ns("instruction_startup", row["conditioner"])
        else:
            coords = ("instruction_page_chase", row["code_regions"], row["region_spacing_bytes"])
            row["simulator_ns"] = (self.ns(*coords, row["passes"]) if "passes" in row
                                   else self.branch_latency(coords, 64))


def generate(archive, root):
    checked_files(archive, ARCHIVE_HASHES)
    checked_files(archive, CSV_HASHES)
    plan, valid, failed = load_replay(root)
    sim = Replay(plan, valid)
    counts = dict(total=len(plan), done=len(valid), failed=len(failed),
                  pending=len(plan)-len(valid)-len(failed))
    print("SLAIM #186 configurations", counts)
    outputs = {}
    for name in ARCHIVE_HASHES:
        report = json.loads((archive/name).read_bytes())
        report["models"] = [report["models"][0], dict(report["models"][1], label=LABEL)]
        report["progress"] = {"main": counts}
        report["provenance"] = {k:v for k,v in report["provenance"].items()
                                if k in ("hardware", "measurement_commit")}
        report["provenance"].update(release=SHA, version="v5.8.2", slaim_job=186,
                                    timing="whole-dispatch", mi300x_xcd_skew=True)
        report["description"] = ("Archived MI300X measurements and MGPUSim v5.8.2. "
                                 "The replay uses whole-dispatch timing. Missing results stay blank.")
        if name == "empty-kernel-scoped.json":
            report["description"] += (" Hardware durations are medians of seven kernel-only traces "
                                      "with the vector-add warmer.")
        for bench in report["benchmarks"]:
            b = bench["id"]
            bench.pop("modelLabels", None)
            if b in ("read", "store"):
                note = ("Archived TA data stall uses ta_write_data_stall_cycles. "
                        "The separate Tile experiment uses ta_data_exit_stall_cycles "
                        "at a different observation point. Counter differences may be negative "
                        "when the eight-round run records fewer stalls than the one-round run.")
                bench["description"] += " " + note
                report["provenance"]["ta_data_stall"] = note
            if b == "memory-level-bandwidth":
                bench["description"] = "Four-wave" + bench["description"].split("Four-wave", 1)[1]
            if b.startswith("instruction-"):
                bench["description"] += (" This replay did not collect instruction-fetch counters "
                                         "or wave-to-issue timing.")
            total, used = 0, 0
            for group in bench["groups"]:
                for panel in group["panels"]:
                    for point in panel["points"]:
                        value = sim.point(b, group, panel, point[0])
                        point[2:] = [value]
                        total += 1
                        used += value is not None
            print(name, b, used, "/", total)
        body = json.dumps(report, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
        check("#451" not in body and "pr451" not in body, name)
        outputs[name] = body.encode()
    for stem in ("empty-kernel-relaunch", "empty-kernel-release-fence", "empty-kernel-scoped-paired",
                 "instruction-page-paired", "instruction-page-slopes", "instruction-startup-paired"):
        name = stem+".csv"
        dest = io.StringIO()
        with (archive/name).open(newline="", encoding="utf8") as f:
            reader = csv.DictReader(f)
            writer = csv.DictWriter(dest, reader.fieldnames)
            writer.writeheader()
            for row in reader:
                sim.update_csv(stem, row)
                writer.writerow(row)
        outputs[name] = dest.getvalue().encode()
    unused = collections.Counter(t["b"] for t in plan if t["i"] not in sim.used)
    # The archive drops the two 2-WG relaunch checks. The marginal
    # bandwidth formula uses 2 and 4 passes and omits the 1-pass controls.
    check(unused == {"empty_kernel": 2, "memory_level_bandwidth": 1080}, unused)
    print("Not needed for displayed metrics", dict(unused))
    return outputs


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("archive", type=Path, help="unchanged original site/data directory")
    p.add_argument("replay", type=Path, help="local #186 directory with inputs, snapshot.json, outputs")
    p.add_argument("output", type=Path, help="separate staging directory")
    args = p.parse_args()
    check(args.output.resolve() not in (args.archive.resolve(), args.replay.resolve()), "use a staging directory")
    outputs = generate(args.archive, args.replay)
    args.output.mkdir(parents=True, exist_ok=True)
    for name, body in outputs.items():
        tmp = args.output/(name + ".tmp")
        tmp.write_bytes(body)
        tmp.replace(args.output/name)


if __name__ == "__main__":
    main()

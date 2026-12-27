"""Strict, cross-platform verification of the SIH1372 Research 03 reproduction.

The original scripts in research/source are run unchanged in a temporary copy (so committed evidence is never
overwritten). Every output CSV is then compared with the committed file:

* PASS requires every row and every cell to be textually identical after decoding (no numeric tolerance).
* Byte differences that are only line endings (CRLF vs LF) or a UTF-8 BOM are reported as formatting notes,
  because they depend on how a checkout stores text, not on the research.
* Any other difference fails and is printed with file, row and column.

Usage: python research/verify_reproduction.py [--require-crosscheck]   (exit code 0 = reproduced)
"""
from __future__ import annotations

import csv
import io
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "source"
OUTPUTS = ["results.csv", "sensitivity.csv", "portfolios.csv", "challenge.csv", "case_checks.csv"]


def rows(data: bytes):
    text = data.decode("utf-8-sig")
    return list(csv.reader(io.StringIO(text, newline="")))


def compare(name: str, committed: bytes, produced: bytes) -> list[str]:
    a, b = rows(committed), rows(produced)
    problems = []
    if len(a) != len(b):
        problems.append(f"{name}: {len(a)} committed rows vs {len(b)} reproduced rows")
    for i, (ra, rb) in enumerate(zip(a, b, strict=False), start=1):
        if ra != rb:
            for j in range(max(len(ra), len(rb))):
                ca = ra[j] if j < len(ra) else "<missing>"
                cb = rb[j] if j < len(rb) else "<missing>"
                if ca != cb:
                    problems.append(f"{name} row {i} col {j + 1}: committed {ca!r} != reproduced {cb!r}")
    return problems


def formatting_note(name: str, committed: bytes, produced: bytes) -> str | None:
    if committed == produced:
        return None
    norm = lambda d: d.removeprefix(b"\xef\xbb\xbf").replace(b"\r\n", b"\n")  # noqa: E731
    if norm(committed) == norm(produced):
        return f"{name}: identical content; only line endings or BOM differ (checkout formatting)"
    return None


def main() -> int:
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp) / "source"
        shutil.copytree(SOURCE, work)
        run = subprocess.run([sys.executable, "reproduce.py"], cwd=work, capture_output=True, text=True)
        if run.returncode != 0:
            print(run.stdout, run.stderr, sep="\n")
            print("FAIL: reproduce.py exited with", run.returncode)
            return 1
        failures, notes = [], []
        for name in OUTPUTS:
            committed, produced = (SOURCE / name).read_bytes(), (work / name).read_bytes()
            failures += compare(name, committed, produced)
            note = formatting_note(name, committed, produced)
            if note:
                notes.append(note)
        try:
            import numpy  # noqa: F401
            import scipy  # noqa: F401

            cross = subprocess.run([sys.executable, "crosscheck.py"], cwd=work, capture_output=True, text=True)
            print(cross.stdout.strip())
            if cross.returncode != 0:
                print(cross.stderr)
                failures.append("crosscheck.py failed")
        except ImportError:
            if "--require-crosscheck" in sys.argv:
                failures.append("NumPy/SciPy not installed, but --require-crosscheck was given")
            else:
                print("NOTE: NumPy/SciPy not installed; crosscheck.py not run (CI passes --require-crosscheck).")
    for n in notes:
        print("NOTE:", n)
    if failures:
        print("FAIL: reproduction differs from committed evidence")
        for f in failures[:50]:
            print("  ", f)
        return 1
    print(f"PASS: {len(OUTPUTS)} output files reproduced cell-for-cell")
    return 0


if __name__ == "__main__":
    sys.exit(main())

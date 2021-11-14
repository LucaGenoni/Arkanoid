"""Cross-engine check of the deterministic code (dev tool, needs Python Playwright and its browsers).

    python tools/check-engines.py [--url http://127.0.0.1:8000/] [--engines chromium,firefox,webkit]

In every engine it loads the pure modules (lib/dmath.js, levels, rules, physics, sim, endless, levelfilter) and
tools/golden.js into a blank page, computes the fingerprints and compares them with test/golden.json (made in
Node). With a local server on --url (serving the repo) it also starts the game's worker, lib/levelworker.js,
asks it for two generated levels and checks the attempt and the rows it sends back. Exit code 1 on any mismatch.
"""
import argparse
import json
import os
import pathlib
import sys
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
MODULES = ["lib/dmath.js", "lib/levels.js", "lib/rules.js", "lib/physics.js", "lib/sim.js",
           "lib/endless.js", "lib/levelfilter.js", "tools/golden.js"]

WORKER_JS = """async (want) => {
    const jobs = [
        { name: "campaign 50", t: LevelFilter.campaignTarget(Endless.CAMPAIGN_SEED, 50, Levels.LEVELS.length) },
        { name: "endless abc123 depth 20", t: { seed: "abc123", depth: 20 } },
    ];
    const w = new Worker("lib/levelworker.js");
    const out = [];
    for (const j of jobs) {
        const key = j.t.seed + ":" + j.t.depth;
        const msg = await new Promise((ok, fail) => {
            w.onmessage = (e) => ok(e.data);
            w.onerror = (e) => fail(new Error("worker error: " + (e.message || e)));
            w.postMessage({ key, seed: j.t.seed, depth: j.t.depth });
        });
        const g = want.cases.find((c) => c.name === j.name);
        out.push({ name: j.name, ms: msg.ms, attempt: msg.attempt, rows: Golden.hash(msg.level.rows.join("/")),
                   ok: msg.attempt === g.attempt && Golden.hash(msg.level.rows.join("/")) === g.rows });
    }
    w.terminate();
    return out;
}"""


# executables of other revisions in the browser cache, newest first: used when the Playwright version installed
# for Python expects a revision that is not there
EXECUTABLES = {"chromium": ["chrome-win/chrome.exe", "chrome-linux/chrome", "chrome-mac/Chromium.app/Contents/MacOS/Chromium"],
               "firefox": ["firefox/firefox.exe", "firefox/firefox", "firefox/Nightly.app/Contents/MacOS/firefox"],
               "webkit": ["Playwright.exe", "pw_run.sh", "pw_run.sh"]}


def cached_executables(engine):
    roots = [os.environ.get("PLAYWRIGHT_BROWSERS_PATH", ""), "~/AppData/Local/ms-playwright", "~/.cache/ms-playwright", "~/Library/Caches/ms-playwright"]
    found = []
    for r in roots:
        base = pathlib.Path(os.path.expanduser(r)) if r else None
        if not base or not base.is_dir():
            continue
        for d in base.glob(engine + "-*"):
            for rel in EXECUTABLES[engine]:
                if (d / rel).is_file():
                    found.append((int(d.name.split("-")[-1]) if d.name.split("-")[-1].isdigit() else 0, str(d / rel)))
    return [f for _, f in sorted(found, reverse=True)]


def launch(p, engine):
    try:
        return getattr(p, engine).launch(headless=True), None
    except Exception as first:
        for exe in cached_executables(engine):
            try:
                return getattr(p, engine).launch(headless=True, executable_path=exe), exe
            except Exception:
                pass
        raise first


def server_up(url):
    try:
        with urllib.request.urlopen(url + "lib/levelworker.js", timeout=3) as r:
            return r.status == 200
    except Exception:
        return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://127.0.0.1:8000/")
    ap.add_argument("--engines", default="chromium,firefox,webkit")
    args = ap.parse_args()
    want = json.loads((ROOT / "test/golden.json").read_text(encoding="utf-8"))
    sources = [(ROOT / m).read_text(encoding="utf-8") for m in MODULES]
    serve = server_up(args.url)
    failed = False
    with sync_playwright() as p:
        for name in args.engines.split(","):
            try:
                browser, exe = launch(p, name)
                if exe:
                    print(f"{name}: using the cached build {exe}")
            except Exception as e:
                print(f"{name}: cannot start ({str(e).splitlines()[0]})")
                failed = True
                continue
            page = browser.new_page()
            page.set_content("<!doctype html><title>check</title>")
            for src in sources:
                page.add_script_tag(content=src)
            res = page.evaluate("(want) => { const got = Golden.compute(); return { got, diffs: Golden.compare(got, want) }; }", want)
            got, diffs = res["got"], res["diffs"]
            version = browser.version
            status = "OK" if not diffs else "MISMATCH"
            print(f"{name} {version}: fingerprints {status} ({len(want['cases'])} levels + math, {got['ms']} ms); "
                  f"native Math hash {got['native']} ({'same as' if got['native'] == want['native'] else 'differs from'} Node)")
            for d in diffs:
                print("   ", d)
            failed = failed or bool(diffs)
            if serve:
                wp = browser.new_page()
                wp.goto(args.url + "about.html")
                for src in sources:
                    wp.add_script_tag(content=src)
                for r in wp.evaluate(WORKER_JS, want):
                    print(f"    worker {r['name']}: attempt {r['attempt']}, rows {r['rows']}, {r['ms']:.0f} ms -> {'OK' if r['ok'] else 'MISMATCH'}")
                    failed = failed or not r["ok"]
                wp.close()
            else:
                print(f"    worker check skipped: no server on {args.url}")
            browser.close()
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()

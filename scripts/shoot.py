#!/usr/bin/env python
"""Render one local HTML file to a PNG with headless Chromium.

This is the reproducible command behind every `kind: "render"` evidence item in
`examples/sample-store/handoff.json`: the same command an outside reader can run
to get the same pixels back.

Usage:
  python scripts/shoot.py --file <html> --out <png> --size 1280x800 [--full]

Notes that matter for reproducibility:
  * the page is opened as a file:// URL, so it renders without a server;
  * device_scale_factor is 2, so a 1280x800 viewport yields a 2560x1600 PNG;
  * we wait for `document.fonts.ready` (plus one 200 ms settle) before shooting,
    otherwise a capture can land on a fallback font;
  * any failure prints a readable reason and exits non-zero.
"""

from __future__ import annotations

import argparse
import datetime
import os
import sys

DEVICE_SCALE_FACTOR = 2
SETTLE_MS = 200
DEFAULT_SIZE = "1280x800"


def fail(message: str) -> "NoReturn":  # type: ignore[name-defined]
    print("shoot: ERROR: " + message, file=sys.stderr)
    raise SystemExit(1)


def parse_size(raw: str) -> tuple[int, int]:
    text = str(raw).strip().lower().replace(" ", "")
    for separator in ("x", "*", ",", "X"):
        if separator in text:
            left, _, right = text.partition(separator)
            break
    else:
        fail('could not parse --size "%s"; expected WIDTHxHEIGHT, e.g. 1280x800' % raw)
    try:
        width = int(left)
        height = int(right)
    except ValueError:
        fail('could not parse --size "%s"; width and height must be integers' % raw)
    if width <= 0 or height <= 0:
        fail('--size "%s" must be positive in both dimensions' % raw)
    return width, height


def as_file_url(path: str) -> str:
    if path.startswith("file://"):
        return path
    return "file:///" + os.path.abspath(path).replace("\\", "/")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="shoot.py",
        description="Screenshot a local HTML file with headless Chromium (device_scale_factor=2).",
    )
    parser.add_argument("--file", required=True, help="absolute path to the local HTML file")
    parser.add_argument("--out", required=True, help="absolute path of the PNG to write")
    parser.add_argument("--size", default=DEFAULT_SIZE, help="viewport WIDTHxHEIGHT (default %s)" % DEFAULT_SIZE)
    parser.add_argument("--full", action="store_true", help="capture the full scrollable page instead of one viewport")
    args = parser.parse_args(argv)

    source = os.path.abspath(args.file)
    if not os.path.isfile(source):
        fail("input HTML not found: %s" % source)
    if not source.lower().endswith((".html", ".htm")):
        fail("--file must point at an .html file, got: %s" % source)

    width, height = parse_size(args.size)
    target = os.path.abspath(args.out)
    parent = os.path.dirname(target)
    if parent and not os.path.isdir(parent):
        os.makedirs(parent, exist_ok=True)

    try:
        from playwright.sync_api import sync_playwright
    except ImportError as error:
        fail("playwright is not importable in this interpreter (%s)" % error)

    url = as_file_url(source)
    shot_at = datetime.datetime.now().astimezone().isoformat(timespec="seconds")

    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch()
            try:
                page = browser.new_page(
                    viewport={"width": width, "height": height},
                    device_scale_factor=DEVICE_SCALE_FACTOR,
                )
                page.goto(url, wait_until="load")
                # A page can finish loading while a webfont is still swapping in.
                page.evaluate(
                    """() => (document.fonts && document.fonts.ready)
                        ? document.fonts.ready.then(() => true)
                        : true"""
                )
                page.wait_for_timeout(SETTLE_MS)
                page.screenshot(path=target, full_page=bool(args.full))
            finally:
                browser.close()
    except Exception as error:  # noqa: BLE001 - the message is the product here
        fail("render failed for %s: %s: %s" % (url, type(error).__name__, error))

    if not os.path.isfile(target) or os.path.getsize(target) == 0:
        fail("chromium reported success but %s is missing or empty" % target)

    mode = "full page" if args.full else "viewport"
    print("shoot: %s -> %s" % (url, target))
    print(
        "shoot: %s %dx%d @%dx = %dx%d px, %d bytes, at %s"
        % (
            mode,
            width,
            height,
            DEVICE_SCALE_FACTOR,
            width * DEVICE_SCALE_FACTOR,
            height * DEVICE_SCALE_FACTOR,
            os.path.getsize(target),
            shot_at,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""Optional browser journey, using Python Playwright and system Chromium."""

import shutil
import subprocess
import sys
import time

from playwright.sync_api import expect, sync_playwright

import console
from docker_lab import DockerLab
from test_console import ConsoleTest


def main():
    test = ConsoleTest()
    try:
        test.setUp()
        if "--docker" in sys.argv:
            image = subprocess.check_output(
                ["sh", "engine/sample/image.sh"], text=True
            ).strip()
            console.DOCKER = DockerLab(console.HOME, image)
            proxy = subprocess.Popen(
                [
                    sys.executable,
                    "-m",
                    "engine.compose",
                    "--state",
                    str(console.HOME),
                    "serve",
                    "maple",
                    "0",
                ]
            )
            test.addCleanup(
                subprocess.run, ["docker", "image", "rm", image], check=True
            )
            test.addCleanup(proxy.wait, 10)
            test.addCleanup(proxy.terminate)
            test.addCleanup(console.engine, "stop", "maple")
            for _ in range(100):
                if (console.HOME / "compose/maple/port").exists():
                    break
                time.sleep(0.05)
        expect.set_options(timeout=25000)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
            page = browser.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(f"http://127.0.0.1:{test.server.server_port}")
            page.locator("#add").click()
            for key, value in {
                "name": "West Hill",
                "id": "west",
                "domain": "west.test",
                "branches": "3",
            }.items():
                page.locator(f"input[name={key}]").fill(value)
            page.locator("#apply").click()
            expect(page.locator("#rows")).to_contain_text("West Hill")
            row = page.locator("#rows tr").filter(has_text="Maple Grove")
            for version in ("1.0.0", "1.2.0"):
                row.locator("[data-action=deploy]").click()
                page.locator("[name=version]").select_option(version)
                page.locator("#apply").click()
                expect(row).to_contain_text(version)
            page.set_viewport_size({"width": 360, "height": 760})
            row.locator("[data-action=rollback]").click()
            page.keyboard.press("Escape")
            expect(row).to_contain_text("1.2.0")
            row.locator("[data-action=rollback]").click()
            page.locator("#apply").click()
            expect(row).to_contain_text("1.0.0")
            expect(page.locator("#events details")).to_have_count(3)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            assert not errors, errors
            browser.close()
    finally:
        test.doCleanups()


if __name__ == "__main__":
    main()

import asyncio
import unittest
from pathlib import Path

from pydoll.browser import Chrome
from pydoll.browser.options import ChromiumOptions


class BrowserSmokeTest(unittest.IsolatedAsyncioTestCase):
    async def test_guitar_fret_pluck_and_mute(self):
        options = ChromiumOptions()
        options.headless = True
        async with Chrome(options=options) as browser:
            tab = await browser.start()
            await tab.go_to((Path(__file__).resolve().parent.parent / "app" / "index.html").as_uri())

            note = await tab.query("#string-name", timeout=5)
            self.assertEqual(await note.text(), "E1")

            await (await tab.query('label:has(input[name="instrument"][value="guitar"])')).click()
            await (await tab.query('label:has(input[name="tuning"][value="E4"])')).click()
            await (await tab.query('.fret-button[data-fret="5"]')).click()
            self.assertEqual(await note.text(), "A4")
            self.assertEqual(await (await tab.query("#frequency")).text(), "440.00")

            status = await tab.query("#audio-status")
            async def wait_for_playback():
                while True:
                    message = await status.text()
                    if message == "Playing A4.":
                        return
                    if message.startswith("Unable to play audio:"):
                        self.fail(message)
                    await asyncio.sleep(0.05)

            await asyncio.wait_for(wait_for_playback(), timeout=5)
            await (await tab.query("#damp-button")).click()
            self.assertEqual(await status.text(), "String muted.")
            await (await tab.query("#pluck-button")).click()
            await asyncio.wait_for(wait_for_playback(), timeout=5)
            await (await tab.query("#damp-button")).click()
            self.assertEqual(await status.text(), "String muted.")
            signal = await tab.query(".signal")
            self.assertEqual(signal.get_attribute("aria-label"), "Not playing")


if __name__ == "__main__":
    unittest.main()

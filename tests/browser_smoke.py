import asyncio
import unittest
from pathlib import Path

from pydoll.browser import Chrome
from pydoll.browser.options import ChromiumOptions


class BrowserSmokeTest(unittest.IsolatedAsyncioTestCase):
    async def test_first_hover_prompts_for_activation_then_plucks(self):
        options = ChromiumOptions()
        options.headless = True
        async with Chrome(options=options) as browser:
            tab = await browser.start()
            await tab.go_to((Path(__file__).resolve().parent.parent / "app" / "index.html").as_uri())
            await tab.query("#string-svg", timeout=5)

            point = await tab.execute_script(
                """(() => {
                    const rect = document.querySelector('#string-hover-target').getBoundingClientRect();
                    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
                })()""",
                return_by_value=True,
            )
            point = point["result"]["result"]["value"]
            await tab.mouse.move(point["x"], point["y"])

            status = await tab.query("#audio-status")
            await asyncio.sleep(0.25)
            self.assertEqual(await status.text(), "Click or press a key once to enable audio; hover will pluck after.")
            hint_class = await tab.execute_script(
                "document.querySelector('#audio-status').className",
                return_by_value=True,
            )
            self.assertEqual(hint_class["result"]["result"]["value"], "audio-hint")
            signal = await tab.query(".signal")
            self.assertEqual(signal.get_attribute("aria-label"), "Not playing")

            async def wait_for_playback(note):
                while True:
                    message = await status.text()
                    if message == f"Playing {note}.":
                        return
                    if message.startswith("Unable to play audio:"):
                        self.fail(message)
                    await asyncio.sleep(0.05)

            await (await tab.query("#pluck-button")).click()
            await asyncio.wait_for(wait_for_playback("E1"), timeout=5)
            other_string = await tab.execute_script(
                """(() => {
                    const rect = document.querySelector('#other-strings [data-tuning="A1"] .string-hover-target').getBoundingClientRect();
                    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
                })()""",
                return_by_value=True,
            )
            other_string = other_string["result"]["result"]["value"]
            await tab.mouse.move(other_string["x"], other_string["y"])
            await asyncio.wait_for(wait_for_playback("A1"), timeout=5)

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

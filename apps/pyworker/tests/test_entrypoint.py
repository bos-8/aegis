"""CLI shutdown keeps Ctrl+C successful and real server errors visible."""

import io
import unittest
from contextlib import redirect_stdout
from unittest.mock import patch

from pyworker.__main__ import main
from pyworker.config import Settings


class EntrypointTests(unittest.TestCase):
    def run_main(self, failure=None, output=None):
        output = io.StringIO() if output is None else output
        settings = Settings(token="test-token-" + "a" * 48)
        with (
            patch("pyworker.__main__.Settings.from_environment", return_value=settings),
            patch("pyworker.__main__.uvicorn.Server") as server,
            patch.dict("os.environ", {}, clear=True),
            redirect_stdout(output),
        ):
            server.return_value.run.side_effect = failure
            main()
        return output.getvalue()

    def test_ctrl_c_returns_normally_with_goodbye(self):
        self.assertEqual(self.run_main(KeyboardInterrupt()), "[pyworker] Goodbye.\n")

    def test_normal_parent_shutdown_reports_goodbye_once(self):
        self.assertEqual(self.run_main(), "[pyworker] Goodbye.\n")

    def test_real_server_failure_is_not_reported_as_goodbye(self):
        output = io.StringIO()
        with self.assertRaisesRegex(RuntimeError, "server failed"):
            self.run_main(RuntimeError("server failed"), output)
        self.assertEqual(output.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
